import { EventEmitter } from "node:events";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import type { AppServerNotification, AppServerRequest, RequestId, ResponseDecoder } from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { idleAgentBrowser as browser, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-model-restriction-e2e");
const RESTRICTED = "claude-fable-5-2";
const ALLOWED = "claude-opus-5-5";
const root = await mkdtemp(join(tmpdir(), "openbot-claude-model-restriction-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const providerState = join(root, "provider-state");
const NOTICE = sourceText("error.agent.claudeModelRestricted", { requested: RESTRICTED, effective: ALLOWED });

const requestedModels: string[] = [];
let listedModels = [
  [RESTRICTED, "Fable 5.2"],
  [ALLOWED, "Opus 5.5"],
];
const event = <Data extends object>(type: string, data: Data) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const stream = (model: string) =>
  [
    event("message_start", {
      message: {
        id: `msg_${requestedModels.length}`,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }),
    event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    event("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Done." } }),
    event("content_block_stop", { index: 0 }),
    event("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }),
    event("message_stop", {}),
  ].join("");
const api = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    const model = typeof body.model === "string" ? body.model : "";
    if (body.stream !== true) {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          id: "msg_check",
          type: "message",
          role: "assistant",
          model,
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
      return;
    }
    requestedModels.push(model);
    response.setHeader("content-type", "text/event-stream");
    response.end(stream(model));
  });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));

const realClaude = process.env.OPENBOT_E2E_CLAUDE_CLI ?? join(homedir(), ".local", "bin", "claude");
const restrictedClaude = join(root, "bin", "claude");
mkdirSync(join(root, "bin"), { recursive: true });
writeFileSync(
  restrictedClaude,
  `#!/bin/sh\nexec "${realClaude}" "$@" --managed-settings '${JSON.stringify({ availableModels: [ALLOWED] })}'\n`,
);
chmodSync(restrictedClaude, 0o755);
process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
process.env.OPENBOT_CLAUDE_PATH = restrictedClaude;
const address = api.address();
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-e2e";
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });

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
        return providerSync(() =>
          decoder({ data: listedModels.map(([model, displayName]) => ({ model, displayName })) }),
        );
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

interface Step {
  status: string | null;
  agentModel: string | null;
  requestedModels: string[];
  shown: string[];
}

const report: {
  cli: string;
  steps: Record<string, Step>;
  passed: boolean;
  failures: string[];
  error?: string;
} = { cli: realClaude, steps: {}, passed: false, failures: [] };

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const shown: { agentId: string | null; message: string }[] = [];
const startService = async () => {
  const service = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "claude",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
    clientFactory: (_provider, cli) => new ClaudeWithFakeAccount(cli),
  });
  service.on("event", (event) => {
    if (event.type === "error") shown.push({ agentId: event.agentId ?? null, message: event.message });
  });
  await runCauseEffect(service.initialize());
  return service;
};

let agents = await startService();
const agentModel = (agentId: string) => agents.listAgents().find((agent) => agent.id === agentId)?.model ?? null;
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const record = async (
  label: string,
  agentId: string,
  text: string,
  before: { shown: number; requests: number },
  settledModel = ALLOWED,
) => {
  const delivery = await waitFor(`"${text}" to settle`, () => {
    const found = agents.listQueue(agentId).deliveries.find((item) => item.text === text);
    return found && ["completed", "failed", "interrupted", "cancelled"].includes(found.status) && idle(agentId)
      ? found
      : null;
  });
  await waitFor(`${label}: the agent model to settle`, () => agentModel(agentId) === settledModel, 10_000).catch(
    () => {},
  );
  const step: Step = {
    status: delivery.status,
    agentModel: agentModel(agentId),
    requestedModels: requestedModels.slice(before.requests),
    shown: shown
      .slice(before.shown)
      .filter((item) => item.agentId === agentId)
      .map((item) => item.message),
  };
  report.steps[label] = step;
  return step;
};
const mark = () => ({ shown: shown.length, requests: requestedModels.length });
const expect = (label: string, step: Step, notice: boolean) => {
  if (step.status !== "completed") report.failures.push(`${label}: the message ended as ${step.status}.`);
  if (step.agentModel !== ALLOWED) report.failures.push(`${label}: the agent shows ${step.agentModel}.`);
  if (step.requestedModels.length === 0 || step.requestedModels.some((model) => model !== ALLOWED))
    report.failures.push(`${label}: Claude asked for ${JSON.stringify(step.requestedModels)}.`);
  const expected = notice ? [NOTICE] : [];
  if (JSON.stringify(step.shown) !== JSON.stringify(expected))
    report.failures.push(`${label}: the chat showed ${JSON.stringify(step.shown)}, not ${JSON.stringify(expected)}.`);
};

try {
  const startMark = mark();
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Restricted",
      description: "Checks a model that the organization restricts.",
      avatarSeed: "restricted",
      avatarHue: null,
      initialMessage: "E2E-start on the restricted model",
      provider: "claude",
      model: RESTRICTED,
    }),
  );
  expect(
    "start on a restricted model",
    await record("start", agent.id, "E2E-start on the restricted model", startMark),
    true,
  );

  await runCauseEffect(agents.stop());
  agents = await startService();
  const restartMark = mark();
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "E2E-after a restart" }));
  expect("after a restart", await record("restart", agent.id, "E2E-after a restart", restartMark), false);

  await runCauseEffect(agents.updateAgent({ agentId: agent.id, model: RESTRICTED }));
  if (agentModel(agent.id) !== RESTRICTED) report.failures.push("switch: the agent did not take the restricted pick.");
  const switchMark = mark();
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "E2E-after a switch" }));
  expect("switch to a restricted model", await record("switch", agent.id, "E2E-after a switch", switchMark), true);

  await runCauseEffect(agents.updateAgent({ agentId: agent.id, model: RESTRICTED }));
  const repickMark = mark();
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "E2E-after a second pick" }));
  expect(
    "pick the restricted model again",
    await record("repick", agent.id, "E2E-after a second pick", repickMark),
    false,
  );

  listedModels = listedModels.filter(([model]) => model !== ALLOWED);
  await runCauseEffect(agents.stop());
  agents = await startService();
  const unlistedMark = mark();
  const unlisted = await runCauseEffect(
    agents.createAgent({
      name: "Unlisted",
      description: "Checks a fallback model that OpenBot does not list.",
      avatarSeed: "unlisted",
      avatarHue: null,
      initialMessage: "E2E-fallback is not listed",
      provider: "claude",
      model: RESTRICTED,
    }),
  );
  for (const [label, text, before, notices] of [
    ["unlisted fallback", "E2E-fallback is not listed", unlistedMark, [NOTICE]],
    ["unlisted fallback again", "E2E-again on the unlisted fallback", null, []],
  ] as const) {
    const start = before ?? mark();
    if (!before) await runCauseEffect(agents.sendMessage({ agentId: unlisted.id, text }));
    const step = await record(label, unlisted.id, text, start, RESTRICTED);
    if (step.status !== "completed") report.failures.push(`${label}: the message ended as ${step.status}.`);
    if (step.requestedModels.length === 0 || step.requestedModels.some((model) => model !== ALLOWED))
      report.failures.push(`${label}: Claude asked for ${JSON.stringify(step.requestedModels)}.`);
    if (JSON.stringify(step.shown) !== JSON.stringify(notices))
      report.failures.push(`${label}: the chat showed ${JSON.stringify(step.shown)}, not ${JSON.stringify(notices)}.`);
  }

  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  api.close();
  const output = await writeProviderReport(OUT, report);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(output);
  if (!report.passed) process.exitCode = 1;
}
