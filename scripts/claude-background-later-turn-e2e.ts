import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, defaultProviderModel, PLAN_CONTINUATION_ITEM_TYPE } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import type { AppServerNotification, AppServerRequest, RequestId, ResponseDecoder } from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-background-later-turn-e2e");
const REPORT = join(OUT, "report.json");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-background-later-turn-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const claudeConfig = join(home, ".claude");
const projectsDir = join(claudeConfig, "projects", "stand-in");
const subagentEnds = join(root, "subagent-ends");
const eventLog = join(root, "events.jsonl");
const claudeExecutable = join(root, "claude");
const CLAUDE_MODEL = defaultProviderModel("claude");
const SUBAGENT_START = "bg-subagent-start";
const SHELL_START = "bg-shell-start";
const STATUS = "bg-status";
const NEW_WORK = "bg-new-work";
const NEW_WORK_GAP = "Write the notes file.";
const STATUS_ANSWER = "Step 2 is still running. I will report the result when it is done.";
const NEW_WORK_ANSWER = "I will write the notes file next.";
const NEW_WORK_DONE = "I wrote the notes file.";
const WAKE_ANSWER = "Step 2 finished. All tests passed.";
const CHECK_MARKER = "OpenBot finish check";
const WAITING_VERDICT = '|"waiting"';
const SUBAGENT_WAIT = "its own background subagents";

process.env.HOME = home;
process.env.OPENBOT_CLAUDE_PATH = claudeExecutable;
process.env.CLAUDE_CONFIG_DIR = claudeConfig;
mkdirSync(projectsDir, { recursive: true });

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
  process.stdout.write("2.1.353 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const transcript = join(${JSON.stringify(projectsDir)}, sessionId + ".jsonl");
const log = (entry) => fs.appendFileSync(${JSON.stringify(eventLog)}, JSON.stringify({ pid: process.pid, sessionId, ...entry }) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let parentUuid = null;
const save = (entry) => {
  fs.appendFileSync(transcript, JSON.stringify({ ...entry, parentUuid, sessionId, timestamp: new Date().toISOString(), isSidechain: false }) + "\\n");
  parentUuid = entry.uuid;
};
const frame = (message) => ({ ...message, parent_tool_use_id: null, session_id: sessionId });
const plain = (message) => {
  const content = message.message && message.message.content;
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("\\n") : "";
};
const reply = (message, text) => {
  save({ type: "user", uuid: message.uuid, message: message.message });
  write(frame({ type: "stream_event", uuid: randomUUID(), user_message_uuid: message.uuid, user_message_uuids: [message.uuid],
    event: { type: "message_start", message: { id: "msg_" + message.uuid, type: "message", role: "assistant", content: [] } } }));
  const uuid = randomUUID();
  const body = { id: "msg_" + message.uuid + "_" + uuid, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)},
    content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
  save({ type: "assistant", uuid, message: body });
  write(frame({ type: "assistant", uuid, message: body, user_message_uuid: message.uuid }));
  write(frame({ uuid: randomUUID(), duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0,
    usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [], user_message_uuid: message.uuid,
    user_message_uuids: [message.uuid], subtype: "success", is_error: false, result: text, terminal_reason: "completed", type: "result" }));
};
const wake = (text) => {
  const uuid = randomUUID();
  const body = { id: "msg_wake_" + uuid, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)},
    content: [{ type: "text", text }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } };
  save({ type: "assistant", uuid, message: body });
  write(frame({ type: "assistant", uuid, message: body }));
  write(frame({ type: "result", subtype: "success", is_error: false, result: text, uuid: randomUUID(), duration_ms: 1,
    duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] }));
};
const SUBAGENT = { task_id: "bg-build", run_id: "run-build", task_type: "local_agent", subagent_type: "general-purpose",
  description: "Build and test" };
