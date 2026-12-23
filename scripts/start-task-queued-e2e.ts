import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, AGENT_TASK_LIMIT_DEFAULT } from "@openbot/contracts/ipc";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/start-task-queued-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-start-task-queued-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, "codex");
const fakeLog = join(root, "codex.jsonl");
const release = (name: string) => join(root, `release-${name}`);

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const PERSON = { id: "local", name: "Alex" };
const UNFINISHED_LIMIT = 8;
const CALLS = UNFINISHED_LIMIT + 1;
const RUNNING = [1, 2, 3, 4];
const WAITING = [5, 6, 7, 8];
assert.equal(AGENT_TASK_LIMIT_DEFAULT, RUNNING.length);

const FAKE_CODEX = `#!/usr/bin/env node
const { appendFileSync, existsSync } = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.160.1\\n");
  process.exit(0);
}
const LOG = ${JSON.stringify(fakeLog)};
const RELEASE = ${JSON.stringify(release(""))};
const CALLS = ${CALLS};
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
const waiting = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const log = (entry) => appendFileSync(LOG, JSON.stringify(entry) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const finish = (threadId, turnId) => {
  const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
  write({ method: "item/completed", params: { threadId, turnId, item } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const startTasks = (threadId, turnId, mode) => {
  let open = CALLS;
  const call = (n) => {
    const id = "tool-" + turnId + "-" + n;
    waiting.set(id, (message) => {
      log({ kind: "tool", mode, n, result: message.result ?? null });
      if (--open === 0) return finish(threadId, turnId);
      if (mode === "sequential") call(n + 1);
    });
    const task = { title: mode + " task " + n, brief: "HOLD<" + mode + "-" + n + ">" };
    write({ id, method: "item/tool/call", params: { threadId, turnId, callId: "call-" + id, namespace: "openbot", tool: "tool_call", arguments: { name: "openbot.start_task", arguments: task } } });
  };
  if (mode === "sequential") return call(1);
  for (let n = 1; n <= CALLS; n += 1) call(n);
};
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
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/name/set": return write({ id: message.id, result: {} });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + (++turns);
      const text = (params.input || []).map((item) => item.text || "").join("\\n");
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      const mode = text.match(/START<(sequential|parallel)>/)?.[1];
      const hold = text.match(/HOLD<([a-z]+-\\d+)>/)?.[1];
      log({ kind: "turn", hold: hold ?? null, text });
      if (mode) return startTasks(params.threadId, turnId, mode);
      const wait = () => (!hold || existsSync(RELEASE + hold) ? finish(params.threadId, turnId) : setTimeout(wait, 25));
      return setTimeout(wait, 25);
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
      else if (!message.method && waiting.has(message.id)) {
        const next = waiting.get(message.id);
        waiting.delete(message.id);
        next(message);
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

type Mode = "sequential" | "parallel";

type LogEntry =
  | {
      kind: "tool";
      mode: Mode;
      n: number;
      result: { success: boolean; contentItems: { type: string; text: string }[] } | null;
    }
  | { kind: "turn"; hold: string | null; text: string };

interface StartResult {
  n: number;
  success: boolean;
  state: string | null;
  text: string;
}

interface ModeRun {
  mode: Mode;
  results: StartResult[];
  openThreads: string;
  taskReport: string;
}

const report: {
  runs: ModeRun[];
  checks: { name: string; passed: boolean }[];
  passed: boolean;
  error?: string;
} = { runs: [], checks: [], passed: false };

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function entries(): LogEntry[] {
  if (!existsSync(fakeLog)) return [];
  return completeLines(readFileSync(fakeLog, "utf8"))
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function pass(name: string, actual: unknown, expected: unknown) {
  const entry = { name, passed: false };
  report.checks.push(entry);
  assert.deepEqual(actual, expected, name);
  entry.passed = true;
}

const lineWith = (text: string, start: string) => text.split("\n").find((line) => line.includes(start)) ?? "";

function startResults(mode: Mode): StartResult[] {
  return entries()
    .flatMap((entry) => (entry.kind === "tool" && entry.mode === mode ? [entry] : []))
    .map(({ n, result }) => {
      const text = result?.contentItems.map((item) => item.text).join("") ?? "";
      return { n, success: result?.success === true, state: JSON.parse(text).state ?? null, text };
    })
    .sort((left, right) => left.n - right.n);
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  timezone: () => "UTC",
});

function idle(agentId: string) {
  return waitFor("the main chat to be idle", () =>
    agents
      .listQueue(agentId)
      .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status)),
  );
}

async function check(mode: Mode) {
  const agent = await runCauseEffect(
    agents.createAgent({
      name: `Lead ${mode}`,
      description: "Starts tasks.",
      avatarSeed: mode,
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await idle(agent.id);
  const holds = () =>
    entries().flatMap((entry) => (entry.kind === "turn" && entry.hold?.startsWith(mode) ? [entry.hold] : []));
  const run: ModeRun = { mode, results: [], openThreads: "", taskReport: "" };
  report.runs.push(run);

  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: `START<${mode}>` }, PERSON));
  await waitFor("each start_task result", () => startResults(mode).length === CALLS);
  await waitFor("the running tasks", () => holds().length >= RUNNING.length);
  await idle(agent.id);
  run.results = startResults(mode);
  const inState = (state: string | null) =>
    run.results.filter((result) => result.success && result.state === state).map((result) => result.n);
  pass(`${mode}: the tasks that start have no queued state`, inState(null), RUNNING);
  pass(`${mode}: the tasks that wait are queued`, inState("queued"), WAITING);
  pass(
    `${mode}: each queued result gives the reason and the limit`,
    run.results
      .filter((result) => result.text.includes("waits for a free thread. This agent can run 4 at the same time."))
      .map((result) => result.n),
    WAITING,
  );
  pass(
    `${mode}: the task over the unfinished limit is refused`,
    run.results.filter((result) => !result.success).map((result) => result.n),
    [CALLS],
  );
  pass(
    `${mode}: only the tasks up to the limit run`,
    holds().sort(),
    RUNNING.map((n) => `${mode}-${n}`),
  );

  const threads = (text: string, state: string) =>
    [...text.matchAll(/"\w+ task (\d)" \(taskId [^,)]+(?:, ([^)]+))?\)/gu)]
      .filter((match) => (match[2] ?? "") === state)
      .map((match) => Number(match[1]))
      .sort();
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: `STATUS<${mode}>` }, PERSON));
  const status = await waitFor("the status turn", () =>
    entries().find((entry) => entry.kind === "turn" && entry.text.includes(`STATUS<${mode}>`)),
  );
  assert.ok(status.kind === "turn");
  run.openThreads = lineWith(status.text, "your open threads");
  pass(`${mode}: the open threads note names the working tasks`, threads(run.openThreads, "working"), RUNNING);
  pass(
    `${mode}: the open threads note names the queued tasks and the reason`,
    threads(run.openThreads, "queued: waits for a free thread"),
    WAITING,
  );
  await idle(agent.id);

  writeFileSync(release(`${mode}-1`), "");
  await waitFor("the first queued task to start", () => holds().includes(`${mode}-5`));
  const finished = await waitFor("the task report", () =>
    entries().find((entry) => entry.kind === "turn" && entry.text.includes(`task "${mode} task 1" (taskId`)),
  );
  assert.ok(finished.kind === "turn");
  run.taskReport = finished.text;
  pass(
    `${mode}: the task report lists the waiting tasks apart from the running tasks`,
    threads(lineWith(finished.text, "Queued, not running:"), "waits for a free thread"),
    [6, 7, 8],
  );
  pass(
    `${mode}: the task report lists the running tasks`,
    threads(lineWith(finished.text, "Still running:"), ""),
    [2, 3, 4, 5],
  );

  for (let n = 2; n <= UNFINISHED_LIMIT; n += 1) writeFileSync(release(`${mode}-${n}`), "");
  await waitFor("each task to run", () => holds().length === UNFINISHED_LIMIT);
  await waitFor("each task to end", () => agents.listTasks(agent.id).tasks.every((task) => task.state === "idle"));
  pass(
    `${mode}: each task runs one time`,
    holds().sort(),
    [...RUNNING, ...WAITING].map((n) => `${mode}-${n}`),
  );
  await idle(agent.id);
}

try {
  await runCauseEffect(agents.initialize());
  await check("sequential");
  await check("parallel");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop());
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}

process.stdout.write(
  `start_task queue E2E ${report.passed ? "passed" : `failed: ${report.error}`}: ${join(OUT, "report.json")}\n`,
);
