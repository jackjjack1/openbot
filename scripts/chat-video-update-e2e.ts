import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { updateStoryArgs } from "./storybook-args";

const root = resolve(import.meta.dirname, "..");
const out = resolve(root, ".openbot-build/chat-video-update-e2e");
const storybook = process.argv.find((arg) => arg.startsWith("--storybook="))?.slice("--storybook=".length);
assert.ok(storybook, "Pass --storybook=<url> with the URL that bun run storybook reports.");
const story = "conversation-attachmentcards--files";
const clipUrl = `${storybook}/chat-video-update-e2e.webm`;
const MESSAGE_UPDATES = 3;
const attachments = () => [
  {
    id: "video-1",
    name: "clip.webm",
    size: 335 * 1024,
    kind: "file",
    mimeType: "video/webm",
    previewKind: "none",
    previewUrl: clipUrl,
  },
];

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const report: { passed: boolean; playedSeconds: number[] } = { passed: false, playedSeconds: [] };
try {
  const page = await browser.newPage();
  await page.route(clipUrl, (route) =>
    route.fulfill({ path: resolve(root, "packages/ui/src/assets/plush/fishing.webm"), contentType: "video/webm" }),
  );
  await page.goto(`${storybook}/iframe.html?id=${story}&viewMode=story`);
  await page.locator(".message-attachments").waitFor();
  await updateStoryArgs(page, story, { attachments: attachments() });
  const player = await page.waitForSelector("video");
  await page.getByRole("button", { name: "Play video" }).first().click();
  const playedPast = async (seconds: number) => {
    await page.waitForFunction(
      ([video, target]) => !video.isConnected || video.currentTime > target,
      [player, seconds] as const,
      { timeout: 10_000 },
    );
    const state = await player.evaluate((video) => ({
      connected: video.isConnected,
      paused: video.paused,
      seconds: video.currentTime,
    }));
    assert.ok(state.connected, "A message update must not replace the video that plays.");
    assert.equal(state.paused, false, "A message update must not stop the video.");
    return state.seconds;
  };
  let seconds = await playedPast(0);
  for (let update = 0; update < MESSAGE_UPDATES; update += 1) {
    await updateStoryArgs(page, story, { attachments: attachments() });
    seconds = await playedPast(seconds + 0.2);
    report.playedSeconds.push(seconds);
  }
  report.passed = true;
} finally {
  await browser.close();
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}