const SHELL = { task_id: "bg-server", task_type: "local_bash", description: "Dev server" };
let subagentRuns = false;
let kind = "none";
setInterval(() => {
  if (!subagentRuns || !fs.existsSync(${JSON.stringify(subagentEnds)})) return;
  subagentRuns = false;
  log({ event: "subagent-ended" });
  write(frame({ type: "system", subtype: "task_notification", task_id: SUBAGENT.task_id, status: "completed",
    summary: "Build and test", output_file: "", uuid: randomUUID() }));
  write(frame({ type: "system", subtype: "background_tasks_changed", tasks: [], uuid: randomUUID() }));
  wake(${JSON.stringify(WAKE_ANSWER)});
}, 25).unref();
const startBackground = (message, task, answer) => {
  write(frame({ type: "system", subtype: "task_started", ...task, uuid: randomUUID() }));
  write(frame({ type: "system", subtype: "background_tasks_changed", tasks: [task], uuid: randomUUID() }));
  reply(message, answer);
};
const turn = (message) => {
  const text = plain(message);
  if (text.includes(${JSON.stringify(CHECK_MARKER)})) {
    const offersWaiting = text.includes(${JSON.stringify(WAITING_VERDICT)});
    const namesSubagents = text.includes(${JSON.stringify(SUBAGENT_WAIT)});
    const newWork = text.includes(${JSON.stringify(NEW_WORK)});
    log({ event: "finish-check", offersWaiting, namesSubagents, newWork });
    const verdict = text.includes(${JSON.stringify(NEW_WORK_DONE)})
      ? { verdict: "done" }
      : newWork || !offersWaiting
      ? { verdict: "continue", missing: newWork ? ${JSON.stringify(NEW_WORK_GAP)} : "Report the result of step 2." }
      : { verdict: "waiting" };
    return reply(message, JSON.stringify(verdict));
  }
  if (text.includes(${JSON.stringify(SUBAGENT_START)})) {
    kind = "subagent";
    subagentRuns = true;
    return startBackground(message, SUBAGENT, "Step 2 runs in a background subagent. I will report the result when it is done.");
  }
  if (text.includes(${JSON.stringify(SHELL_START)})) {
    kind = "shell";
    return startBackground(message, SHELL, "The dev server runs in the background. I will report the result when it is done.");
  }
  if (text.includes(${JSON.stringify(NEW_WORK_GAP)})) {
    log({ event: "new-work-continued", kind });
    return reply(message, ${JSON.stringify(NEW_WORK_DONE)});
  }
  if (text.includes(${JSON.stringify(NEW_WORK)})) {
    log({ event: "new-work-turn", kind });
    return reply(message, ${JSON.stringify(NEW_WORK_ANSWER)});
  }
  if (text.includes(${JSON.stringify(STATUS)}) || text.includes("OpenBot note")) {
    log({ event: "status-turn", kind });
    return reply(message, ${JSON.stringify(STATUS_ANSWER)});
  }
  reply(message, "Done.");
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
    this.#real.on("notification", (notification) => this.emit("notification", notification));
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

type LoggedEvent = {
  event: string;
  sessionId: string;
  pid: number;
  kind?: string;
  offersWaiting?: boolean;
  namesSubagents?: boolean;
  newWork?: boolean;
};

const events = (): LoggedEvent[] =>
  existsSync(eventLog) ? completeLines(readFileSync(eventLog, "utf8")).map((line) => JSON.parse(line)) : [];
const named = (name: string) => events().filter((entry) => entry.event === name);

const report: {
  subagentStatus?: { checks: LoggedEvent[]; statusTurns: number; continuationLines: string[] };
  subagentNewWork?: { checks: LoggedEvent[]; continued: number };
  shellStatus?: { checks: LoggedEvent[]; statusTurns: number };
  wakeReply?: boolean;
  events?: LoggedEvent[];
  passed: boolean;
  error?: string;
} = { passed: false };

await writeFile(claudeExecutable, STAND_IN_CLAUDE, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  finishCheck: true,
  clientFactory: (_provider, cli) => new ClaudeStandIn(cli),
});
const ended = (status: string | undefined) =>
  status === "completed" || status === "failed" || status === "interrupted" || status === "cancelled";
const settled = (deliveryId: string) =>
  waitFor(`delivery ${deliveryId} to end`, () => {
    const status = mailbox.getDelivery(deliveryId)?.delivery.status;
    return ended(status) ? status : null;
  });
