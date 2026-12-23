import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const command = process.argv[2] ?? "";
const serial = process.argv[3] ?? "";
if (!command || !serial.startsWith("emulator-")) {
  throw new Error("Pass the agent-device command for the test emulator and its adb serial, such as emulator-5554.");
}

const APP = "run.openbot.mobile";
const CALL_HOLD_MS = 4_000;
const output = resolve(import.meta.dirname, "../.openbot-build/mobile-assistant-voice-e2e");
const checks: string[] = [];
const startVoice = 'role=button label="Start a voice conversation"';
const endVoice = 'role=button label="End voice conversation"';
let failure: string | null = null;

function device(...args: string[]) {
  execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"], timeout: 45_000 });
}

function adb(...args: string[]): string {
  return execFileSync("adb", ["-s", serial, ...args], { encoding: "utf8", timeout: 20_000 });
}

function openedPermissionWindow(): boolean {
  return adb("logcat", "-b", "events", "-d")
    .split("\n")
    .some((line) => line.includes("wm_create_activity") && line.includes("GrantPermissionsActivity"));
}

try {
  adb("shell", "pm", "grant", APP, "android.permission.RECORD_AUDIO");
  device("home");
  adb("shell", "input", "keyevent", "KEYCODE_ASSIST");
  device("wait", `${startVoice} enabled=true`, "25000");
  checks.push("The assistant panel opens over Home and voice is available.");

  adb("logcat", "-b", "events", "-c");
  device("press", startVoice);
  device("wait", endVoice, "10000");
  await Bun.sleep(CALL_HOLD_MS);
  if (openedPermissionWindow()) throw new Error("Voice asked for microphone access that it already has.");
  checks.push("Voice starts without a second microphone request.");
  device("wait", endVoice, "1000");
  checks.push("The voice conversation stays open in the panel.");

  device("press", endVoice);
  device("wait", startVoice, "10000");
  checks.push("The voice conversation ends when the user ends it.");
  device("press", 'role=button label="Close"');
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  mkdirSync(output, { recursive: true });
  writeFileSync(resolve(output, "report.json"), JSON.stringify({ passed: failure === null, checks, failure }, null, 2));
}
