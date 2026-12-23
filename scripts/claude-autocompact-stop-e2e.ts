import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { AGENT_PROVIDERS, defaultProviderModel } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import { TRANSLATED_LOCALES } from "@openbot/i18n/locale";
import { sourceText } from "@openbot/i18n/source";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import {
  type AppServerNotification,
  type AppServerRequest,
  getArray,
  getString,
  isRecord,
  type RequestId,
  type ResponseDecoder,
} from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-autocompact-stop-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-autocompact-stop-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const providerState = join(root, "provider-state");
const CLAUDE_MODEL = defaultProviderModel("claude");
const WORK = "E2E-WORK";
const NEXT = "E2E-NEXT";
const OVER_LIMIT = 190_000;
const TOOL_STEP_LIMIT = 20;
const STOPPED = sourceText("error.provider.claudeCompactionStopped");
const CHAT_BANNER_LIMIT = 300;

interface ModelRequest {
  session: string;
  mode: string;
  summary: boolean;
  text: string;
}

const modelRequests: ModelRequest[] = [];
const sessionModes = new Map<string, string>();
let toolSteps = 0;

const event = <Data extends object>(type: string, data: Data) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const messageStart = (inputTokens: number) =>
  event("message_start", {
    message: {
      id: `msg_${modelRequests.length}_${Date.now()}`,
      type: "message",
      role: "assistant",
      model: CLAUDE_MODEL,
      content: [],
      stop_reason: null,
      usage: { input_tokens: inputTokens, output_tokens: 1 },
    },
  });
const textStream = (text: string, inputTokens = 100) =>
  [
    messageStart(inputTokens),
    event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    event("content_block_delta", { index: 0, delta: { type: "text_delta", text } }),
    event("content_block_stop", { index: 0 }),
    event("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }),
    event("message_stop", {}),
  ].join("");
const toolStream = (step: number, inputTokens: number) =>
  [
    messageStart(inputTokens),
    event("content_block_start", {
      index: 0,
      content_block: { type: "tool_use", id: `toolu_e2e_${step}_${Date.now()}`, name: "Read", input: {} },
    }),
    event("content_block_delta", {
      index: 0,
      delta: {
        type: "input_json_delta",
        partial_json: JSON.stringify({ file_path: join(root, `missing-${step}.txt`) }),
      },
    }),
    event("content_block_stop", { index: 0 }),
    event("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } }),
    event("message_stop", {}),
  ].join("");

const userTexts = (body: unknown): string[] =>
  getArray(body, "messages")
    .filter((message) => getString(message, "role") === "user")
    .map((message) => {
      const content = isRecord(message) ? message.content : undefined;
      if (typeof content === "string") return content;
      return getArray(message, "content")
        .map((part) => (getString(part, "type") === "text" ? (getString(part, "text") ?? "") : ""))
        .join("\n");
    });
const api = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    if (body.stream !== true) {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          id: "msg_check",
          type: "message",
          role: "assistant",
          model: CLAUDE_MODEL,
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
      return;
    }
    response.setHeader("content-type", "text/event-stream");
    const session = /session_id\\*":\\*"([0-9a-f-]{36})/u.exec(raw)?.[1] ?? "none";
    const text = userTexts(body).join("\n");
    const summary = raw.includes("Respond with TEXT ONLY");
    const latest = [WORK, NEXT]
      .map((mode) => ({ mode, at: text.lastIndexOf(mode) }))
      .sort((left, right) => right.at - left.at)[0];
    if (!summary && latest && latest.at >= 0) sessionModes.set(session, latest.mode);
    const mode = sessionModes.get(session) ?? "plain";
    modelRequests.push({ session, mode, summary, text });
    if (summary) {
      response.end(textStream("<summary>The user asked to run a few steps.</summary>", 500));
      return;
    }
    if (mode === WORK && toolSteps < TOOL_STEP_LIMIT) {
      toolSteps += 1;
      response.end(toolStream(toolSteps, OVER_LIMIT));
      return;
    }
    response.end(textStream(`Done ${modelRequests.length}.`, 2_000));
  });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));

process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
const sdkClaude = () =>
  join(
    dirname(
      createRequire(import.meta.url).resolve(
        `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`,
      ),
    ),
    process.platform === "win32" ? "claude.exe" : "claude",
  );
process.env.OPENBOT_CLAUDE_PATH = process.env.OPENBOT_E2E_CLAUDE_CLI ?? sdkClaude();
const address = api.address();
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-e2e";
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "40000";
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
writeFileSync(join(process.env.CLAUDE_CONFIG_DIR, "settings.json"), "{}");

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string, origin?: DiagnosticOrigin];
}

class ClaudeWithFakeAccount extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = "claude";
  readonly contextCompaction = "native";
  readonly turnContext = true;
  readonly #real: InstanceType<typeof ClaudeAgentClient>;
  readonly readHistory: ReadProviderHistory;

  constructor(cli: ClaudeCliInfo) {
    super();
    this.#real = new ClaudeAgentClient(
      cli,
      undefined,
      undefined,
      30_000,
      undefined,
      undefined,
      undefined,
      undefined,
      providerState,
    );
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
        return providerSync(() => decoder({ account: { type: "apiKey" } }));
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
    await new Promise((done) => setTimeout(done, 25));
  }
}

interface Turn {
  status: string;
  error: string | null;
  requests: number;
  sessions: string[];
  history: boolean;
  errors: string[];
  causes: string[];
}

const report: {
  cli: string | undefined;
  steps: Record<string, { work: Turn; next: Turn }>;
  passed: boolean;
  failures: string[];
  error?: string;
} = { cli: undefined, steps: {}, passed: false, failures: [] };

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  clientFactory: (_provider, cli) => {
    report.cli = `${cli.executable} (${cli.source}, ${cli.version})`;
    return new ClaudeWithFakeAccount(cli);
  },
});
await runCauseEffect(agents.initialize());