const allSettled = (agentId: string) =>
  agents.listQueue(agentId).deliveries.every((delivery) => ended(delivery.status));
const chat = (agentId: string) => {
  const threadId = store.list().find((agent) => agent.id === agentId)?.threadId ?? null;
  return database.readConversation(agentId, threadId).messages;
};
const continuationLines = (agentId: string) =>
  chat(agentId)
    .filter((message) => message.itemType === PLAN_CONTINUATION_ITEM_TYPE)
    .map((message) => message.text);
const send = async (agentId: string, text: string) => {
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text, attachmentDraftIds: [] }));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId, "The message has a delivery.");
  return deliveryId;
};
const waitsInBackground = (agentId: string) =>
  agents.getRuntimeSnapshot().backgroundWork?.some((work) => work.agentId === agentId) === true;
const createAgent = async (name: string, initialMessage: string) => {
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: "Starts background work and reports when it ends.",
      avatarSeed: initialMessage,
      avatarHue: null,
      initialMessage,
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  await waitFor(`the first turn of ${name} to end`, () => allSettled(agent.id) && waitsInBackground(agent.id));
  return agent;
};
const checksSince = (mark: number) => named("finish-check").slice(mark);

try {
  await runCauseEffect(agents.initialize());

  const builder = await createAgent("Builder", SUBAGENT_START);
  let mark = named("finish-check").length;
  assert.equal(await send(builder.id, STATUS).then(settled), "completed");
  await waitFor("the finish check of the status turn", () => checksSince(mark).length > 0);
  await waitFor("the status request to settle", () => allSettled(builder.id));
  const statusChecks = checksSince(mark);
  assert.ok(
    statusChecks.every((check) => check.offersWaiting && check.namesSubagents),
    "The finish check knows that the agent waits on its own background subagent.",
  );

  mark = named("finish-check").length;
  assert.equal(await send(builder.id, NEW_WORK).then(settled), "completed");
  await waitFor("the new request to continue", () => named("new-work-continued").length > 0);
  await waitFor("the new request to settle", () => allSettled(builder.id));
  report.subagentNewWork = {
    checks: checksSince(mark),
    continued: named("new-work-continued").filter((entry) => entry.kind === "subagent").length,
  };
  assert.equal(
    report.subagentNewWork.continued,
    1,
    "An unfinished new request still continues while the subagent runs.",
  );
  assert.ok(waitsInBackground(builder.id), "The background subagent still runs after the later turns.");

  writeFileSync(subagentEnds, "1");
  await waitFor("the wake reply after the background subagent ends", () =>
    chat(builder.id).some((message) => message.author !== "user" && message.text === WAKE_ANSWER),
  );
  await waitFor("the background-work row to clear", () => !waitsInBackground(builder.id));
  report.wakeReply = true;
  report.subagentStatus = {
    checks: statusChecks,
    statusTurns: named("status-turn").filter((entry) => entry.kind === "subagent").length,
    continuationLines: continuationLines(builder.id),
  };
  assert.equal(report.subagentStatus.statusTurns, 1, "A plain status answer gets no automatic continuation.");
  assert.ok(
    !chat(builder.id).some(
      (message) =>
        message.text === sourceText("status.agent.continuationLimitReached") ||
        message.text === sourceText("status.agent.planStopped"),
    ),
    "The chat does not say that the agent stopped before the request was done.",
  );

  const server = await createAgent("Server", SHELL_START);
  mark = named("finish-check").length;
  assert.equal(await send(server.id, STATUS).then(settled), "completed");
  await waitFor(
    "the continuation of the shell status turn",
    () => named("status-turn").filter((entry) => entry.kind === "shell").length >= 2,
  );
  report.shellStatus = {
    checks: checksSince(mark),
    statusTurns: named("status-turn").filter((entry) => entry.kind === "shell").length,
  };
  assert.ok(
    report.shellStatus.checks.every((check) => !check.offersWaiting),
    "A background shell command alone keeps today's finish check, with no waiting verdict.",
  );
  assert.ok(report.shellStatus.statusTurns >= 2, "A background shell command alone does not stop the continuation.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  report.events = events();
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
