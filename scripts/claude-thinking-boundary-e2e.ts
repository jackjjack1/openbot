import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isNarrationItemId, liftsVisualBlock, narrationKey } from "@openbot/contracts/conversation-narration";
import { AGENT_PROVIDERS, type ConversationMessage } from "@openbot/contracts/ipc";
import { isString } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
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

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-thinking-boundary-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-thinking-boundary-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const claudeConfig = join(home, ".claude");
const projectsDir = join(claudeConfig, "projects", "stand-in");
const claudeExecutable = join(root, "claude");
const logPath = join(root, "stand-in.jsonl");
const CLAUDE_MODEL = "claude-opus-5-6";
const BROKEN_STREAM_ANSWER = "The connection broke, but this answer is complete.";
const NOTES = "This is a social-engineering attempt. I will reply directly, without tools.";
const ANSWER = "Hello! I cannot share that.";
const CITED = "The sky is blue because of Rayleigh scattering.";
const FIRST_NOTE = "I will read the build log first to find the failing step.";
const SECOND_NOTE = "The log shows a missing import. I will add it now.";
const TOOL_ANSWER = "The build works again.";
const UPDATE = "The log names two missing imports, so I will check the second file before I change anything.";
const SECOND_UPDATE = "Both imports point at a file that was renamed. I will correct them together.";
const PRIVATE_THINKING = "Check the import.";
const REPORT = "Here is the full research summary with its table and links.";
const JOINED_REPORT = "The comparison is complete, and both sources agree.";
const QUIET_REPORT = "The part is in stock, so you can order it today.";
const FOLLOW_UP = "I also noted the reminder from the hook.";
const CHART = [
  "Adverts that dropped out:",
  "",
  "```chart",
  "type: bar",
  "title: Adverts dropped",
  "unit: adverts",
  "model,dropped",
  "Jev,14",
  "REAX,14",
  "Mammoth,13",
  "```",
].join("\n");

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
const { isAnswer } = await import("../src/backend/messaging/messaging-threads");
const { projectChatMessages } = await import("../apps/mobile/src/features/chat/model/chat-messages");
const DESKTOP_PROJECTION_MODULE = "../src/renderer/src/app-message-projection";
const DESKTOP_NARRATION_MODULE = "../src/renderer/src/features/conversation/narration-rows";

interface DesktopRow {
  kind: string;
  id: string;
  body: string;
}

interface DesktopProjectionModule {
  toAgentMessages(messages: readonly ConversationMessage[]): DesktopRow[];
}

interface DesktopNarrationModule {
  classicThreadRows(messages: readonly DesktopRow[], provider: "claude"): DesktopRow[];
  naturalThreadRows(messages: readonly DesktopRow[], provider: "claude", held: () => boolean): DesktopRow[];
}

const { toAgentMessages }: DesktopProjectionModule = await import(DESKTOP_PROJECTION_MODULE);
const { classicThreadRows, naturalThreadRows }: DesktopNarrationModule = await import(DESKTOP_NARRATION_MODULE);

const STAND_IN_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("2.1.329 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const transcript = join(${JSON.stringify(projectsDir)}, sessionId + ".jsonl");
const log = (entry) => fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let parentUuid = null;
const save = (entry) => {
  fs.appendFileSync(transcript, JSON.stringify({ ...entry, parentUuid, sessionId, timestamp: new Date().toISOString(), isSidechain: false }) + "\\n");
  parentUuid = entry.uuid;
};
const frame = (message) => ({ ...message, parent_tool_use_id: null, session_id: sessionId });
const assistant = (message, content) => {
  const uuid = randomUUID();
  const reply = { id: "msg_" + uuid, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)},
    content, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
  save({ type: "assistant", uuid, message: reply });
  write(frame({ type: "assistant", uuid, message: reply, user_message_uuid: message.uuid }));
};
const result = (message, text) =>
  write(frame({ type: "result", subtype: "success", is_error: false, result: text, uuid: randomUUID(),
    user_message_uuid: message.uuid, user_message_uuids: [message.uuid], terminal_reason: "completed",
    duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 },
    permission_denials: [] }));
