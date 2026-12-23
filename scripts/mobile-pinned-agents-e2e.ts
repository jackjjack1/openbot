import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { ControlChannel } from "./mobile-probe-control";

const PACKAGE = "run.openbot.mobile";
const PINNED_AGENTS = ["Agent 0", "Agent 1", "Agent 2", "Agent 4"];
const TOGGLED_AGENT = "Agent 5";
const ANIMATIONS = ["off", "on"] as const;

const logger = createOpenBotLogger("mobile-pinned-agents-e2e");

function option(name: string): string | null {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) || null;
}

const command = process.argv[2] ?? "";
const port = Number(option("control") ?? "0");
const label = option("label") ?? "current";
const starts = Number(option("starts") ?? "4");
const toggleRounds = Number(option("toggles") ?? "2");
const settleMs = Number(option("settle-ms") ?? "2500");
if (!command || command.startsWith("--") || !port) {
  throw new Error("Pass the agent-device command of a signed-out test emulator and --control=<port>.");
}

const output = join(resolve(import.meta.dirname, ".."), ".openbot-build", "mobile-pinned-agents-e2e", label);
const delay = (ms: number) => new Promise((done) => setTimeout(done, ms));

function device(...args: string[]): string {
  return execFileSync(command, args, { encoding: "utf8", timeout: 90_000, maxBuffer: 32 * 1024 * 1024 });
}

function shownPins(names: readonly string[]): string[] {
  const tree = device("snapshot", "--force-full");
  return names.filter((name) => tree.includes(`Open pinned chat with ${name},`));
}

function showsRow(name: string): boolean {
  return device("snapshot", "--force-full").includes(`Open chat with ${name},`);
}

function restoreAnimations() {
  try {
    device("settings", "animations", "on");
  } catch (error) {
    logger.warn(`The animations are still off: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function relaunch(channel: ControlChannel) {
  const before = channel.bootAt;
  device("open", PACKAGE, "--relaunch");
  await channel.waitListed(before);
}

async function choosePinAction(name: string, action: "Pin" | "Unpin") {
  const row = action === "Pin" ? "Open chat" : "Open pinned chat";
  const item = `role=group label="${action}"`;
  device("longpress", `label="${row} with ${name}, Helper"`, "900");
  device("wait", item, "10000");
  device("press", item);
  await delay(1_500);
}

interface StartResult {
  animations: (typeof ANIMATIONS)[number];
  start: number;
  shown: string[];
  passed: boolean;
}

interface ToggleResult {
  animations: (typeof ANIMATIONS)[number];
  round: number;
  pinShowsTile: boolean;
  unpinHidesTile: boolean;
  unpinShowsRow: boolean;
  passed: boolean;
}

async function main() {
  mkdirSync(output, { recursive: true });
  const channel = await ControlChannel.listen(port);
  const results: StartResult[] = [];
  const toggles: ToggleResult[] = [];
  try {
    device("settings", "animations", "on");
    await relaunch(channel);
    await channel.call("cache.seedSession", "heavy");
    await relaunch(channel);
    await delay(settleMs);
    const pinned = shownPins(PINNED_AGENTS);
    for (const name of PINNED_AGENTS) if (!pinned.includes(name)) await choosePinAction(name, "Pin");

    for (const animations of ANIMATIONS) {
      device("settings", "animations", animations);
      for (let start = 1; start <= starts; start += 1) {
        await relaunch(channel);
        await delay(settleMs);
        const shown = shownPins(PINNED_AGENTS);
        const passed = shown.length === PINNED_AGENTS.length;
        device("screenshot", join(output, `animations-${animations}-${start}.png`));
        results.push({ animations, start, shown, passed });
        logger.info(`Animations ${animations}, start ${start}: ${shown.length} of ${PINNED_AGENTS.length} tiles show.`);
      }
      if (shownPins(PINNED_AGENTS).length < PINNED_AGENTS.length) continue;
      if (shownPins([TOGGLED_AGENT]).length > 0) await choosePinAction(TOGGLED_AGENT, "Unpin");
      for (let round = 1; round <= toggleRounds; round += 1) {
        await choosePinAction(TOGGLED_AGENT, "Pin");
        const pinShowsTile = shownPins([TOGGLED_AGENT]).length === 1;
        device("screenshot", join(output, `animations-${animations}-pin-${round}.png`));
        if (pinShowsTile) await choosePinAction(TOGGLED_AGENT, "Unpin");
        const unpinHidesTile = pinShowsTile && shownPins([TOGGLED_AGENT]).length === 0;
        const unpinShowsRow = unpinHidesTile && showsRow(TOGGLED_AGENT);
        device("screenshot", join(output, `animations-${animations}-unpin-${round}.png`));
        const passed = pinShowsTile && unpinHidesTile && unpinShowsRow;
        toggles.push({ animations, round, pinShowsTile, unpinHidesTile, unpinShowsRow, passed });
        logger.info(
          `Animations ${animations}, toggle ${round}: tile shows ${pinShowsTile}, tile hides ${unpinHidesTile}, row shows ${unpinShowsRow}.`,
        );
        if (!passed) break;
      }
    }
  } finally {
    channel.close();
    const summary = ANIMATIONS.map((animations) => {
      const runs = results.filter((result) => result.animations === animations);
      return { animations, starts: runs.length, passed: runs.filter((run) => run.passed).length };
    });
    writeFileSync(
      join(output, "report.json"),
      `${JSON.stringify({ label, createdAt: new Date().toISOString(), summary, toggles, results }, null, 2)}\n`,
    );
    logger.info(`Summary: ${JSON.stringify(summary)}. Report: ${join(output, "report.json")}`);
    restoreAnimations();
  }
  if ([...toggles, ...results].some((result) => !result.passed)) throw new Error("Some pinned agents are not visible.");
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
