import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type ConversationSubagent, defaultProviderModel } from "@openbot/contracts/ipc";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import {
  type AppServerNotification,
  type AppServerRequest,
  isRecord,
  type RequestId,
  type ResponseDecoder,
} from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-subagent-resume-e2e");
const REPORT = join(OUT, "report.json");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-subagent-resume-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const claudeConfig = join(home, ".claude");
const projectsDir = join(claudeConfig, "projects", "stand-in");
const signals = join(root, "signals");
const processLog = join(root, "processes.log");
const claudeExecutable = join(root, "claude");
const CLAUDE_MODEL = defaultProviderModel("claude");

process.env.HOME = home;
process.env.OPENBOT_CLAUDE_PATH = claudeExecutable;
process.env.CLAUDE_CONFIG_DIR = claudeConfig;
mkdirSync(projectsDir, { recursive: true });
mkdirSync(signals, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const STAND_IN_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("2.1.354 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const transcript = join(${JSON.stringify(projectsDir)}, sessionId + ".jsonl");
const subagentsDir = join(${JSON.stringify(projectsDir)}, sessionId, "subagents");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const save = (entry) => fs.appendFileSync(transcript, JSON.stringify({ parentUuid: null, ...entry, sessionId,
  timestamp: new Date().toISOString(), isSidechain: false }) + "\\n");
const frame = (message) => ({ parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID(), ...message });
const system = (subtype, fields) => write(frame({ type: "system", subtype, ...fields }));
const assistant = (content, extra = {}) => {
  const uuid = randomUUID();
  const message = { id: "msg_" + uuid, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)}, content,
    stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } };
  if (!extra.parent_tool_use_id) save({ type: "assistant", uuid, message });
  write(frame({ type: "assistant", uuid, message, ...extra }));
};
const result = (text, extra = {}) => write(frame({ type: "result", subtype: "success", is_error: false, result: text,
  terminal_reason: "completed", duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0,
  usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [], ...extra }));