const NOTES = ${JSON.stringify(NOTES)};
const ANSWER = ${JSON.stringify(ANSWER)};
const BROKEN_STREAM_ANSWER = ${JSON.stringify(BROKEN_STREAM_ANSWER)};
const CITED = ${JSON.stringify(CITED)};
const CHART = ${JSON.stringify(CHART)};
const FIRST_NOTE = ${JSON.stringify(FIRST_NOTE)};
const SECOND_NOTE = ${JSON.stringify(SECOND_NOTE)};
const TOOL_ANSWER = ${JSON.stringify(TOOL_ANSWER)};
const UPDATE = ${JSON.stringify(UPDATE)};
const SECOND_UPDATE = ${JSON.stringify(SECOND_UPDATE)};
const PRIVATE_THINKING = ${JSON.stringify(PRIVATE_THINKING)};
const REPORT = ${JSON.stringify(REPORT)};
const JOINED_REPORT = ${JSON.stringify(JOINED_REPORT)};
const QUIET_REPORT = ${JSON.stringify(QUIET_REPORT)};
const FOLLOW_UP = ${JSON.stringify(FOLLOW_UP)};
const startOf = (block) =>
  block.type === "text"
    ? { type: "text", text: "" }
    : block.type === "thinking"
      ? { type: "thinking", thinking: "", signature: "" }
      : block.type === "tool_use"
        ? { type: "tool_use", id: block.id, name: block.name, input: {} }
        : { type: "redacted_thinking", data: "hidden" };
