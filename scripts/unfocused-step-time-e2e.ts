import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/unfocused-step-time-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const storybook = option("storybook")?.replace(/\/$/, "");
assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");

const STORY = "conversation-agentactivityindicator--plain-steps-in-window";
const PAUSED_ATTRIBUTE = "data-openbot-ambient-motion-paused";
const START_TIME = new Date("2026-01-05T09:00:00Z").getTime();
const STORY_READY_MS = 60_000;

interface Line {
  paused: boolean;
  step: string;
  time: string | null;
}

const lines: Record<string, Line> = {};
let passed = false;

async function check(page: Page, name: string, expected: { paused: boolean; time: string | null }): Promise<void> {
  const line = await page.evaluate((attribute) => {
    const label = document.querySelector(".agent-activity-label")?.firstChild?.textContent ?? "";
    const time = document.querySelector(".agent-activity-elapsed")?.textContent ?? null;
    return { paused: document.documentElement.hasAttribute(attribute), step: label, time };
  }, PAUSED_ATTRIBUTE);
  lines[name] = line;
  assert.deepEqual({ paused: line.paused, time: line.time }, expected, name);
}

const focusWindow = (page: Page) => page.evaluate(() => window.dispatchEvent(new FocusEvent("focus")));
const leaveWindow = (page: Page) => page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")));
const useWindow = (page: Page) => page.keyboard.press("Shift");
const nextStep = (page: Page) =>
  page.getByRole("button", { name: "Next step" }).evaluate((button) => {
    if (button instanceof HTMLElement) button.click();
  });
const seconds = async (page: Page, count: number) => {
  await page.clock.fastForward((count - 1) * 1_000);
  await page.clock.runFor(1_000);
};

async function open(page: Page, args = ""): Promise<void> {
  await page.goto(`${storybook}/iframe.html?id=${STORY}&viewMode=story${args}`, { timeout: STORY_READY_MS });
  await page.getByRole("button", { name: "Next step" }).waitFor({ timeout: STORY_READY_MS });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  await focusWindow(page);
  await nextStep(page);
}

mkdirSync(OUT, { recursive: true });
const browserExecutable = option("browser-executable");
const browser = await chromium.launch(
  browserExecutable ? { executablePath: resolve(browserExecutable), args: ["--no-sandbox"] } : { channel: "chrome" },
);
try {
  const context = await browser.newContext({ viewport: { width: 520, height: 160 } });
  const page = await context.newPage();
  await page.clock.install({ time: START_TIME });
  await open(page);

  await seconds(page, 30);
  await check(page, "in use, 30 s", { paused: false, time: null });
  await leaveWindow(page);
  await check(page, "left at 30 s", { paused: true, time: "30s" });
  await seconds(page, 5);
  await check(page, "left, 35 s", { paused: true, time: "35s" });
  await page.screenshot({ path: resolve(OUT, "left.png") });
  await focusWindow(page);
  await seconds(page, 5);
  await check(page, "back, the time stays", { paused: false, time: "40s" });

  await nextStep(page);
  await seconds(page, 30);
  await check(page, "next step in use", { paused: false, time: null });

  await nextStep(page);
  await leaveWindow(page);
  await seconds(page, 4);
  await check(page, "left, 4 s", { paused: true, time: null });
  await focusWindow(page);
  await seconds(page, 26);
  await check(page, "back before 5 s", { paused: false, time: null });
  await useWindow(page);
  await seconds(page, 30);
  await check(page, "in use, 60 s", { paused: false, time: "1m 0s" });

  await nextStep(page);
  await leaveWindow(page);
  await seconds(page, 6);
  await check(page, "left, 6 s", { paused: true, time: "6s" });

  await focusWindow(page);
  await seconds(page, 50);
  await nextStep(page);
  await seconds(page, 9);
  await check(page, "in use before the rest", { paused: false, time: null });
  await seconds(page, 2);
  await check(page, "at rest after a minute with no input", { paused: true, time: "11s" });

  const classic = await context.newPage();
  await classic.clock.install({ time: START_TIME });
  await open(classic, "&args=plain:!false");
  await seconds(classic, 4);
  await check(classic, "classic, 4 s", { paused: false, time: null });
  await seconds(classic, 2);
  await check(classic, "classic, 6 s", { paused: false, time: "6s" });
  passed = true;
} finally {
  const report = `${JSON.stringify({ passed, lines }, null, 2)}\n`;
  writeFileSync(resolve(OUT, "report.json"), report);
  process.stdout.write(report);
  await browser.close();
}
