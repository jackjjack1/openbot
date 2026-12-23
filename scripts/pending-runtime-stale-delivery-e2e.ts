import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { idleAgentBrowser as browser, installFakeAgent, readJsonl, waitForProvider } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pending-runtime-stale-delivery-e2e");
const FIRST_MODEL = "opencode/model-one";
const NEXT_PROVIDER = "antigravity";
const NEXT_MODEL = "gemini-4-neon";
const FIRST_MESSAGE = "hold the first turn";
const QUEUED_MESSAGE = "run after the model change";
const root = await mkdtemp(join(tmpdir(), "openbot-pending-runtime-stale-"));
const home = join(root, "home");

process.env.HOME = home;
process.env.XDG_CONFIG_HOME = join(home, ".config");
process.env.XDG_DATA_HOME = join(home, ".local/share");
process.env.XDG_CACHE_HOME = join(home, ".cache");
process.env.XDG_STATE_HOME = join(home, ".local/state");
process.env.GEMINI_HOME = join(home, ".gemini");
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

interface LogEntry {
  event: string;
  provider?: string;
  model?: string;
  text?: string;
}

const report: {
  passed: boolean;
  pendingWhileBusy?: unknown;
  firstDeliveryAfterTurnEnd?: string | null;
  firstDeliveryAtEnd?: string | null;
  queuedDeliveryAtEnd?: string | null;
  agentAtEnd?: unknown;
  prompts?: LogEntry[];
  error?: string;
} = { passed: false };

const log = join(root, "agent.jsonl");
const control = join(root, "control");
const opencode = join(root, "opencode", "bin", "opencode");
const antigravity = join(root, "agy", "1.5.11", "bin", "antigravity");
mkdirSync(control, { recursive: true });
await installFakeAgent(opencode, "provider-switch", { FAKE_FLAVOR: "opencode", FAKE_LOG: log, FAKE_CONTROL: control });
await installFakeAgent(antigravity, "provider-switch", {
  FAKE_FLAVOR: "antigravity",
  FAKE_LOG: log,
  FAKE_CONTROL: control,
});
process.env.OPENBOT_OPENCODE_PATH = opencode;
process.env.OPENBOT_ANTIGRAVITY_PATH = antigravity;

const userData = join(root, "user-data");
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  requestTimeoutMs: 5_000,
  preferredProvider: "opencode",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "opencode" && provider !== NEXT_PROVIDER),
  busyMessageMode: () => "queue",
});
const prompts = async () => (await readJsonl<LogEntry>(log)).filter((entry) => entry.event === "prompt");
const statusOf = (deliveryId: string) => mailbox.getDelivery(deliveryId)?.delivery.status ?? null;

let unsavedDeliveryId: string | null = null;
const markTerminal = mailbox.markTerminal;
mailbox.markTerminal = (deliveryId, ...rest) => {
  if (deliveryId !== unsavedDeliveryId) return markTerminal(deliveryId, ...rest);
  unsavedDeliveryId = null;
  return Effect.void;
};

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Model switch",
      description: "Checks a model change that waits while a stopped turn left its message open.",
      avatarSeed: "pending-runtime-stale",
      avatarHue: null,
      initialMessage: FIRST_MESSAGE,
    }),
  );
  await waitForProvider("the first turn to start", async () =>
    (await prompts()).some((entry) => entry.text?.includes(FIRST_MESSAGE)),
  );
  const firstDeliveryId = agents.listQueue(agent.id).deliveries.find((delivery) => delivery.status === "running")?.id;
  assert.ok(firstDeliveryId, "The first message runs.");

  const pending = await runCauseEffect(
    agents.updateAgent({ agentId: agent.id, provider: NEXT_PROVIDER, model: NEXT_MODEL }),
  );
  report.pendingWhileBusy = {
    provider: pending.provider,
    model: pending.model,
    pendingRuntime: pending.pendingRuntime ?? null,
  };
  assert.equal(pending.model, FIRST_MODEL, "The running turn keeps its model.");
  assert.equal(pending.pendingRuntime?.provider, NEXT_PROVIDER, "The provider change waits for the turn to end.");
  assert.equal(pending.pendingRuntime?.model, NEXT_MODEL, "The model change waits for the turn to end.");

  const receipt = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: QUEUED_MESSAGE }));
  const queuedDeliveryId = receipt.deliveries[0]?.id;
  assert.ok(queuedDeliveryId, "The second message has a delivery.");
  assert.equal(statusOf(queuedDeliveryId), "queued", "The second message waits in the queue.");

  unsavedDeliveryId = firstDeliveryId;
  writeFileSync(join(control, "go"), "");
  await waitForProvider("the first turn to end with its message still open", () => unsavedDeliveryId === null);
  report.firstDeliveryAfterTurnEnd = statusOf(firstDeliveryId);

  await waitForProvider(
    "the queued message to run on the new model",
    async () => (await prompts()).some((entry) => entry.text?.includes(QUEUED_MESSAGE)),
    20_000,
  );
  await waitForProvider("the queued message to finish", () =>
    ["completed", "failed"].includes(statusOf(queuedDeliveryId) ?? "") ? true : null,
  );

  const ended = store.get(agent.id);
  report.firstDeliveryAtEnd = statusOf(firstDeliveryId);
  report.queuedDeliveryAtEnd = statusOf(queuedDeliveryId);
  report.agentAtEnd = { provider: ended?.provider, model: ended?.model, pendingRuntime: ended?.pendingRuntime ?? null };
  report.prompts = await prompts();
  const queuedPrompts = report.prompts.filter((entry) => entry.text?.includes(QUEUED_MESSAGE));
  assert.equal(queuedPrompts.length, 1, "The queued message runs one time.");
  assert.equal(queuedPrompts[0]?.provider, NEXT_PROVIDER, "The queued message runs on the chosen provider.");
  assert.equal(queuedPrompts[0]?.model, NEXT_MODEL, "The queued message runs on the chosen model.");
  assert.equal(ended?.provider, NEXT_PROVIDER, "The agent keeps the chosen provider.");
  assert.equal(ended?.model, NEXT_MODEL, "The agent keeps the chosen model.");
  assert.equal(ended?.pendingRuntime, undefined, "No model change waits any more.");
  assert.notEqual(report.firstDeliveryAtEnd, "running", "The open message of the stopped turn is closed.");
  assert.equal(report.queuedDeliveryAtEnd, "completed", "The queued message completes.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
