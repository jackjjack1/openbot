import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/web-offline-server-switch-e2e");
const PAGE_LOAD_MS = 60_000;
const STEP_MS = 15_000;

function option(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}
const storybook = option("storybook")?.replace(/\/$/, "");
const browserExecutable = option("browser-executable");
assert.ok(storybook, "Pass --storybook=<url> from `bun run storybook`.");

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });

async function open(story: string, width = 1280) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`${storybook}/iframe.html?id=web-workspace--${story}&viewMode=story`, {
    timeout: PAGE_LOAD_MS,
    waitUntil: "commit",
  });
  return page;
}
type Page = Awaited<ReturnType<typeof open>>;

const composer = (page: Page) => page.locator(".composer [contenteditable='true']").first();
const openButton = (page: Page) => page.getByRole("button", { name: /^Open (Cloud|Marketing)/ });
const seen = (locator: ReturnType<typeof composer>, timeout: number) =>
  locator.waitFor({ timeout }).then(
    () => true,
    () => false,
  );
const savedServer = (page: Page, accountId: string) =>
  page.evaluate((id) => localStorage.getItem(`openbot.web.selected-server:${id}`), accountId);

async function offersTheOnlineServer(story: string, accountId: string) {
  const page = await open(story);
  await page.getByText("Studio Mac").first().waitFor({ timeout: PAGE_LOAD_MS });
  const offered = await seen(openButton(page), STEP_MS);
  await page.screenshot({ path: join(OUT, `${story}.png`) });
  check(`${story}: the message offers the online server`, offered);
  check(`${story}: the page stays on the offline server`, (await savedServer(page, accountId)) === "offline-server");
  if (offered) await openButton(page).click();
  check(`${story}: the button opens the online server`, offered && (await seen(composer(page), STEP_MS)));
  check(`${story}: the online server is the saved choice`, (await savedServer(page, accountId)) === "preview-host");
  await page.close();
}

async function fitsTheWindow(width: number) {
  const page = await open("offline-server-saved-chat", width);
  const offered = await seen(openButton(page), PAGE_LOAD_MS);
  await page.locator(".app-loading").waitFor({ state: "detached", timeout: PAGE_LOAD_MS });
  await page.screenshot({ path: join(OUT, `saved-chat-${width}.png`) });
  const boxes = await page.locator(".server-connection-actions button:visible").evaluateAll((buttons) =>
    buttons.map((button) => {
      const { left, right } = button.getBoundingClientRect();
      return { left: Math.round(left), right: Math.round(right) };
    }),
  );
  check(
    `saved chat at ${width} px: every button is inside the window`,
    offered && boxes.length === 3 && boxes.every(({ left, right }) => left >= 0 && right <= width),
    boxes,
  );
  await page.close();
}

async function hasNoOffer() {
  const page = await open("offline-server-only");
  await page.getByRole("button", { name: "Retry" }).first().waitFor({ timeout: PAGE_LOAD_MS });
  check("no other server online: the message has no Open button", (await openButton(page).count()) === 0);
  await page.close();
}

async function skipsTheHiddenServer(story: string) {
  const page = await open(story);
  check(`${story}: the server that is not hidden opens`, await seen(composer(page), PAGE_LOAD_MS));
  const overlap = await page.evaluate(() => document.documentElement.dataset.previewConnectionOverlap === "true");
  check(`${story}: one connection starts at a time`, !overlap);
  await page.screenshot({ path: join(OUT, `${story}.png`) });
  await page.close();
}

async function usesTheNewKey() {
  const page = await open("offline-server-new-key");
  check("new key: the message offers the online server", await seen(openButton(page), PAGE_LOAD_MS));
  await page.evaluate(() => window.dispatchEvent(new Event("preview-saved-server-online")));
  check("new key: the server opens when it comes online", await seen(composer(page), STEP_MS));
  check("new key: the saved choice stays", (await savedServer(page, "offline-server-new-key")) === "offline-server");
  await page.close();
}

async function joinsTheSleepingServer() {
  const page = await open("invited-to-sleeping-server");
  await page.getByRole("button", { name: "Connect", exact: true }).click({ timeout: PAGE_LOAD_MS });
  await page.getByText("Studio Mac is offline").first().waitFor({ timeout: PAGE_LOAD_MS });
  const failed = page.getByText("the server is offline. Try again", { exact: false });
  check("invitation: the join waits while the server is offline", !(await seen(failed, 3_000)));
  await page.evaluate(() => window.dispatchEvent(new Event("preview-saved-server-online")));
  check("invitation: the server opens when it comes online", await seen(composer(page), STEP_MS));
  const closed = await page
    .getByRole("dialog")
    .waitFor({ state: "detached", timeout: STEP_MS })
    .then(
      () => true,
      () => false,
    );
  check("invitation: the dialog closes with no error", closed && (await failed.count()) === 0);
  await page.screenshot({ path: join(OUT, "invitation.png") });
  await page.close();
}

const report: { passed: boolean; checks: typeof checks; errors: string[] } = { passed: false, checks, errors: [] };
const attempt = (step: Promise<void>) =>
  step.catch((error: unknown) => {
    report.errors.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
  });
try {
  await attempt(offersTheOnlineServer("offline-server", "offline-server"));
  await Promise.all([
    attempt(offersTheOnlineServer("offline-server-from-cache", "offline-server-cached")),
    attempt(fitsTheWindow(1280)),
    attempt(hasNoOffer()),
  ]);
  await Promise.all([
    attempt(fitsTheWindow(380)),
    attempt(skipsTheHiddenServer("offline-server-hidden")),
    attempt(skipsTheHiddenServer("offline-server-hidden-after-cache")),
  ]);
  await attempt(skipsTheHiddenServer("hidden-server-online-after-cache"));
  await attempt(usesTheNewKey());
  await attempt(joinsTheSleepingServer());
  report.passed = report.errors.length === 0 && checks.every((entry) => entry.passed);
} finally {
  await browser.close();
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  for (const entry of checks) process.stdout.write(`${entry.passed ? "PASS" : "FAIL"} ${entry.name}\n`);
  for (const error of report.errors) process.stdout.write(`${error}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
  if (!report.passed) process.exitCode = 1;
}
