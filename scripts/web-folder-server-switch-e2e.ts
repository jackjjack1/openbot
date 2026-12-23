import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/web-folder-server-switch-e2e");
const PAGE_LOAD_MS = 120_000;
const STEP_MS = 10_000;
const SLOW_SAVE_DROPPED_MS = 1_000;

function option(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}
const storybook = option("storybook")?.replace(/\/$/, "");
const browserExecutable = option("browser-executable");
assert.ok(storybook, "Pass --storybook=<url> from `bun run storybook`.");

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);

const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
const page = await context.newPage();
page.setDefaultTimeout(STEP_MS);
await page.goto(`${storybook}/iframe.html?id=web-workspace--folder-servers&viewMode=story`, {
  timeout: PAGE_LOAD_MS,
  waitUntil: "commit",
});
const sidebar = page.getByRole("navigation", { name: "Chat list", exact: true });
const chief = sidebar.getByRole("button", { name: /^Chief,/ });
const field = page.getByRole("textbox", { name: "New folder name", exact: true });
const free = page.getByLabel("Sidebar free area", { exact: true });
const folder = (name: string) => sidebar.getByRole("button", { name, exact: true });
await chief.waitFor({ timeout: PAGE_LOAD_MS });

async function typeFolder(name: string) {
  await free.click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder", exact: true }).click();
  await field.waitFor();
  await page.keyboard.type(name);
}

async function openServer(name: string) {
  await page.getByRole("button", { name: /^Open server menu for/ }).click();
  await page
    .getByRole("menuitem", { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await page.getByRole("button", { name: `Open server menu for ${name}`, exact: true }).waitFor();
  await chief.waitFor();
}

async function savedFolders() {
  const saves = await page.evaluate(() => document.documentElement.dataset.previewFolderSaves ?? "[]");
  const saved: { server: string; name: string }[] = JSON.parse(saves);
  return saved.map(({ server, name }) => `${server}: ${name}`);
}

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
async function check(name: string, run: () => Promise<void>, expected: string[]) {
  const before = (await savedFolders()).length;
  try {
    await run();
    const saves = (await savedFolders()).slice(before);
    assert.deepEqual(saves, expected);
    checks.push({ name, passed: true, detail: saves });
  } catch (error) {
    checks.push({ name, passed: false, detail: error instanceof Error ? error.message.slice(0, 400) : String(error) });
  }
}

await check("a click on the server menu saves the name on the server where it was typed", async () => {
  await typeFolder("Plans");
  await openServer("Second server");
  await field.waitFor({ state: "detached" });
  assert.equal(await folder("Plans").count(), 0);
}, ["First server: Plans"]);
await openServer("First server");
await folder("Plans").waitFor();
await check("a refused name does not stay open on another server", async () => {
  await typeFolder("Plans");
  await free.click();
  await sidebar.getByRole("alert").waitFor();
  await openServer("Second server");
  await page.screenshot({ path: join(OUT, "second-server.png") });
  if (await field.count()) {
    await field.click();
    await free.click();
  }
  await field.waitFor({ state: "detached" });
}, []);
await openServer("First server");
await check("a slow save that ends after a server switch does not open or change a draft", async () => {
  await typeFolder("Slow plans");
  await openServer("Second server");
  await field.waitFor({ state: "detached", timeout: SLOW_SAVE_DROPPED_MS });
  await typeFolder("Other plans");
  await page.waitForFunction(() => document.documentElement.dataset.previewSlowFolderSaved === "true");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  assert.equal(await field.inputValue(), "Other plans");
  assert.equal(await sidebar.getByRole("alert").count(), 0);
  await page.keyboard.press("Enter");
  await folder("Other plans").waitFor();
}, ["First server: Slow plans", "Second server: Other plans"]);
await browser.close();

const passed = checks.every((item) => item.passed);
writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ passed, checks }, null, 2)}\n`);
process.exit(passed ? 0 : 1);
