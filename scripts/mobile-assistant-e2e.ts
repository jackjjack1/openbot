import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const command = process.argv[2] ?? "";
const height = Number(process.argv[3]);
const testImage = process.argv.includes("--screenshot");
if (!command || !Number.isInteger(height) || height < 600) {
  throw new Error("Pass the agent-device command for the test emulator and its screen height in pixels.");
}

const output = resolve(import.meta.dirname, "../.openbot-build/mobile-assistant-e2e");
const checks: string[] = [];
const voice = 'role=switch label="Start voice automatically"';
const panel = 'role=switch label="Show over other apps"';
const screenshot = 'role=switch label="Offer a screenshot"';
const none = 'label="Change agent, None"';
const prompt = 'role=text-field label="Ask Agent 2"';

function device(...args: string[]) {
  execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"], timeout: 45_000 });
}

function expectVisible(selector: string) {
  device("wait", selector, "25000");
}

function choose(current: string, next: string) {
  device("press", current);
  expectVisible('label="Perf server 0"');
  device("press", `role=radiobutton label="${next}"`);
  const selected = next === "None" ? none : `label="Change agent, ${next}, Perf server 0"`;
  expectVisible(selected);
  return selected;
}

function invokeAssistant() {
  device("swipe", "8", String(height - 6), "418", String(height - 584));
  expectVisible('label="Agent 2"');
  expectVisible('role=button label="Open chat"');
  expectVisible('role=button label="Close"');
  expectVisible(prompt);
}

try {
  expectVisible(none);
  expectVisible('label="Open Android settings, OpenBot is your default assistant."');
  expectVisible(`${voice} enabled=false checked=false`);
  checks.push("The default assistant needs an agent before voice can start.");

  expectVisible(`${panel} checked=true`);
  expectVisible(`${screenshot} checked=false`);
  device("press", screenshot);
  expectVisible(`${screenshot} checked=true`);
  device("press", panel);
  expectVisible(`${panel} checked=false`);
  device("press", panel);
  expectVisible(`${screenshot} checked=false`);
  checks.push("Turning off the panel revokes screenshot access in OpenBot.");

  const first = choose(none, "Agent 1");
  expectVisible(`${voice} enabled=true checked=false`);
  device("press", voice);
  expectVisible(`${voice} checked=true`);
  device("press", voice);
  expectVisible(`${voice} checked=false`);
  checks.push("Voice starts off and can be turned on and off.");

  device("press", voice);
  expectVisible(`${voice} checked=true`);
  const second = choose(first, "Agent 2");
  expectVisible(`${voice} enabled=true checked=false`);
  checks.push("A new agent needs a new voice opt-in.");
  choose(second, "None");
  expectVisible(`${voice} enabled=false checked=false`);
  checks.push("Clearing the agent disables voice.");

  choose(none, "Agent 2");
  invokeAssistant();
  device("press", prompt);
  device("type", "How do I change my wallpaper?");
  expectVisible('role=button label="Send message"');
  expectVisible('label="Sends when the server is online"');
  checks.push("Typing replaces voice with Send and shows the offline queue notice.");
  device("press", 'role=button label="Close"');
  expectVisible(`${panel} checked=true`);
  checks.push("The panel opens over settings. Close returns to settings.");

  if (testImage) {
    device("press", screenshot);
    expectVisible(`${screenshot} checked=true`);
    invokeAssistant();
    device("press", 'role=button label="Ask about this screen"');
    expectVisible('role=button label="Remove"');
    expectVisible('role=button label="Send message"');
    const preview = 'role=button label="Preview Screenshot.jpg"';
    expectVisible(preview);
    device("press", preview);
    expectVisible('role=button label="Remove"');
    device("press", 'role=button label="Remove"');
    expectVisible(prompt);
    expectVisible('role=button label="Start a voice conversation" enabled=false');
    device("press", 'role=button label="Close"');
    expectVisible(`${screenshot} checked=true`);
    device("press", screenshot);
    expectVisible(`${screenshot} checked=false`);
    checks.push("The panel previews a screenshot and removes it without sending.");
  }

  device("home");
  invokeAssistant();
  expectVisible('role=button label="Start a voice conversation" enabled=false');
  checks.push("The system gesture opens the selected agent over Home. Voice is unavailable offline.");
  device("press", 'role=button label="Open chat"');
  expectVisible('label="Info for Agent 2"');
  checks.push("Open chat expands the panel into the selected chat.");
  device("back");
  expectVisible('label="Open servers"');
  invokeAssistant();
  device("back");
  expectVisible('label="Open servers"');
  checks.push("Back closes the panel and returns to the agent list.");
} finally {
  mkdirSync(output, { recursive: true });
  writeFileSync(resolve(output, "report.json"), JSON.stringify({ checks }, null, 2));
}
