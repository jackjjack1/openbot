import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { createOpenBotLogger } from "@openbot/logging";
import { assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

declare global {
  interface Window {
    silentMicrophoneE2E?: { setSound: (on: boolean) => void };
  }
}

const OUT = resolve(import.meta.dirname, "../.openbot-build/voice-dictation-silent-microphone");
const AGENT = "Chief";
const MICROPHONE = "Muted Test Microphone";
const SILENT_TEXT = `The microphone “${MICROPHONE}” sent no sound.`;
const WARNING_MS = 8_000;
const MODEL_TIMEOUT_MS = 180_000;

const record = readDevInstanceRecords().find(
  (candidate) => resolve(candidate.projectRoot) === resolve(process.cwd()) && candidate.service === "app",
);
assert.ok(record, "Start `bun run dev` for this worktree first.");
assertMutationAllowed({
  command: "voice-dictation-silent-microphone-e2e",
  allowMutations: process.argv.includes("--allow-mutations"),
  instanceNamed: true,
  target: record.instanceId,
});

const logger = createOpenBotLogger("voice-dictation-silent-microphone-e2e");
const session = await connectToDevApp(record.remoteDebuggingPort, logger, {
  expectedRendererPort: record.rendererPort,
  ownerPid: record.pid,
});
const page = session.page;
page.setDefaultTimeout(30_000);
mkdirSync(OUT, { recursive: true });
const checks: { name: string; passed: boolean; detail: unknown }[] = [];
const check = (name: string, passed: boolean, detail: unknown = null) => {
  checks.push({ name, passed, detail });
  logger.info(`${passed ? "Passed" : "Failed"}: ${name}.`);
};

const notice = page.getByText(SILENT_TEXT);
const start = page.getByRole("button", { name: "Create prompt with voice", exact: true });
const stop = page.getByRole("button", { name: "Stop voice recording", exact: true });
const cancel = page.getByRole("button", { name: "Cancel voice recording", exact: true });

async function recordFrom(sound: boolean): Promise<number> {
  await start.click();
  await stop.waitFor({ timeout: MODEL_TIMEOUT_MS });
  const startedAt = Date.now();
  await page.evaluate((on) => window.silentMicrophoneE2E?.setSound(on), sound);
  return startedAt;
}

try {
  await page.evaluate((label) => {
    let level: GainNode | undefined;
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const destination = context.createMediaStreamDestination();
      const tone = context.createOscillator();
      level = context.createGain();
      level.gain.value = 0;
      tone.connect(level).connect(destination);
      tone.start();
      for (const track of destination.stream.getAudioTracks()) Object.defineProperty(track, "label", { value: label });
      return destination.stream;
    };
    window.silentMicrophoneE2E = {
      setSound: (on) => {
        if (level) level.gain.value = on ? 0.2 : 0;
      },
    };
  }, MICROPHONE);
  await page.getByRole("button", { name: new RegExp(`^${AGENT},`) }).click();
  await page.getByRole("heading", { name: AGENT, level: 1 }).waitFor();

  const otherError = page.getByText(`You can attach at most ${INPUT_LIMITS.attachments} files.`);
  const failedAt = await recordFrom(false);
  await page.getByRole("textbox", { name: `Message ${AGENT}`, exact: true }).evaluate((box, count) => {
    const clipboardData = new DataTransfer();
    for (let index = 0; index < count; index += 1) clipboardData.items.add(new File(["x"], `file-${index}.txt`));
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, INPUT_LIMITS.attachments + 1);
  await otherError.waitFor();
  await page.waitForTimeout(WARNING_MS + 1_500 - (Date.now() - failedAt));
  const kept = (await otherError.isVisible()) && (await notice.count()) === 0;
  await page.evaluate(() => window.silentMicrophoneE2E?.setSound(true));
  await cancel.click();
  await start.waitFor();
  check("the warning does not replace or remove another error", kept && (await otherError.isVisible()));

  const startedAt = await recordFrom(false);
  await notice.waitFor();
  const shownAfterMs = Date.now() - startedAt;
  await page.screenshot({ path: join(OUT, "warning.png") });
  check("a silent microphone shows the warning after 8 seconds", Math.abs(shownAfterMs - WARNING_MS) < 2_500, {
    shownAfterMs,
  });
  check("the recording continues while the warning shows", await stop.isVisible());
  await page.evaluate(() => window.silentMicrophoneE2E?.setSound(true));
  await notice.waitFor({ state: "detached" });
  check("the warning goes away when sound arrives", await stop.isVisible());
  await page.evaluate(() => window.silentMicrophoneE2E?.setSound(false));
  await notice.waitFor();
  check("the warning shows again when the sound stops again", true);
  await cancel.click();
  await notice.waitFor({ state: "detached" });
  check("Cancel removes the warning", await start.isVisible());

  await recordFrom(false);
  await page.waitForTimeout(2_000);
  await stop.click();
  await notice.waitFor();
  check("a short silent recording names the microphone after Stop", true);

  const soundAt = await recordFrom(true);
  await page.waitForTimeout(WARNING_MS + 2_000 - (Date.now() - soundAt));
  check("a microphone with sound shows no warning", (await notice.count()) === 0);
  await stop.click();
  await start.waitFor({ timeout: MODEL_TIMEOUT_MS });
  check("a recording with sound and no speech does not blame the microphone", (await notice.count()) === 0);
} finally {
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ checks }, null, 2)}\n`);
  await session.close();
}
const failed = checks.filter((item) => !item.passed);
assert.equal(failed.length, 0, `${failed.length} of ${checks.length} checks failed.`);
logger.info(`Passed ${checks.length} checks. Wrote ${join(OUT, "report.json")}.`);
