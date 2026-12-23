import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AvatarMood } from "@openbot/brand/bloub-avatar-motion";
import { chromium } from "playwright-core";
import { updateStoryArgs } from "./storybook-args";

const OUT = resolve(import.meta.dirname, "../.openbot-build/thinking-dots-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const storybook = option("storybook");
const browserExecutable = option("browser-executable");
assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");

const STORY = "identity-agentavatar--generated";
const HOST = ".agent-avatar-dots";
const HTML_DOTS = `${HOST} img`;
const SVG_DOTS = ".agent-avatar > svg image[opacity]";
const DOT_COUNT = 3;
const SAME_PLACE_PX = 0.1;

interface DotFrame {
  html: number;
  svg: number;
  opacity: number;
}

declare global {
  interface Window {
    dotFrames?: DotFrame[];
  }
}

const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 500 }, deviceScaleFactor: 2 });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const setMood = (mood: AvatarMood) => updateStoryArgs(page, STORY, { mood });
  const dotCenters = (selector: string) =>
    page.locator(selector).evaluateAll((dots) =>
      dots.map((dot) => {
        const box = dot.getBoundingClientRect();
        const avatar = dot.closest(".agent-avatar")?.getBoundingClientRect();
        return { x: box.x + box.width / 2 - (avatar?.x ?? 0), y: box.y + box.height / 2 - (avatar?.y ?? 0) };
      }),
    );
  const waitForDots = (selector: string, count: number) =>
    page.waitForFunction(({ selector, count }) => document.querySelectorAll(selector).length === count, {
      selector,
      count,
    });

  await page.goto(`${storybook}/iframe.html?id=${STORY}&viewMode=story`);
  await page.waitForSelector(".agent-avatar > svg image", { state: "attached" });
  assert.equal(await page.locator(HOST).count(), 0, "An avatar that has not started to think has no dots element.");

  await page.evaluate(
    ({ html, svg }) => {
      const frames: DotFrame[] = [];
      window.dotFrames = frames;
      const sample = () => {
        const dot = document.querySelector(html);
        const place = dot?.parentElement;
        frames.push({
          html: document.querySelectorAll(html).length,
          svg: document.querySelectorAll(svg).length,
          opacity: place ? Number(getComputedStyle(place).opacity) : 0,
        });
        requestAnimationFrame(sample);
      };
      sample();
    },
    { html: HTML_DOTS, svg: SVG_DOTS },
  );

  await setMood("working");
  await waitForDots(HTML_DOTS, DOT_COUNT);
  await page.waitForFunction(() => (window.dotFrames?.at(-1)?.opacity ?? 0) === 1);
  const entry = await page.evaluate(() => window.dotFrames ?? []);
  const entered = entry.slice(entry.findIndex((frame) => frame.html > 0));
  assert.ok(
    entry.every((frame) => frame.svg === 0),
    "The dots never show in the drawing and in the page.",
  );
  assert.ok(
    entered.every((frame) => frame.html === DOT_COUNT),
    "The dots do not go away while they appear.",
  );
  assert.ok(
    entered.every((frame, index) => index === 0 || frame.opacity >= (entered[index - 1]?.opacity ?? 0)),
    "The dots fade in with no step back.",
  );
  const running = await page
    .locator(HTML_DOTS)
    .evaluateAll((dots) => dots.filter((dot) => dot.getAnimations()[0]?.playState === "running").length);
  assert.equal(running, DOT_COUNT, "The browser animates each dot.");
  const smooth = await dotCenters(HTML_DOTS);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitForDots(SVG_DOTS, DOT_COUNT);
  await waitForDots(HTML_DOTS, 0);
  const drawn = await dotCenters(SVG_DOTS);
  const largestGap = Math.max(
    ...smooth.flatMap((dot, index) => [
      Math.abs(dot.x - (drawn[index]?.x ?? Number.NaN)),
      Math.abs(dot.y - (drawn[index]?.y ?? Number.NaN)),
    ]),
  );
  assert.ok(largestGap < SAME_PLACE_PX, `The dots have the place that they have in the drawing (${largestGap} px).`);

  await page.emulateMedia({ reducedMotion: null });
  await waitForDots(HTML_DOTS, DOT_COUNT);
  await setMood("idle");
  await waitForDots(HTML_DOTS, 0);
  await waitForDots(SVG_DOTS, 0);
  assert.deepEqual(pageErrors, []);

  mkdirSync(OUT, { recursive: true });
  const report = { entryFrames: entered.length, entryOpacities: entered.map((frame) => frame.opacity), largestGap };
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await browser.close();
}