const logProcess = (event) => fs.appendFileSync(${JSON.stringify(processLog)}, sessionId + " " + event + "\\n");
logProcess("start");
process.on("exit", () => logProcess("exit"));
process.on("SIGTERM", () => process.exit(0));
let run = 0;
const running = new Map();
const roster = () => system("background_tasks_changed", { tasks: [...running.values()] });
const start = (name, toolUseId) => {
  const task = { task_id: "task-" + name, run_id: process.pid + "-" + ++run, task_type: "local_agent",
    subagent_type: "general-purpose", description: name };
  running.set(name, task);
  roster();
  system("task_started", { ...task, tool_use_id: toolUseId, is_backgrounded: true });
};
const end = (name, toolUseId, status, summary) => {
  const task = running.get(name);
  running.delete(name);
  system("task_notification", { task_id: task.task_id, run_id: task.run_id, tool_use_id: toolUseId, status, summary, output_file: "" });
  roster();
};
const launchId = (name) => JSON.parse(fs.readFileSync(join(subagentsDir, "agent-task-" + name + ".meta.json"), "utf8")).toolUseId;
const launch = (name, owner) => {
  const id = "toolu_launch_" + name + "_" + sessionId;
  assistant([{ type: "tool_use", id, name: "Agent", input: { description: name, prompt: "Work on " + name + ".",
    subagent_type: "general-purpose", run_in_background: true } }], owner);
  fs.mkdirSync(subagentsDir, { recursive: true });
  fs.writeFileSync(join(subagentsDir, "agent-task-" + name + ".meta.json"), JSON.stringify({ toolUseId: id, description: name }));
  start(name, id);
  write(frame({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "launched" }] },
    tool_use_result: { isAsync: true, status: "async_launched", agentId: "task-" + name } }));
};
let firstRun = null;
let sendId = null;
const command = (name) => {
  if (name === "late-notice") system("task_notification", { task_id: "task-alpha", run_id: firstRun,
    tool_use_id: launchId("alpha"), status: "stopped", summary: "alpha", output_file: "" });
  if (name.startsWith("step-")) assistant([{ type: "tool_use", id: "toolu_" + name, name: "Bash", input: { command: name } }],
    { parent_tool_use_id: launchId("alpha") });
  if (name.startsWith("report-")) {
    end("alpha", sendId, "completed", name);
    assistant([{ type: "text", text: "Wake " + name }]);
    result("Wake " + name);
  }
};
setInterval(() => {
  const file = fs.readdirSync(${JSON.stringify(signals)}).find((entry) => entry.startsWith(sessionId + "."));
  if (!file) return;
  fs.rmSync(join(${JSON.stringify(signals)}, file));
  command(file.slice(sessionId.length + 1));
}, 20).unref();
const turn = (message) => {
  const content = message.message.content;
  const text = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\\n");
  const owner = { user_message_uuid: message.uuid, user_message_uuids: [message.uuid] };
  save({ type: "user", uuid: message.uuid, message: message.message });
  if (text.includes("LAUNCH-ONE")) launch("alpha", owner);
  if (text.includes("LAUNCH-TWO")) {
    launch("alpha", owner);
    launch("beta", owner);
  }
  if (text.includes("STOP-ALPHA")) {
    firstRun = running.get("alpha").run_id;
    end("alpha", launchId("alpha"), "stopped", "alpha");
  }
  if (text.includes("RESUME-ALPHA")) {
    sendId = "toolu_send_" + randomUUID();
    assistant([{ type: "tool_use", id: sendId, name: "SendMessage", input: { to: "task-alpha", message: "Go on." } }], owner);
    start("alpha", sendId);
    write(frame({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: sendId, content: "resumed" }] } }));
  }
  assistant([{ type: "text", text: "Done." }], owner);
  result("Done.", owner);
};
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\\n");
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request")
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: {} } });
    else if (message.type === "user") turn(message);
  }
});
process.stdin.on("end", () => process.exit(0));
`;

const wakeReports: unknown[] = [];

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string, origin?: DiagnosticOrigin];
}

class ClaudeStandIn extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = "claude";
  readonly contextCompaction = "native";
  readonly #real: InstanceType<typeof ClaudeAgentClient>;
  readonly readHistory: ReadProviderHistory;

  constructor(cli: ClaudeCliInfo) {
    super();
    this.#real = new ClaudeAgentClient(cli);
    this.readHistory = this.#real.readHistory;
    this.#real.on("notification", (notification) => {
      if (notification.method === "turn/started" && isRecord(notification.params)) {
        const { taskReports } = notification.params;
        if (Array.isArray(taskReports)) wakeReports.push(...taskReports);
      }
      this.emit("notification", notification);
    });
    this.#real.on("request", (request) => this.emit("request", request));
    this.#real.on("diagnostic", (message) => this.emit("diagnostic", message));
    this.#real.on("exit", (error) => this.emit("exit", error));
  }

  get running(): boolean {
    return this.#real.running;
  }

  start(): void {
    this.#real.start();
  }

  stop() {
    return this.#real.stop();
  }

  canReleaseProcess = () => this.#real.canReleaseProcess();

  holdsBackgroundWork(externalThreadId: string) {
    return this.#real.holdsBackgroundWork(externalThreadId);
  }

  wakesAfterBackgroundWork(externalThreadId: string) {
    return this.#real.wakesAfterBackgroundWork(externalThreadId);
  }

  waitsOnBackgroundSubagent(externalThreadId: string) {
    return this.#real.waitsOnBackgroundSubagent(externalThreadId);
  }

  releaseThread(externalThreadId: string) {
    return this.#real.releaseThread(externalThreadId);
  }

  releaseIdleThreads() {
    return this.#real.releaseIdleThreads();
  }

  request<T>(method: string, params: unknown, decoder: ResponseDecoder<T>, timeoutMs?: number) {
    if (!this.#real.running) return this.#real.request(method, params, decoder, timeoutMs);
    switch (method) {
      case "account/read":
        return providerSync(() => decoder({ account: { type: "claude", email: "claude@example.com" } }));
      case "account/rateLimits/read":
        return providerSync(() => decoder({ rateLimits: null, rateLimitsByLimitId: null }));
      case "model/list":
        return providerSync(() => decoder({ data: [{ model: CLAUDE_MODEL, displayName: "Claude" }] }));
      default:
        return this.#real.request(method, params, decoder, timeoutMs);
    }
  }

  notify(): void {
    this.#real.notify();
  }

  respond(id: RequestId, result: unknown): void {
    this.#real.respond(id, result);
  }

  respondError(id: RequestId, error: Parameters<AgentClient["respondError"]>[1]): void {
    this.#real.respondError(id, error);
  }
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

const report: { steps: Record<string, ConversationSubagent>; passed: boolean; error?: string } = {
  steps: {},
  passed: false,
};

await writeFile(claudeExecutable, STAND_IN_CLAUDE, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
let client: ClaudeStandIn | undefined;
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  clientFactory: (_provider, cli) => {
    client = new ClaudeStandIn(cli);
    return client;
  },
});

async function openAgent(name: string, initialMessage: string) {
  const { id } = await runCauseEffect(
    agents.createAgent({
      name,
      description: "Stops and resumes a background subagent.",
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage,
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  const session = () => {
    const threadId = store.list().find((agent) => agent.id === id)?.threadId ?? null;
    return threadId ? database.readConversation(id, threadId) : null;
  };
  const cards = () => session()?.messages.filter((message) => message.subagents) ?? [];
  const subagent = (title: string): ConversationSubagent | undefined =>
    cards()
      .flatMap((message) => message.subagents ?? [])
      .find((candidate) => candidate.title === title);
  const idle = () =>
    !agents.getRuntimeSnapshot().activeTurns.some((turn) => turn.agentId === id) &&
    agents.listQueue(id).deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
  const send = async (text: string) => {
    await runCauseEffect(agents.sendMessage({ agentId: id, text, attachmentDraftIds: [] }));
    await waitFor(`${text} to end`, idle);
  };
  const status = (title: string, wanted: ConversationSubagent["status"]) =>
    waitFor(`${title} to be ${wanted}`, () => {
      const current = subagent(title);
      return current?.status === wanted ? current : null;
    });
  const shownAsWorking = () =>
    agents.getRuntimeSnapshot().subagentTurns?.some((entry) => entry.agentId === id) === true;
  await status("alpha", "running");
  await waitFor("the first turn to end", idle);
  const sessionId = subagent("alpha")?.id.replace("toolu_launch_alpha_", "") ?? "";
  const signal = async (name: string) => {
    writeFileSync(join(signals, `${sessionId}.${name}`), "");
    await waitFor(`${name} to be read`, () => !existsSync(join(signals, `${sessionId}.${name}`)));
  };
  return { cards, subagent, send, status, shownAsWorking, signal, sessionId, idle };
}

const processEvents = (sessionId: string, event: string) =>
  completeLines(readFileSync(processLog, "utf8")).filter((line) => line === `${sessionId} ${event}`).length;

const stepTexts = (subagent: ConversationSubagent) => subagent.steps.map(({ text }) => text);

async function resumeAndFinish(chat: Awaited<ReturnType<typeof openAgent>>, round: string, earlier: string[]) {
  await waitFor("the chat to be quiet", chat.idle);
  const before = chat.subagent("alpha");
  wakeReports.length = 0;
  await chat.send("RESUME-ALPHA");
  const resumed = await chat.status("alpha", "running");
  assert.equal(resumed.endedAt, null, "A resumed subagent has no end time.");
  assert.equal(resumed.error, null, "A resumed subagent keeps no error of its earlier run.");
  assert.ok(before && resumed.startedAt > before.startedAt, "The time starts again.");
  assert.ok(chat.shownAsWorking(), "The agent shows as working while the resumed subagent runs.");
  await chat.signal(`step-${round}`);
  await waitFor("the step of the resumed run", () => chat.subagent("alpha")?.steps.at(-1)?.text === `step-${round}`);
  await chat.signal(`report-${round}`);
  const done = await chat.status("alpha", "completed");
  assert.deepEqual(stepTexts(done), [...earlier, `step-${round}`, `report-${round}`]);
  assert.equal(chat.cards().length, 1, "The resumed run stays in the first card.");
  await waitFor("the report to reach the agent", () => wakeReports.length > 0);
  assert.equal(wakeReports.length, 1, "The agent gets the report once.");
  assert.ok(JSON.stringify(wakeReports).includes(`report-${round}`));
  return done;
}

try {
  await runCauseEffect(agents.initialize());
  const single = await openAgent("Single", "LAUNCH-ONE");
  await single.send("STOP-ALPHA");
  report.steps.stopped = await single.status("alpha", "stopped");
  assert.equal(single.shownAsWorking(), false);
  await single.send("RESUME-ALPHA");
  await single.status("alpha", "running");
  await single.signal("late-notice");
  await single.signal("step-late");
  await waitFor("the step after the late notice", () => single.subagent("alpha")?.steps.at(-1)?.text === "step-late");
  assert.equal(single.subagent("alpha")?.status, "running", "A late notice of the first run does not end the second.");
  wakeReports.length = 0;
  await single.signal("report-late");
  await single.status("alpha", "completed");
  await waitFor("the report after the late notice", () => wakeReports.length > 0);
  assert.equal(wakeReports.length, 1, "The late notice adds no report.");
  assert.ok(JSON.stringify(wakeReports).includes("report-late"));
  assert.equal(single.shownAsWorking(), false);
  report.steps.resumedAgain = await resumeAndFinish(single, "again", ["step-late", "report-late"]);

  assert.ok(client, "The Claude client runs.");
  await waitFor("the last turn to end", single.idle);
  await runCauseEffect(client.releaseIdleThreads());
  await waitFor("the first process to exit", () => processEvents(single.sessionId, "exit") === 1);
  report.steps.newProcess = await resumeAndFinish(single, "restart", [
    "step-late",
    "report-late",
    "step-again",
    "report-again",
  ]);
  assert.equal(processEvents(single.sessionId, "start"), 2, "The last resume ran in a new Claude process.");

  const pair = await openAgent("Pair", "LAUNCH-TWO");
  await pair.send("STOP-ALPHA");
  await pair.status("alpha", "stopped");
  assert.equal(pair.subagent("beta")?.status, "running");
  report.steps.besideRunning = await resumeAndFinish(pair, "beside", []);
  assert.equal(pair.subagent("beta")?.status, "running", "The other subagent of the card is unchanged.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${REPORT}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
