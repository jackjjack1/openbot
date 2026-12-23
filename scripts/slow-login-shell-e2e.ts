import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/slow-login-shell-e2e");
const ROOT_VARIABLE = "OPENBOT_SLOW_LOGIN_SHELL_E2E_ROOT";
const SYSTEM_FOLDERS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
const SCENARIOS = {
  "slow-while-running": ["running"],
  "slow-at-launch": ["prepare", "launch"],
  "one-refresh": ["prepare", "refresh"],
} as const;
type Step = (typeof SCENARIOS)[keyof typeof SCENARIOS][number];

interface StepReport {
  step: Step;
  passed: boolean;
  checks: { name: string; passed: boolean; detail?: unknown }[];
  error?: string;
}

const inherited = process.env[ROOT_VARIABLE];
if (inherited === undefined) {
  const installed = SYSTEM_FOLDERS.flatMap((folder) => ["codex", "cline"].map((name) => join(folder, name))).filter(
    (path) => {
      try {
        execFileSync("/usr/bin/test", ["-x", path]);
        return true;
      } catch {
        return false;
      }
    },
  );
  assert.deepEqual(installed, [], "This check needs a computer with no codex or cline in a system folder.");
  const reports = Object.fromEntries(
    await Promise.all(
      Object.entries(SCENARIOS).map(async ([name, steps]) => [name, await runScenario(name, steps)] as const),
    ),
  );
  const passed = Object.values(reports).every((steps) => steps.every((step) => step.passed));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ passed, scenarios: reports }, null, 2)}\n`);
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  process.exit(passed ? 0 : 1);
}

async function runScenario(name: string, steps: readonly Step[]): Promise<StepReport[]> {
  const scenarioRoot = await mkdtemp(join(tmpdir(), `openbot-${name}-`));
  const home = join(scenarioRoot, "home");
  const tools = join(home, ".nvm", "bin");
  mkdirSync(tools, { recursive: true });
  mkdirSync(join(home, ".codex"));
  writeFileSync(
    join(home, ".bash_profile"),
    `while [ -e "${join(scenarioRoot, "slow-shell")}" ]; do sleep 0.2; done\nexport PATH="${tools}:/usr/bin:/bin"\n`,
  );
  const reports: StepReport[] = [];
  for (const step of steps) {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      [ROOT_VARIABLE]: scenarioRoot,
      HOME: home,
      CODEX_HOME: join(home, ".codex"),
      SHELL: "/bin/bash",
      PATH: "/usr/bin:/bin",
      OPENBOT_SLOW_LOGIN_SHELL_E2E_NODE: execFileSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).trim(),
    };
    delete env.OPENBOT_CODEX_PATH;
    const child = spawn(process.execPath, [import.meta.filename, step], { stdio: "inherit", env });
    await new Promise((done) => child.once("exit", done));
    const path = join(scenarioRoot, `${step}.json`);
    const report: StepReport = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : { step, passed: false, checks: [], error: "The step wrote no report." };
    reports.push(report);
    if (!report.passed) break;
  }
  await rm(scenarioRoot, { recursive: true, force: true });
  return reports;
}

const root = inherited;
const step = Object.values(SCENARIOS)
  .flat()
  .find((candidate) => candidate === process.argv[2]);
assert.ok(step);
const userData = join(root, "user-data");
const home = join(root, "home");
const slowShell = join(root, "slow-shell");
const fakeLog = join(root, "codex.jsonl");
const NODE = process.env.OPENBOT_SLOW_LOGIN_SHELL_E2E_NODE;

const RECOVERY_DELAY_MS = 30_000;
const nativeSetTimeout = globalThis.setTimeout;
function fasterSetTimeout(...args: Parameters<typeof setTimeout>) {
  const [handler, delay, ...rest] = args;
  return nativeSetTimeout(handler, step === "launch" && delay === RECOVERY_DELAY_MS ? 1_000 : delay, ...rest);
}
Object.defineProperty(globalThis, "setTimeout", { value: fasterSetTimeout, configurable: true, writable: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { loginSearchPath } = await import("../src/backend/cli");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_CODEX = `#!${NODE}
const { appendFileSync } = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.170.0\\n");
  process.exit(0);
}
const LOG = ${JSON.stringify(fakeLog)};
const config = { config: { mcp_servers: {} }, layers: [] };
let buffer = "";
let threads = 0;
let turns = 0;
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
appendFileSync(LOG, JSON.stringify({ pid: process.pid }) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-6-luna", displayName: "GPT-6 Luna" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": {
      const id = "thread-" + process.pid + "-" + (++threads);
      return write({ id: message.id, result: { thread: { id, turns: [] } } });
    }
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/archive": return write({ id: message.id, result: {} });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      const item = { type: "agentMessage", id: "message-" + turnId, text: "Report: all good.", phase: "final_answer" };
      write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
    }
    case "turn/interrupt": {
      write({ id: message.id, result: {} });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted" } } });
    }
    default:
      return write({ id: message.id, error: { code: -32601, message: "Method not found: " + message.method } });
  }
};
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line) {
      const message = JSON.parse(line);
      if (message.method && message.id !== undefined) answer(message);
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = { ...idleAgentBrowser, prepareSecret: unused };

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => nativeSetTimeout(done, 50));
  }
}

