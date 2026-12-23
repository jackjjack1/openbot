import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type BrowserContext, chromium, type Page } from "playwright-core";

const out = resolve(import.meta.dirname, "../.openbot-build/email-rail-notice-e2e");
const storybook = process.argv.find((arg) => arg.startsWith("--storybook="))?.slice("--storybook=".length);
assert.ok(storybook, "Pass --storybook=<url> with the URL that bun run storybook reports.");
const url = `${storybook}/iframe.html?id=app--expanded-sidebar&viewMode=story`;
const WITH_DOT = "Email. New mail";
const WITHOUT_DOT = "Email";

const railButton = (page: Page, name: string) =>
  page.locator("nav.window-rail").getByRole("button", { name, exact: true });

async function openApp(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(url, { waitUntil: "commit" });
  await railButton(page, "Agents").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => localStorage.getItem("openbot:email-seen") !== null);
  return page;
}

function deliver(page: Page, read = false): Promise<void> {
  return page.evaluate(async (seen) => {
    const { email } = window.openbot;
    const overview = await email.overview();
    const inbox = overview.folders.find((folder) => folder.role === "inbox");
    const archive = overview.folders.find((folder) => folder.role === "archive");
    if (!inbox || !archive) throw new Error("the mock mailbox has no inbox or archive");
    const { accountId } = inbox;
    const { threads } = await email.list({ accountId, folderPath: inbox.path });
    const inboxRefs = (thread: (typeof threads)[number]) => thread.refs.filter((ref) => ref.folderPath === inbox.path);
    const newest = (thread: (typeof threads)[number]) => Math.max(...inboxRefs(thread).map((ref) => ref.uid));
    const [oldest] = threads
      .filter((thread) => !seen || !thread.unread)
      .sort((left, right) => newest(left) - newest(right));
    if (!oldest) throw new Error("the mock inbox has no thread to deliver");
    const away = await email.apply({ kind: "move", accountId, refs: inboxRefs(oldest), to: archive.path });
    if (!away.ok) throw new Error(away.error);
    await email.apply({ kind: "flags", accountId, refs: away.refs, seen });
    const back = await email.apply({ kind: "move", accountId, refs: away.refs, to: inbox.path });
    if (!back.ok) throw new Error(back.error);
  }, read);
}

function markInboxRead(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const { email } = window.openbot;
    const inbox = (await email.overview()).folders.find((folder) => folder.role === "inbox");
    if (!inbox) throw new Error("the mock mailbox has no inbox");
    await email.apply({ kind: "folder-read", accountId: inbox.accountId, path: inbox.path });
  });
}

function settled(page: Page): Promise<void> {
  return page.evaluate(async () => {
    for (let turn = 0; turn < 5; turn += 1) await new Promise((done) => requestAnimationFrame(done));
  });
}

async function hasNoDot(page: Page): Promise<void> {
  await settled(page);
  await railButton(page, WITHOUT_DOT).waitFor();
  assert.equal(await page.locator("nav.window-rail .window-rail-notice").count(), 0);
}

const errors: string[] = [];
const steps: { name: string; passed: boolean; error?: string }[] = [];
async function scenario(name: string, run: (context: BrowserContext) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    await run(context);
    steps.push({ name, passed: true });
  } catch (error) {
    steps.push({ name, passed: false, error: String(error).slice(0, 600) });
  } finally {
    await context.close();
  }
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  await Promise.all([
    scenario("old unread mail and new read mail show no dot", async (context) => {
      const page = await openApp(context);
      await hasNoDot(page);
      await deliver(page, true);
      await hasNoDot(page);
    }),
    scenario("new mail shows the dot until Email opens, and again for the next mail", async (context) => {
      const page = await openApp(context);
      await deliver(page);
      await railButton(page, WITH_DOT).waitFor();
      await railButton(page, WITH_DOT).click({ trial: true });
      await page.screenshot({ path: resolve(out, "dot.png") });
      await railButton(page, WITH_DOT).click();
      await page.locator(".email-row").first().waitFor();
      await hasNoDot(page);
      await deliver(page);
      await hasNoDot(page);
      await railButton(page, "Agents").click();
      await hasNoDot(page);
      await deliver(page);
      await railButton(page, WITH_DOT).waitFor();
    }),
    scenario("reading the mail in another client removes the dot", async (context) => {
      const page = await openApp(context);
      await deliver(page);
      await railButton(page, WITH_DOT).waitFor();
      await markInboxRead(page);
      await railButton(page, WITHOUT_DOT).waitFor();
      await hasNoDot(page);
    }),
    scenario("Email in a second window removes the dot in the first", async (context) => {
      const first = await openApp(context);
      await deliver(first);
      await railButton(first, WITH_DOT).waitFor();
      const second = await openApp(context);
      await deliver(second);
      await deliver(second);
      await railButton(second, WITH_DOT).click();
      await hasNoDot(second);
      await railButton(first, WITHOUT_DOT).waitFor();
    }),
    scenario("two windows with Email open do not overwrite each other", async (context) => {
      const first = await openApp(context);
      await railButton(first, WITHOUT_DOT).click();
      await first.locator(".email-row").first().waitFor();
      const second = await openApp(context);
      await railButton(second, WITHOUT_DOT).click();
      await second.locator(".email-row").first().waitFor();
      await first.evaluate(() => {
        window.addEventListener("storage", () => {
          document.body.dataset.savedElsewhere = String(Number(document.body.dataset.savedElsewhere ?? 0) + 1);
        });
      });
      const saved = () => second.evaluate(() => localStorage.getItem("openbot:email-seen"));
      const before = await saved();
      await deliver(second);
      await first.waitForFunction(() => document.body.dataset.savedElsewhere !== undefined);
      for (let turn = 0; turn < 5; turn += 1) {
        await settled(first);
        await settled(second);
      }
      assert.equal(await first.evaluate(() => document.body.dataset.savedElsewhere), "1");
      assert.notEqual(await saved(), before);
      await hasNoDot(first);
      await hasNoDot(second);
    }),
    scenario("More shows the dot when a pinned Email does not fit, not when it is unpinned", async (context) => {
      const page = await openApp(context);
      await deliver(page);
      await railButton(page, WITH_DOT).waitFor();
      await page.setViewportSize({ width: 1440, height: 480 });
      const more = railButton(page, `More · ${WITH_DOT}`);
      await more.waitFor();
      await more.click();
      await page.getByRole("menuitem", { name: WITH_DOT }).waitFor();
      await page.screenshot({ path: resolve(out, "more.png") });
      await page.getByRole("menuitemcheckbox", { name: "Pin Email to the rail" }).click();
      await page.keyboard.press("Escape");
      await railButton(page, "More").waitFor();
      assert.equal(await page.locator("nav.window-rail .window-rail-notice").count(), 0);
    }),
  ]);
} finally {
  await browser.close();
}
const report = { passed: steps.every((step) => step.passed) && errors.length === 0, steps, errors };
writeFileSync(resolve(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) process.exitCode = 1;