const errors: { agentId: string | null; message: string }[] = [];
agents.on("event", (event) => {
  if (event.type === "error") errors.push({ agentId: event.agentId ?? null, message: event.message });
});
const causes: string[] = [];
agents.on("failure", (failure) => causes.push(failure.causeCode ?? "none"));
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const measure = async (run: () => Promise<Pick<Turn, "status" | "error">>): Promise<Turn> => {
  const [requestsBefore, errorsBefore, causesBefore] = [modelRequests.length, errors.length, causes.length];
  toolSteps = 0;
  const outcome = await run();
  const requests = modelRequests.slice(requestsBefore).filter((item) => !item.summary);
  return {
    ...outcome,
    requests: requests.length,
    sessions: [...new Set(requests.map((item) => item.session.slice(0, 8)))],
    history: requests[0]?.text.includes("E2E-hello") ?? false,
    errors: errors.slice(errorsBefore).map((error) => error.message),
    causes: causes.slice(causesBefore),
  };
};
const send = (agentId: string, text: string, taskId?: string) =>
  measure(async () => {
    const receipt = await runCauseEffect(agents.sendMessage({ agentId, text, ...(taskId ? { taskId } : {}) }));
    const deliveryId = receipt.deliveries[0]?.id ?? "";
    const delivery = await waitFor(`"${text}" to settle`, () => {
      const found = mailbox.getDelivery(deliveryId)?.delivery;
      return found && ["completed", "failed", "interrupted", "cancelled"].includes(found.status) && idle(agentId)
        ? found
        : null;
    });
    return { status: delivery.status, error: delivery.error ?? null };
  });
const expectFreshSession = (label: string, work: Turn, next: Turn) => {
  report.steps[label] = { work, next };
  const fail = (text: string) => report.failures.push(`${label}: ${text}`);
  if (work.requests < 3) fail(`Claude Code made only ${work.requests} requests before the stop.`);
  if (work.sessions.length !== 1)
    fail(`the stopped work ran in ${work.sessions.length} sessions; it must not run again.`);
  if (work.status !== "failed" || work.error !== STOPPED)
    fail(`the stopped message ended as ${work.status} with ${JSON.stringify(work.error)}.`);
  if (JSON.stringify(work.errors) !== JSON.stringify(label === "task" ? [] : [STOPPED]))
    fail(`the app showed ${JSON.stringify(work.errors)}, not the plain message one time.`);
  if (JSON.stringify(work.causes) !== JSON.stringify(["context_too_long"]))
    fail(`the failure causes are ${JSON.stringify(work.causes)}.`);
  if (next.status !== "completed" || next.errors.length > 0)
    fail(`the next message ended as ${next.status} with ${JSON.stringify(next.errors)}.`);
  if (next.sessions.length !== 1 || next.sessions[0] === work.sessions[0])
    fail("the next message did not start a fresh Claude session.");
  if (label !== "channel" && !next.history) fail("the fresh session did not get the chat history.");
};
const createAgent = async (name: string) => {
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: "Checks a Claude turn that Claude Code stops after repeated compactions.",
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage: "E2E-hello",
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  await waitFor("the first turn", () => idle(agent.id));
  return agent;
};

try {
  const worker = await createAgent("Worker");
  const work = await send(worker.id, `${WORK} read the files`);
  const next = await send(worker.id, `${NEXT} go on`);
  expectFreshSession("chat", work, next);

  const side = await runCauseEffect(agents.startTask({ agentId: worker.id, text: "E2E-hello in a task" }));
  await waitFor("the task to answer", () =>
    agents
      .readTask(worker.id, side.id)
      .messages.some((message) => message.author === "assistant" && message.text.startsWith("Done")),
  );
  const taskWork = await send(worker.id, `${WORK} in the task`, side.id);
  const taskNext = await send(worker.id, `${NEXT} in the task`, side.id);
  expectFreshSession("task", taskWork, taskNext);

  const person = { id: "local", name: "Alex" };
  const channelId = randomUUID();
  await runCauseEffect(
    agents.channels.command(
      {
        type: "save",
        operationId: randomUUID(),
        channelId,
        draft: { name: "Loop", title: "", instructions: "", members: [{ agentId: worker.id }], leadAgentId: worker.id },
      },
      person,
    ),
  );
  const sendToChannel = (text: string) =>
    measure(async () => {
      const requestsBefore = modelRequests.length;
      await runCauseEffect(
        agents.channels.command(
          {
            type: "send",
            operationId: randomUUID(),
            channelId,
            text,
            recipientAgentId: worker.id,
            replyToMessageId: null,
            attachmentDraftIds: [],
          },
          person,
        ),
      );
      const task = await waitFor(`the channel turn "${text}" to end`, () => {
        const tasks = agents.channels.store.tasks(channelId);
        const settled = tasks.every((item) => ["completed", "failed", "paused"].includes(item.state));
        return modelRequests.length > requestsBefore && settled ? tasks.at(-1) : null;
      });
      return { status: task.state, error: task.error };
    });
  const channelWork = await sendToChannel(`${WORK} read the files`);
  const channelNext = await sendToChannel(`${NEXT} go on`);
  expectFreshSession("channel", channelWork, channelNext);
  for (const locale of TRANSLATED_LOCALES) {
    const length = translateFor(locale)("error.provider.claudeCompactionStopped").length;
    if (length > CHAT_BANNER_LIMIT)
      report.failures.push(`${locale}: the message has ${length} characters; the chat banner cuts it at 300.`);
  }
  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  api.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
