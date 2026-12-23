import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/window-rest-motion-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const storybook = option("storybook")?.replace(/\/$/, "");
const story = option("story") ?? "app--playground";
assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");

const PAUSED_ATTRIBUTE = "data-openbot-ambient-motion-paused";
const WINDOW_REST_MS = 60_000;
const DECORATION = "task-list-pulse";
const SPINNER = "task-list-turn";
const START_TIME = new Date("2026-01-05T09:00:00Z").getTime();
const SAMPLE_MS = 2_000;
const ALMOST_RESTED_MS = WINDOW_REST_MS - 2 * SAMPLE_MS;
const SETTLE_MS = 500;
const APP_READY_MS = 60_000;

declare global {
  interface Window {
    settingsAvatarChanges?: number;
  }
}

interface MotionSample {
  paused: boolean;
  avatarChanges: number;
  settingsAvatarChanges: number;
  endlessAnimations: string[];
}

const samples: Record<string, MotionSample> = {};
let passed = false;

async function watchAvatars(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = { changes: 0, frames: 0 };
    window.motionWatch = state;
    window.settingsAvatarChanges = 0;
    new MutationObserver((records) => {
      for (const record of records) {
        if (!(record.target instanceof Element) || !record.target.closest(".agent-avatar")) continue;
        state.changes += 1;
        if (record.target.closest(".agent-settings-avatar"))
          window.settingsAvatarChanges = (window.settingsAvatarChanges ?? 0) + 1;
      }
    }).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
}

async function sample(page: Page, name: string): Promise<MotionSample> {
  await page.evaluate(() => {
    if (window.motionWatch) window.motionWatch.changes = 0;
    window.settingsAvatarChanges = 0;
  });
  await page.clock.runFor(SAMPLE_MS);
  const motion = await page.evaluate((attribute) => {
    const endlessAnimations = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
      )
      .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : "script"));
    return {
      paused: document.documentElement.hasAttribute(attribute),
      avatarChanges: window.motionWatch?.changes ?? -1,
      settingsAvatarChanges: window.settingsAvatarChanges ?? -1,
      endlessAnimations,
    };
  }, PAUSED_ATTRIBUTE);
  samples[name] = motion;
  return motion;
}

async function moving(page: Page, name: string): Promise<MotionSample> {
  const motion = await sample(page, name);
  assert.equal(motion.paused, false, `${name}: the motion is paused.`);
  assert.ok(motion.endlessAnimations.includes(DECORATION), `${name}: the task text did not pulse.`);
  assert.ok(motion.settingsAvatarChanges > 0, `${name}: the avatar in the agent settings did not move.`);
  return motion;
}

async function resting(page: Page, name: string): Promise<void> {
  const motion = await sample(page, name);
  assert.equal(motion.paused, true, `${name}: the motion is not paused.`);
  assert.equal(motion.avatarChanges, 0, `${name}: the avatars still moved.`);
  assert.ok(!motion.endlessAnimations.includes(DECORATION), `${name}: the task text still pulsed.`);
  assert.ok(motion.endlessAnimations.includes(SPINNER), `${name}: the spinner stopped.`);
}

async function rest(page: Page): Promise<void> {
  await page.clock.fastForward(WINDOW_REST_MS);
  await page.clock.runFor(SETTLE_MS);
}

mkdirSync(OUT, { recursive: true });
const browserExecutable = option("browser-executable");
const browser = await chromium.launch(
  browserExecutable ? { executablePath: resolve(browserExecutable), args: ["--no-sandbox"] } : { channel: "chrome" },
);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.clock.install({ time: START_TIME });
  await page.goto(`${storybook}/iframe.html?id=${story}&viewMode=story`, { timeout: APP_READY_MS });
  await page.locator(".agent-avatar svg").first().waitFor({ timeout: APP_READY_MS });
  await page.getByRole("button", { name: "View agent settings" }).click();
  await page.locator(".agent-settings-avatar .bloub-avatar-svg").waitFor({ timeout: APP_READY_MS });
  await watchAvatars(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);

  await page.mouse.move(640, 300);
  const inUse = await moving(page, "in use");
  assert.ok(inUse.avatarChanges > 0, "In use: the avatars did not move.");
  await page.clock.fastForward(ALMOST_RESTED_MS - SAMPLE_MS);
  await moving(page, "before the rest time ends");
  await rest(page);
  await resting(page, "after the rest time");
  await page.screenshot({ path: resolve(OUT, "resting.png") });

  await page.mouse.move(660, 320);
  await moving(page, "after a pointer move");
  await rest(page);
  await resting(page, "after the second rest time");
  await page.keyboard.press("Shift");
  await moving(page, "after a key press");
  await rest(page);
  const wheelTurned = page.evaluate(
    () => new Promise<void>((done) => document.addEventListener("wheel", () => done(), { once: true })),
  );
  await page.evaluate(() => undefined);
  await page.mouse.wheel(0, 40);
  await wheelTurned;
  await moving(page, "after a wheel turn");

  await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")));
  await resting(page, "after the window lost focus");
  await page.evaluate(() => window.dispatchEvent(new FocusEvent("focus")));
  await moving(page, "after the window got focus");
  passed = true;
} finally {
  const report = `${JSON.stringify({ restMs: WINDOW_REST_MS, passed, samples }, null, 2)}\n`;
  writeFileSync(resolve(OUT, "report.json"), report);
  process.stdout.write(report);
  await browser.close();
}