const report: StepReport = { step, passed: false, checks: [] };
function pass(name: string, condition: boolean, detail?: unknown) {
  report.checks.push({ name, passed: condition, ...(detail === undefined ? {} : { detail }) });
  assert.ok(condition, `${name}: ${JSON.stringify(detail)}`);
}

function codexPids(): number[] {
  if (!existsSync(fakeLog)) return [];
  return completeLines(readFileSync(fakeLog, "utf8"))
    .filter(Boolean)
    .map((line) => JSON.parse(line).pid);
}

writeFileSync(join(home, ".nvm", "bin", "codex"), FAKE_CODEX, { mode: 0o755 });
if (step === "launch" || step === "refresh") writeFileSync(slowShell, "");
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  requestTimeoutMs: 2_000,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex" && provider !== "cline"),
});

const row = (provider: string) => {
  const found = agents.getStatus().providers?.find((candidate) => candidate.id === provider);
  return { state: found?.state, message: found?.message };
};
const deliveryStatus = (id: string) => mailbox.getDelivery(id)?.delivery.status;
const CODEX_MISSING = { state: "error", message: sourceText("error.provider.codexMissing") };
const CLINE_MISSING = { state: "not-installed", message: sourceText("error.provider.clineMissing") };

async function createRoutine() {
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Supervisor",
      description: "Checks progress.",
      avatarSeed: "supervisor",
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await waitFor(
    "the first chat turn to end",
    () =>
      agents
        .listQueue(agent.id)
        .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status)),
    20_000,
  );
  agents.createRoutine({
    agentId: agent.id,
    name: "Progress check",
    instruction: "Check the progress and report.",
    active: false,
    timezone: "UTC",
    schedule: { kind: "daily", time: "09:00" },
    runIn: "thread",
  });
}

async function startRun(): Promise<string> {
  const agent = agents.listAgents()[0];
  assert.ok(agent);
  const routine = agents.listRoutines(agent.id)[0];
  assert.ok(routine);
  const run = await runCauseEffect(agents.testRoutine({ agentId: agent.id, routineId: routine.id }));
  assert.ok(run.deliveryId);
  return run.deliveryId;
}

async function runCompletes(deliveryId: string) {
  await waitFor("the routine run to complete", () => deliveryStatus(deliveryId) === "completed", 20_000);
  pass("The waiting routine run completes", true, row("codex"));
}

async function checkWhileRunning() {
  await createRoutine();
  const realNow = Date.now;
  Date.now = () => realNow() + 61_000;
  writeFileSync(slowShell, "");
  const before = await runCauseEffect(loginSearchPath());
  await new Promise((done) => nativeSetTimeout(done, 6_000));
  const after = await runCauseEffect(loginSearchPath());
  pass("A slow shell keeps the folders of the last shell that answered", after.join() === before.join(), after.length);
  const pid = codexPids().at(-1);
  assert.ok(pid);
  process.kill(pid, "SIGKILL");
  await waitFor("Codex to stop", () => row("codex").state !== "available", 5_000);
  await waitFor("Codex to start again", () => row("codex").state === "available", 10_000);
  pass("Codex starts again while the shell is still slow", existsSync(slowShell));
  await runCompletes(await startRun());
}

async function checkNotFoundAtLaunch(): Promise<string> {
  await waitFor("the first start to fail", () => agents.getStatus().phase === "blocked", 20_000);
  assert.deepEqual(row("codex"), CODEX_MISSING);
  assert.deepEqual(row("cline"), CLINE_MISSING);
  pass("Both providers show Not downloaded", true, { codex: row("codex"), cline: row("cline") });
  const deliveryId = await startRun();
  pass("The routine run waits", deliveryStatus(deliveryId) === "queued", deliveryStatus(deliveryId));
  return deliveryId;
}

async function checkAtLaunch() {
  const deliveryId = await checkNotFoundAtLaunch();
  await new Promise((done) => nativeSetTimeout(done, 3_000));
  pass("The run still waits while the shell does not answer", deliveryStatus(deliveryId) === "queued");
  await rm(slowShell);
  await runCompletes(deliveryId);
  await waitFor("Cline to be checked again", () => row("cline").state !== "checking", 5_000);
  assert.deepEqual(row("cline"), CLINE_MISSING);
  pass("A provider that is not installed keeps Not downloaded", true, row("cline"));
}

async function checkOneRefresh() {
  const deliveryId = await checkNotFoundAtLaunch();
  await rm(slowShell);
  await runCauseEffect(agents.refreshProviders({ automatic: false }));
  pass("One Refresh finds Codex", row("codex").state === "available", row("codex"));
  await runCompletes(deliveryId);
}

try {
  await runCauseEffect(agents.initialize());
  if (step === "prepare") await createRoutine();
  if (step === "running") await checkWhileRunning();
  if (step === "launch") await checkAtLaunch();
  if (step === "refresh") await checkOneRefresh();
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await rm(slowShell, { force: true });
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  writeFileSync(join(root, `${step}.json`), JSON.stringify(report));
  process.exit(report.passed ? 0 : 1);
}