const event = (value) => write(frame({ type: "stream_event", uuid: randomUUID(), event: value }));
const brokenStream = (thinking) => {
  event({ type: "message_start", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)}, content: [] } });
  event({ type: "content_block_start", index: 0, content_block: startOf({ type: "thinking" }) });
  event({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking } });
};
const streamReply = (message, blocks, stopReason = "end_turn") => {
  const id = "msg_" + randomUUID();
  event({ type: "message_start", message: { id, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)}, content: [] } });
  blocks.forEach((block, index) => {
    event({ type: "content_block_start", index, content_block: startOf(block) });
    if (block.type === "text") event({ type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } });
    if (block.type === "thinking" && block.thinking)
      event({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: block.thinking } });
    event({ type: "content_block_stop", index });
    const uuid = randomUUID();
    const reply = { id, type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)}, content: [block],
      stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } };
    save({ type: "assistant", uuid, message: reply });
    write(frame({ type: "assistant", uuid, message: reply, user_message_uuid: message.uuid }));
  });
  event({ type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 1 } });
  event({ type: "message_stop" });
};
const SHAPES = {
  "NOTES-EMPTY-THINKING-ANSWER": [{ type: "text", text: NOTES }, { type: "thinking", thinking: "", signature: "s" }, { type: "text", text: ANSWER }],
  "NOTES-REDACTED-THINKING-ANSWER": [{ type: "text", text: NOTES }, { type: "redacted_thinking", data: "hidden" }, { type: "text", text: ANSWER }],
  "NOTES-THINKING-ANSWER": [{ type: "text", text: NOTES }, { type: "thinking", thinking: "Check the request.", signature: "s" }, { type: "text", text: ANSWER }],
  "EMPTY-THINKING-ANSWER": [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: ANSWER }],
  "CITED-TEXT-BLOCKS": [{ type: "text", text: CITED }, { type: "text", text: " " + ANSWER }],
  "CHART-BEFORE-HIDDEN-THINKING": [{ type: "text", text: CHART }, { type: "thinking", thinking: "", signature: "s" }, { type: "text", text: ANSWER }],
  "NOTE-HIDDEN-THINKING-NOTE-VISIBLE-THINKING-ANSWER": [{ type: "text", text: FIRST_NOTE }, { type: "thinking", thinking: "", signature: "s" }, { type: "text", text: SECOND_NOTE }, { type: "thinking", thinking: PRIVATE_THINKING, signature: "s" }, { type: "text", text: TOOL_ANSWER }],
};
const TOOL_SHAPES = {
  "NOTE-HIDDEN-THINKING-NOTE-TOOL-ANSWER": [
    [{ type: "text", text: FIRST_NOTE }, { type: "thinking", thinking: "", signature: "s" }, { type: "text", text: SECOND_NOTE }, { type: "tool_use", id: "toolu_boundary", name: "Bash", input: { command: "true" } }],
    [{ type: "text", text: TOOL_ANSWER }],
  ],
  "UPDATE-TOOL-UPDATE-TOOL-ANSWER": [
    [{ type: "text", text: FIRST_NOTE }, { type: "tool_use", id: "toolu_update_1", name: "Bash", input: { command: "true" } }],
    [{ type: "thinking", thinking: "", signature: "s" }, { type: "thinking", thinking: UPDATE, signature: "s" }, { type: "tool_use", id: "toolu_update_2", name: "Bash", input: { command: "true" } }],
    [{ type: "thinking", thinking: SECOND_UPDATE, signature: "s" }, { type: "tool_use", id: "toolu_update_3", name: "Bash", input: { command: "true" } }],
    [{ type: "text", text: TOOL_ANSWER }],
  ],
};
const CONTINUED = {
  "REPORT-THEN-EMPTY-THINKING-FOLLOW-UP": [[{ type: "text", text: REPORT }], [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "REPORT-THEN-REDACTED-THINKING-FOLLOW-UP": [[{ type: "text", text: REPORT }], [{ type: "redacted_thinking", data: "hidden" }, { type: "text", text: FOLLOW_UP }]],
  "REPORT-THEN-VISIBLE-THINKING-FOLLOW-UP": [[{ type: "text", text: REPORT }], [{ type: "thinking", thinking: PRIVATE_THINKING, signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "REPORT-THEN-ONLY-FOLLOW-UP": [[{ type: "text", text: JOINED_REPORT }], [{ type: "text", text: FOLLOW_UP }]],
  "TWO-BLOCKS-THEN-FOLLOW-UP": [[{ type: "text", text: CITED }, { type: "text", text: " " + JOINED_REPORT }], [{ type: "text", text: FOLLOW_UP }]],
  "SILENT-THEN-EMPTY-THINKING-FOLLOW-UP": [[{ type: "text", text: "[SILENT]" }], [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "NO-UPDATE-THEN-EMPTY-THINKING-FOLLOW-UP": [[{ type: "text", text: "[[no-update]]" }], [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "SILENT-THEN-VISIBLE-THINKING-FOLLOW-UP": [[{ type: "text", text: "[SILENT]" }], [{ type: "thinking", thinking: PRIVATE_THINKING, signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "SILENT-THEN-PLAIN-FOLLOW-UP": [[{ type: "text", text: "[SILENT]" }], [{ type: "text", text: FOLLOW_UP }]],
  "QUIET-MIDDLE-THEN-FOLLOW-UP": [[{ type: "text", text: REPORT }], [{ type: "text", text: "NO_REPLY" }], [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "NO-REPLY-THEN-EMPTY-THINKING-FOLLOW-UP": [[{ type: "text", text: "NO_REPLY" }], [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: FOLLOW_UP }]],
  "REPORT-THEN-ONLY-NO-REPLY": [[{ type: "text", text: QUIET_REPORT }], [{ type: "text", text: "NO_REPLY" }]],
  "REPORT-THEN-ONLY-NO-UPDATE": [[{ type: "text", text: QUIET_REPORT }], [{ type: "text", text: "[[no-update]]" }]],
};
const toolResult = (message, toolUseId) => {
  const uuid = randomUUID();
  const reply = { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content: "ok" }] };
  save({ type: "user", uuid, message: reply });
  write(frame({ type: "user", uuid, message: reply }));
};
const turn = (message) => {
  const text = JSON.stringify(message.message);
  log({ prompt: text });
  save({ type: "user", uuid: message.uuid, message: message.message });
  if (text.includes("BROKEN-STREAM-THINKING-ANSWER")) {
    brokenStream(PRIVATE_THINKING);
    assistant(message, [{ type: "text", text: BROKEN_STREAM_ANSWER }]);
    result(message, BROKEN_STREAM_ANSWER);
    return;
  }
  if (text.includes("BLOCKED-REPORT-THEN-ANSWER")) {
    streamReply(message, [{ type: "text", text: REPORT }]);
    const feedback = { role: "user", content: [{ type: "text", text: "Stop hook feedback:\\nWrite it again." }] };
    write(frame({ type: "user", uuid: randomUUID(), isSynthetic: true, message: feedback }));
    streamReply(message, [{ type: "text", text: ANSWER }]);
    result(message, ANSWER);
    return;
  }
  if (text.includes("SILENT-THEN-NOTE-TOOL-ANSWER")) {
    streamReply(message, [{ type: "text", text: "[SILENT]" }]);
    streamReply(message, [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: SECOND_NOTE }, { type: "tool_use", id: "toolu_silent", name: "Bash", input: { command: "true" } }], "tool_use");
    toolResult(message, "toolu_silent");
    streamReply(message, [{ type: "text", text: TOOL_ANSWER }]);
    result(message, TOOL_ANSWER);
    return;
  }
  if (text.includes("REPORT-THEN-TOOL-FOLLOW-UP")) {
    streamReply(message, [{ type: "text", text: REPORT }]);
    streamReply(message, [{ type: "tool_use", id: "toolu_follow_up", name: "Bash", input: { command: "true" } }], "tool_use");
    toolResult(message, "toolu_follow_up");
    streamReply(message, [{ type: "text", text: FOLLOW_UP }]);
    result(message, FOLLOW_UP);
    return;
  }
  const toolShape = Object.keys(TOOL_SHAPES).find((name) => text.includes(name));
  if (toolShape) {
    const afterTool = TOOL_SHAPES[toolShape].at(-1);
    for (const beforeTool of TOOL_SHAPES[toolShape].slice(0, -1)) {
      streamReply(message, beforeTool, "tool_use");
      toolResult(message, beforeTool.at(-1).id);
    }
    streamReply(message, afterTool);
    result(message, afterTool.at(-1).text);
    return;
  }
  const shape = Object.keys(SHAPES).find((name) => text.includes(name));
  const continued = Object.keys(CONTINUED).find((name) => text.includes(name));
  const replies = shape ? [SHAPES[shape]] : continued ? CONTINUED[continued] : null;
  if (replies) {
    for (const blocks of replies) streamReply(message, blocks);
    const texts = replies.flat().filter((block) => block.type === "text").map((block) => block.text);
    result(message, texts.at(-1));
    return;
  }
  assistant(message, [{ type: "text", text: "Done." }]);
  result(message, "Done.");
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

interface CaseResult {
  status: string | null;
  posted: string | null;
  notes: { id: string; text: string; progress: boolean }[];
  thinking: string[];
  lifted: string[];
  phoneChartRows: { natural: number; classic: number };
  naturalProgress: { phone: string[]; desktop: string[] };
  classicProgress: { phone: string[]; desktop: string[] };
  progressBeforeLaterNote: { phone: string[]; desktop: string[] };
}

const report: {
  cases: Record<string, CaseResult>;
  afterRestart: { importedTurns: number; shown: string[] } | null;
  passed: boolean;
  failures: string[];
  error?: string;
} = { cases: {}, afterRestart: null, passed: false, failures: [] };

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const prompts = (): string[] =>
  existsSync(logPath)
    ? completeLines(readFileSync(logPath, "utf8"))
        .filter(Boolean)
        .flatMap((line) => {
          const entry = JSON.parse(line);
          return isRecord(entry) && isString(entry.prompt) ? [entry.prompt] : [];
        })
    : [];

await writeFile(claudeExecutable, STAND_IN_CLAUDE, { mode: 0o755 });
const openWorkspace = () => {
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "claude",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
    clientFactory: (_provider, cli) => new ClaudeStandIn(cli),
  });
  return { database, store, agents };
};
let { database, store, agents } = openWorkspace();
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Boundary",
      description: "Checks which Claude text becomes the answer.",
      avatarSeed: "boundary",
      avatarHue: null,
      initialMessage: "First message.",
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  await waitFor("the first turn to end", () => prompts().length > 0 && idle(agent.id));
  const threadId = store.list().find((item) => item.id === agent.id)?.threadId;
  if (!threadId) throw new Error("The agent has no chat thread.");

  const runCase = async (text: string): Promise<CaseResult> => {
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text }));
    const delivery = await waitFor(`the message "${text}" to settle`, () => {
      const found = agents.listQueue(agent.id).deliveries.find((item) => item.text === text);
      return found && ["completed", "failed", "interrupted", "cancelled"].includes(found.status) && idle(agent.id)
        ? found
        : null;
    });
    const shown = database.readConversationPage(agent.id, threadId, { type: "latest" }, 200).messages;
    const turnMessages = shown.slice(
      shown.findLastIndex((message) => message.author === "user" && message.text === text) + 1,
    );
    const result: CaseResult = {
      status: delivery.status,
      posted: [...turnMessages].reverse().find(isAnswer)?.text ?? null,
      notes: turnMessages
        .filter(
          (message) =>
            message.author === "assistant" && message.itemType === "commentary" && !message.id.endsWith(":reasoning"),
        )
        .map((message) => ({ id: message.id, text: message.text, progress: isNarrationItemId(message.id, "claude") })),
      thinking: turnMessages
        .filter((message) => message.author === "assistant" && message.id.endsWith(":reasoning"))
        .map((message) => message.text),
      lifted: [],
      phoneChartRows: { natural: 0, classic: 0 },
      naturalProgress: { phone: [], desktop: [] },
      classicProgress: { phone: [], desktop: [] },
      progressBeforeLaterNote: { phone: [], desktop: [] },
    };
    const answers = new Set(turnMessages.filter(isAnswer).map((message) => narrationKey(message.text)));
    result.lifted = result.notes
      .filter((note) => liftsVisualBlock({ id: note.id, text: note.text, streaming: false }, answers))
      .map((note) => note.text);
    const chartRows = (rows: ReturnType<typeof projectChatMessages>) =>
      rows.filter((row) => row.kind === "message" && row.progress === true && row.body.includes("```chart")).length;
    result.phoneChartRows = {
      natural: chartRows(projectChatMessages(turnMessages, null, null, { provider: () => "claude" })),
      classic: chartRows(projectChatMessages(turnMessages)),
    };
    const noteIds = new Set(result.notes.map((note) => note.id));
    const naturalProgress = (messages: typeof turnMessages) => ({
      phone: projectChatMessages(messages, null, null, { provider: () => "claude" }).flatMap((row) =>
        row.kind === "message" && row.progress === true ? [row.body] : [],
      ),
      desktop: naturalThreadRows(toAgentMessages(messages), "claude", () => false).flatMap((row) =>
        row.kind === "text" && noteIds.has(row.id) ? [row.body] : [],
      ),
    });
    result.naturalProgress = naturalProgress(turnMessages);
    result.classicProgress = {
      phone: projectChatMessages(turnMessages).flatMap((row) =>
        row.kind === "message" && row.progress === true ? [row.body] : [],
      ),
      desktop: classicThreadRows(toAgentMessages(turnMessages), "claude").flatMap((row) =>
        row.kind === "text" && noteIds.has(row.id) ? [row.body] : [],
      ),
    };
    result.progressBeforeLaterNote = naturalProgress(
      turnMessages.filter((message) => !/:narration:\d+$/u.test(message.id) && !isAnswer(message)),
    );
    report.cases[text] = result;
    return result;
  };
  const expect = (
    label: string,
    result: CaseResult,
    posted: string,
    notes: { text: string; progress: boolean }[],
    lifted: string[] = [],
    naturalProgress: string[] = lifted,
  ) => {
    if (result.status !== "completed") report.failures.push(`${label}: the message ended as ${result.status}.`);
    if (result.posted !== posted)
      report.failures.push(`${label}: the posted answer is ${JSON.stringify(result.posted)}.`);
    const shownNotes = result.notes.map(({ text, progress }) => ({ text, progress }));
    if (JSON.stringify(shownNotes) !== JSON.stringify(notes))
      report.failures.push(`${label}: the notes are ${JSON.stringify(shownNotes)}, not ${JSON.stringify(notes)}.`);
    if (JSON.stringify(result.lifted) !== JSON.stringify(lifted))
      report.failures.push(`${label}: the chat lifts ${JSON.stringify(result.lifted)}, not ${JSON.stringify(lifted)}.`);
    for (const [client, shown] of Object.entries(result.naturalProgress))
      if (JSON.stringify(shown) !== JSON.stringify(naturalProgress))
        report.failures.push(
          `${label}: the ${client} chat shows ${JSON.stringify(shown)} as progress, not ${JSON.stringify(naturalProgress)}.`,
        );
    for (const [client, shown] of Object.entries(result.classicProgress))
      if (JSON.stringify(shown) !== JSON.stringify(lifted))
        report.failures.push(
          `${label}: the Classic ${client} chat shows ${JSON.stringify(shown)}, not ${JSON.stringify(lifted)}.`,
        );
    const phoneRows = lifted.filter((text) => text.includes("```chart")).length;
    if (result.phoneChartRows.natural !== phoneRows || result.phoneChartRows.classic !== phoneRows)
      report.failures.push(
        `${label}: the phone shows ${JSON.stringify(result.phoneChartRows)} chart rows, not ${phoneRows} in each style.`,
      );
  };

  const hidden = [{ text: NOTES, progress: false }];
  expect(
    "notes, an empty thinking block, then the answer",
    await runCase("NOTES-EMPTY-THINKING-ANSWER"),
    ANSWER,
    hidden,
  );
  expect(
    "notes, a redacted thinking block, then the answer",
    await runCase("NOTES-REDACTED-THINKING-ANSWER"),
    ANSWER,
    hidden,
  );
  expect(
    "notes, thinking with text, then the answer",
    await runCase("NOTES-THINKING-ANSWER"),
    ANSWER,
    [{ text: NOTES, progress: true }],
    [],
    [NOTES],
  );
  expect("an empty thinking block, then the answer", await runCase("EMPTY-THINKING-ANSWER"), ANSWER, []);
  expect("an answer in two text blocks", await runCase("CITED-TEXT-BLOCKS"), `${CITED} ${ANSWER}`, []);
  expect(
    "a chart, an empty thinking block, then the answer",
    await runCase("CHART-BEFORE-HIDDEN-THINKING"),
    ANSWER,
    [{ text: CHART, progress: false }],
    [CHART],
  );
  const bothNotes = [
    { text: FIRST_NOTE, progress: false },
    { text: SECOND_NOTE, progress: true },
  ];
  const toolCase = await runCase("NOTE-HIDDEN-THINKING-NOTE-TOOL-ANSWER");
  expect(
    "a note, a hidden thinking block, a note, a tool step, then the answer",
    toolCase,
    TOOL_ANSWER,
    bothNotes,
    [],
    [FIRST_NOTE, SECOND_NOTE],
  );
  for (const [client, shown] of Object.entries(toolCase.progressBeforeLaterNote))
    if (shown.length > 0)
      report.failures.push(
        `the ${client} chat shows ${JSON.stringify(shown)} as progress before the next note is saved.`,
      );
  expect(
    "a note, a hidden thinking block, a note, visible thinking, then the answer",
    await runCase("NOTE-HIDDEN-THINKING-NOTE-VISIBLE-THINKING-ANSWER"),
    TOOL_ANSWER,
    bothNotes,
    [],
    [FIRST_NOTE, SECOND_NOTE],
  );
  const groupedThinking = report.cases["NOTE-HIDDEN-THINKING-NOTE-VISIBLE-THINKING-ANSWER"]?.thinking;
  if (JSON.stringify(groupedThinking) !== JSON.stringify([PRIVATE_THINKING]))
    report.failures.push(
      `thinking before an answer shows as ${JSON.stringify(groupedThinking)} in the thinking group.`,
    );
  const broken = await runCase("BROKEN-STREAM-THINKING-ANSWER");
  expect(
    "a stream that breaks in a thinking block, then the answer without a stream",
    broken,
    BROKEN_STREAM_ANSWER,
    [],
  );
  if (JSON.stringify(broken.thinking) !== JSON.stringify([PRIVATE_THINKING]))
    report.failures.push(`after a broken stream the thinking group shows ${JSON.stringify(broken.thinking)}.`);
  const updates = await runCase("UPDATE-TOOL-UPDATE-TOOL-ANSWER");
  expect(
    "two updates in thinking blocks, each before a tool step",
    updates,
    TOOL_ANSWER,
    [FIRST_NOTE, UPDATE, SECOND_UPDATE].map((text) => ({ text, progress: true })),
    [],
    [FIRST_NOTE, UPDATE, SECOND_UPDATE],
  );
  if (updates.thinking.length > 0)
    report.failures.push(`the thinking group also shows ${JSON.stringify(updates.thinking)}.`);
  const shownReport = [{ text: REPORT, progress: true }];
  for (const [label, name] of [
    ["an empty thinking block", "REPORT-THEN-EMPTY-THINKING-FOLLOW-UP"],
    ["a redacted thinking block", "REPORT-THEN-REDACTED-THINKING-FOLLOW-UP"],
    ["visible thinking", "REPORT-THEN-VISIBLE-THINKING-FOLLOW-UP"],
    ["a tool step", "REPORT-THEN-TOOL-FOLLOW-UP"],
  ] as const)
    expect(
      `an ended answer, then a message with ${label} and a follow-up`,
      await runCase(name),
      FOLLOW_UP,
      shownReport,
      [REPORT],
    );
  const joinedReply = `${JOINED_REPORT}\n\n${FOLLOW_UP}`;
  expect(
    "an ended answer, then a message with only a follow-up",
    await runCase("REPORT-THEN-ONLY-FOLLOW-UP"),
    joinedReply,
    [],
  );
  expect(
    "an ended answer in two text blocks, then a message with only a follow-up",
    await runCase("TWO-BLOCKS-THEN-FOLLOW-UP"),
    `${CITED} ${joinedReply}`,
    [],
  );
  for (const [silent, name] of [
    ["NO_REPLY", "NO-REPLY-THEN-EMPTY-THINKING-FOLLOW-UP"],
    ["[SILENT]", "SILENT-THEN-EMPTY-THINKING-FOLLOW-UP"],
    ["[[no-update]]", "NO-UPDATE-THEN-EMPTY-THINKING-FOLLOW-UP"],
    ["[SILENT]", "SILENT-THEN-VISIBLE-THINKING-FOLLOW-UP"],
    ["[SILENT]", "SILENT-THEN-PLAIN-FOLLOW-UP"],
  ] as const)
    expect(`an ended ${silent}, then a follow-up (${name})`, await runCase(name), FOLLOW_UP, [
      { text: silent, progress: false },
    ]);
  expect(
    "an ended [SILENT], then an empty thinking block, a note, a tool step and the answer",
    await runCase("SILENT-THEN-NOTE-TOOL-ANSWER"),
    TOOL_ANSWER,
    [
      { text: "[SILENT]", progress: false },
      { text: SECOND_NOTE, progress: true },
    ],
    [],
    [SECOND_NOTE],
  );
  expect(
    "an ended answer, a message with only NO_REPLY, then an empty thinking block and a follow-up",
    await runCase("QUIET-MIDDLE-THEN-FOLLOW-UP"),
    FOLLOW_UP,
    shownReport,
    [REPORT],
  );
  for (const [silent, name] of [
    ["NO_REPLY", "REPORT-THEN-ONLY-NO-REPLY"],
    ["[[no-update]]", "REPORT-THEN-ONLY-NO-UPDATE"],
  ] as const)
    expect(`an ended answer, then a message with only ${silent}`, await runCase(name), QUIET_REPORT, []);
  expect(
    "an answer that a Stop hook blocks, then the answer again",
    await runCase("BLOCKED-REPORT-THEN-ANSWER"),
    ANSWER,
    shownReport,
    [],
    [REPORT],
  );

  const textsShownOnce = new Set([BROKEN_STREAM_ANSWER, UPDATE, SECOND_UPDATE]);
  const shownOnce = () =>
    database
      .readConversationPage(agent.id, threadId, { type: "latest" }, 200)
      .messages.filter((message) => [...textsShownOnce].some((text) => message.text.includes(text)))
      .map((message) => message.text);
  const historyImport = () => {
    const session = database.listProviderSessions(threadId)[0];
    return session ? database.providerHistoryImport(session.id) : null;
  };
  const followUps = () =>
    database
      .readConversationPage(agent.id, threadId, { type: "latest" }, 200)
      .messages.filter((message) =>
        [REPORT, JOINED_REPORT, QUIET_REPORT, FOLLOW_UP, "NO_REPLY", "[SILENT]", "[[no-update]]"].some((text) =>
          message.text.includes(text),
        ),
      )
      .map((message) => `${message.itemType}: ${message.text}`);
  const followUpsBefore = followUps();
  const importedBefore = historyImport()?.updatedAt;
  await runCauseEffect(agents.stop());
  database.close();
  ({ database, store, agents } = openWorkspace());
  await runCauseEffect(agents.initialize());
  await waitFor("the history import after the restart", () => {
    const state = historyImport();
    return state?.state === "complete" && state.updatedAt !== importedBefore;
  });
  const importedTurns = database.connection
    .prepare("SELECT COUNT(DISTINCT turn_id) AS turns FROM projection_thread_messages WHERE thread_id = ?")
    .get(threadId);
  const shown = shownOnce();
  if (JSON.stringify(followUps()) !== JSON.stringify(followUpsBefore))
    report.failures.push(
      `after the restart the chat shows ${JSON.stringify(followUps())}, not ${JSON.stringify(followUpsBefore)}.`,
    );
  report.afterRestart = { importedTurns: Number(importedTurns?.turns ?? 0), shown };
  if (JSON.stringify(shown) !== JSON.stringify([...textsShownOnce]))
    report.failures.push(
      `after the restart the chat shows the broken-stream answer and the updates as ${JSON.stringify(shown)}.`,
    );
  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
