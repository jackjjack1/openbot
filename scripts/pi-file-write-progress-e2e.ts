import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentEvent } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import {
  type AppServerNotification,
  type AppServerRequest,
  getRecord,
  type RequestId,
  type ResponseDecoder,
} from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import { installFakeAgent, waitForProvider, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pi-file-write-progress-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-pi-file-write-progress-"));
const home = join(root, "home");
const piDirectory = join(root, "pi-agent");
const piExecutable = join(root, "bin", "pi");
const MODEL = "fake/steps";
const PROVIDER = "openrouter";

process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = piDirectory;
process.env.OPENBOT_PI_PATH = piExecutable;
mkdirSync(piDirectory, { recursive: true });
const releasePath = join(root, "release");
await installFakeAgent(piExecutable, "pi-file-write-progress", { FAKE_DIR: root, FAKE_RELEASE: releasePath });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { requireProviderDriver } = await import("../src/backend/provider-drivers");

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string, origin?: DiagnosticOrigin];
}

const startedSteps: unknown[] = [];

class OpenRouterStandIn extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = PROVIDER;
  readonly contextCompaction?: NonNullable<AgentClient["contextCompaction"]>;
  readonly #real: AgentClient;

  constructor(real: AgentClient) {
    super();
    this.#real = real;
    if (real.contextCompaction) this.contextCompaction = real.contextCompaction;
    real.on("notification", (notification) => {
      if (notification.method === "item/started") startedSteps.push(getRecord(notification.params, "item")?.id);
      this.emit("notification", notification);
    });
    real.on("request", (request) => this.emit("request", request));
    real.on("diagnostic", (message) => this.emit("diagnostic", message));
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

  request<T>(method: string, params: unknown, decoder: ResponseDecoder<T>, timeoutMs?: number) {
    switch (method) {
      case "account/read":
        return providerSync(() => decoder({ account: { type: PROVIDER, email: null } }));
      case "account/rateLimits/read":
        return providerSync(() => decoder({ rateLimits: null, rateLimitsByLimitId: null }));
      case "model/list":
        return providerSync(() => decoder({ data: [{ model: MODEL, displayName: "Fake steps" }] }));
      default:
        return this.#real.request(method, params, decoder, timeoutMs);
    }
  }

  notify(method: string, params?: unknown): void {
    this.#real.notify(method, params);
  }

  respond(id: RequestId, result: unknown): void {
    this.#real.respond(id, result);
  }

  respondError(id: RequestId, error: Parameters<AgentClient["respondError"]>[1]): void {
    this.#real.respondError(id, error);
  }
}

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

type Progress = Extract<AgentEvent, { type: "turn-progress" }>;

const report: {
  whileWriting: Progress | null;
  afterDrop: Progress | null;
  statuses: string[];
  passed: boolean;
  failures: string[];
  error?: string;
} = { whileWriting: null, afterDrop: null, statuses: [], passed: false, failures: [] };

const database = new OpenBotDatabase(join(root, "user-data"));
const store = new AgentStore(join(root, "user-data"), home, database);
const mailbox = new MailboxStore(join(root, "user-data"), store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: PROVIDER,
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== PROVIDER),
  clientFactory: (_provider, cli) =>
    new OpenRouterStandIn(
      requireProviderDriver(PROVIDER).createClient(cli, 10_000, {
        apiKey: () => "fake-key",
        customProviders: () => [],
        mcpServers: () => [],
      }),
    ),
  cacheExpiryCompaction: () => false,
});
const progress: Progress[] = [];
agents.on("event", (event) => {
  if (event.type === "turn-progress") progress.push(event);
});
const settled = (agentId: string, text: string) => {
  const delivery = agents.listQueue(agentId).deliveries.find((item) => item.text === text);
  return delivery && !["queued", "starting", "running"].includes(delivery.status) ? delivery : null;
};

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Writer",
      description: "Writes a long file.",
      avatarSeed: "writer",
      avatarHue: null,
      initialMessage: "First message.",
      provider: PROVIDER,
      model: MODEL,
    }),
  );
  await waitForProvider("the first turn to end", () => settled(agent.id, "First message."));
  const writing = sourceText("status.agent.changesMaking");
  const send = async (text: string) => {
    const before = progress.length;
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text }));
    return () => progress.slice(before);
  };
  const shownWrite = (events: () => Progress[]) =>
    waitForProvider("the file write to show", () => events().find((event) => event.detail === writing), 5_000).catch(
      () => null,
    );

  const written = await send("LONG-WRITE");
  report.whileWriting = await shownWrite(written);
  if (startedSteps.includes("call_long"))
    report.failures.push("The step started before the agent finished writing it.");
  writeFileSync(releasePath, "");
  report.statuses.push((await waitForProvider("the write to settle", () => settled(agent.id, "LONG-WRITE"))).status);
  const started = written().findLast((event) => event.detail === writing);
  if (!report.whileWriting) report.failures.push("The file write is not shown while the agent writes it.");
  if (report.whileWriting?.running !== true) report.failures.push("The shown file write does not count as running.");
  if (report.whileWriting?.activity !== started?.activity)
    report.failures.push("The activity changes when the file write starts.");
  if (!startedSteps.includes("call_long")) report.failures.push("The step never started.");
  if (written().some((event) => event.detail === sourceText("status.agent.commandRunningUnnamed")))
    report.failures.push("A command shows an extra line without its name.");

  const dropped = await send("DROPPED-WRITE");
  if (!(await shownWrite(dropped))) report.failures.push("The write that fails is not shown.");
  writeFileSync(`${releasePath}-drop`, "");
  report.afterDrop = await waitForProvider(
    "the dropped write to go away",
    () => dropped().find((event) => event.detail !== writing),
    5_000,
  ).catch(() => null);
  writeFileSync(`${releasePath}-dropped`, "");
  report.statuses.push(
    (await waitForProvider("the dropped write to settle", () => settled(agent.id, "DROPPED-WRITE"))).status,
  );
  if (!report.afterDrop) report.failures.push("A dropped file write still shows.");
  if (report.afterDrop?.running === true) report.failures.push("A dropped file write still counts as running.");
  if (report.statuses.some((status) => status !== "completed"))
    report.failures.push(`The messages ended as ${report.statuses.join(", ")}.`);
  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  await rm(root, { recursive: true, force: true });
  process.stdout.write(await writeProviderReport(OUT, report));
  if (!report.passed) process.exitCode = 1;
}
