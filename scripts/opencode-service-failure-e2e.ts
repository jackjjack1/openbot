import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import { USAGE_LIMIT_METHOD } from "../src/backend/agent/usage-limit-gate";
import { type AgentClient, ProviderModelNotOfferedError } from "../src/backend/agent-client";
import { AgentStore } from "../src/backend/agent-store";
import type { AgentCliInfo } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import {
  BUILT_IN_PROVIDER_DRIVERS,
  NO_PROVIDER_CREDENTIALS,
  requireProviderDriver,
} from "../src/backend/provider-drivers";
import { installFakeAgent, readJsonl, runTurn, startThread, stopClients } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-service-failure-e2e");
const WAIT_MS = 30_000;
const CUSTOM_MODEL = "cc/claude-sonnet-5-5";
const LOADING_REFUSAL_MS = 4_500;

interface StartReport {
  state: string | undefined;
  message: string | null | undefined;
  starts: number;
  activationFailures: number;
}

interface ModelReport {
  refusals: number;
  prompts: number;
  notOffered: boolean;
  durationMs: number;
}

interface Report {
  passed: boolean;
  turn?: { error: string };
  oversizedEvent?: { error: string };
  usageLimits?: Record<string, string[]>;
  storageFailure?: { error: string; diagnostics: string[] };
  providerLock?: { error: string | null };
  slowPlugins?: StartReport;
  stuckPlugins?: StartReport;
  blockedLocalService?: StartReport;
  loadingModel?: ModelReport;
  goneModel?: ModelReport;
  stuckModel?: ModelReport;
}

const root = await mkdtemp(join(tmpdir(), "openbot-opencode-service-failure-e2e-"));
const report: Report = { passed: false };
const clients: AgentClient[] = [];

async function waitFor(label: string, check: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((resume) => setTimeout(resume, 50));
  }
}

async function turnWithModelRefusals(name: string, refusals: number, refusalMs: number): Promise<ModelReport> {
  const folder = join(root, name);
  const log = join(folder, "fake.jsonl");
  const executable = join(folder, "bin", "opencode");
  await installFakeAgent(executable, "opencode-model-loading", {
    FAKE_LOG: log,
    FAKE_OPENCODE_MODEL_REFUSALS: String(refusals),
    FAKE_OPENCODE_REFUSAL_MS: String(refusalMs),
  });
  const client = requireProviderDriver("opencode").createClient(
    { executable, version: "2.6.6", source: "managed" },
    10_000,
    NO_PROVIDER_CREDENTIALS,
  );
  clients.push(client);
  client.start();
  const thread = await startThread(client, { cwd: folder });
  const startedAt = Date.now();
  const failure = await runTurn(client, thread, { model: CUSTOM_MODEL, timeoutMs: 60_000 }).then(
    () => null,
    (error: unknown) => error,
  );
  const durationMs = Date.now() - startedAt;
  if (failure !== null && !(failure instanceof ProviderModelNotOfferedError)) throw failure;
  const events = (await readJsonl<{ event: string }>(log)).map((entry) => entry.event);
  return {
    refusals: events.filter((event) => event === "model-refused").length,
    prompts: events.filter((event) => event === "prompt").length,
    notOffered: failure !== null,
    durationMs,
  };
}

async function startWithActivationFailures(
  name: string,
  activationFailures: number,
  requestTimeoutMs: number,
  activationDelayMs: number,
  settled: (row: { state: string; message: string | null } | undefined) => boolean,
  activationError?: "server-unavailable",
  startCount = 1,
): Promise<StartReport> {
  const folder = join(root, name);
  const log = join(folder, "fake.jsonl");
  const executable = join(folder, "runtime", "opencode", "bin", "opencode");
  await installFakeAgent(executable, "opencode-plugin-activation", {
    FAKE_LOG: log,
    FAKE_OPENCODE_ACTIVATION_FAILURES: String(activationFailures),
    FAKE_OPENCODE_ACTIVATION_DELAY_MS: String(activationDelayMs),
    ...(activationError ? { FAKE_OPENCODE_ACTIVATION_ERROR: activationError } : {}),
  });
  const store = new AgentStore(
    join(folder, "profile"),
    join(folder, "home"),
    new OpenBotDatabase(join(folder, "profile")),
  );
  const providers = new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "opencode"),
    conversation: new ConversationRuntime(
      store,
      () => undefined,
      () => store.list(),
    ),
    hooks: {
      bindClient: () => undefined,
      onProvidersReady: () => Effect.void,
      onProviderLost: () => undefined,
      onClientStopped: () => Effect.void,
      isStopping: () => false,
      isProviderBusy: () => false,
      isAgentBusy: () => false,
      isProviderAssigned: () => true,
      onAgentClientLost: () => Effect.void,
      sharedRoot: () => join(folder, "shared"),
      onProviderResumed: () => undefined,
      onProviderActivated: () => Effect.void,
      captureConfigRevision: () => 0,
    },
    emit: () => undefined,
    emitError: () => undefined,
    requestTimeoutMs,
    preferredProvider: "opencode",
    clientFactory: null,
    bundledExecutables: { opencode: executable },
    saveInstalledCliChoice: () => Effect.void,
    credentials: { ...NO_PROVIDER_CREDENTIALS, providerTempDirectory: join(folder, "temp") },
    redactMcp: (text) => text,
  });
  const row = () => providers.status().providers?.find((candidate) => candidate.id === "opencode");
  try {
    for (let start = 0; start < startCount; start++) {
      await runCauseEffect(providers.ensureProvider("opencode").pipe(Effect.ignore));
      await waitFor(`${name} to settle`, () => settled(row()));
    }
    const entries = await readJsonl<{ event: string }>(log);
    return {
      state: row()?.state,
      message: row()?.message,
      starts: entries.filter((entry) => entry.event === "start").length,
      activationFailures: entries.filter((entry) => entry.event === "plugins-activating").length,
    };
  } finally {
    for (const client of await runCauseEffect(providers.dispose())) await runCauseEffect(client.stop());
  }
}

try {
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const executable = join(root, "opencode", "bin", "opencode");
  await installFakeAgent(executable, "opencode-service-failure");
  const cli: AgentCliInfo = { executable, version: "2.1.3", source: "managed" };
  const client = requireProviderDriver("opencode").createClient(cli, 10_000, NO_PROVIDER_CREDENTIALS);
  clients.push(client);
  client.start();
  const { error } = await runTurn(client, await startThread(client, { cwd: workspace }));
  assert.equal(error, sourceText("error.provider.opencodeServiceFailure"), "A failed turn names OpenCode's service.");
  report.turn = { error };

  const oversizedExecutable = join(root, "opencode-oversized-event", "bin", "opencode");
  await installFakeAgent(oversizedExecutable, "opencode-service-failure", { FAKE_OPENCODE_ERROR_NAME: "SseError" });
  const oversizedClient = requireProviderDriver("opencode").createClient(
    { ...cli, executable: oversizedExecutable },
    10_000,
    NO_PROVIDER_CREDENTIALS,
  );
  clients.push(oversizedClient);
  oversizedClient.start();
  const { error: oversizedError } = await runTurn(
    oversizedClient,
    await startThread(oversizedClient, { cwd: workspace }),
  );
  assert.equal(
    oversizedError,
    sourceText("error.provider.opencodeEventTooLarge"),
    "A turn that OpenCode stopped for an oversized event names the large file.",
  );
  report.oversizedEvent = { error: oversizedError };

  const usageLimitSignals = async (errorName: string): Promise<[string, string[]]> => {
    const limitExecutable = join(root, errorName, "bin", "opencode");
    await installFakeAgent(limitExecutable, "opencode-service-failure", {
      FAKE_OPENCODE_ERROR_NAME: errorName,
      FAKE_OPENCODE_ERROR_MESSAGE: "Internal error: This model is paused.",
    });
    const limitClient = requireProviderDriver("opencode").createClient(
      { ...cli, executable: limitExecutable },
      10_000,
      NO_PROVIDER_CREDENTIALS,
    );
    clients.push(limitClient);
    const signals: string[] = [];
    limitClient.on("notification", ({ method }) => {
      if (method === USAGE_LIMIT_METHOD || method === "error") signals.push(method);
    });
    limitClient.start();
    await runTurn(limitClient, await startThread(limitClient, { cwd: workspace }));
    return [errorName, signals];
  };
  const heldLimits = ["provider.go-limit", "provider.budget-limit"];
  const refusedLimits = ["provider.free-limit", "provider.model-budget-limit", "provider.quota"];
  report.usageLimits = Object.fromEntries(await Promise.all([...heldLimits, ...refusedLimits].map(usageLimitSignals)));
  assert.deepEqual(
    report.usageLimits,
    Object.fromEntries([
      ...heldLimits.map((errorName) => [errorName, [USAGE_LIMIT_METHOD, "error"]]),
      ...refusedLimits.map((errorName) => [errorName, ["error"]]),
    ]),
    "Only an OpenCode Go or workspace limit asks to hold the message, whatever its text.",
  );

  const storageExecutable = join(root, "opencode-storage-failure", "bin", "opencode");
  await installFakeAgent(storageExecutable, "opencode-service-failure", {
    FAKE_OPENCODE_ERROR_NAME: "unknown",
    FAKE_OPENCODE_ERROR_MESSAGE: "Internal error: Failed to execute statement",
  });
  const storageClient = requireProviderDriver("opencode").createClient(
    { ...cli, executable: storageExecutable },
    10_000,
    NO_PROVIDER_CREDENTIALS,
  );
  clients.push(storageClient);
  const storageDiagnostics: string[] = [];
  storageClient.on("diagnostic", (message) => storageDiagnostics.push(message));
  storageClient.start();
  const { error: storageError } = await runTurn(storageClient, await startThread(storageClient, { cwd: workspace }));
  assert.equal(
    storageError,
    sourceText("error.provider.opencodeStorageFailure"),
    "A turn that OpenCode could not save shows plain text, not the SQL error.",
  );
  assert.deepEqual(
    storageDiagnostics,
    [],
    "A turn that OpenCode could not save sends no diagnostic, so no notification shows the SQL error.",
  );
  report.storageFailure = { error: storageError, diagnostics: storageDiagnostics };

  const providerLockExecutable = join(root, "opencode-provider-lock", "bin", "opencode");
  await installFakeAgent(providerLockExecutable, "opencode-service-failure", {
    FAKE_OPENCODE_ERROR_NAME: "provider.internal",
    FAKE_OPENCODE_ERROR_MESSAGE: "Internal error: database is locked",
  });
  const providerLockClient = requireProviderDriver("opencode").createClient(
    { ...cli, executable: providerLockExecutable },
    10_000,
    NO_PROVIDER_CREDENTIALS,
  );
  clients.push(providerLockClient);
  providerLockClient.start();
  const { error: providerLockError } = await runTurn(
    providerLockClient,
    await startThread(providerLockClient, { cwd: workspace }),
  );
  assert.notEqual(
    providerLockError,
    sourceText("error.provider.opencodeStorageFailure"),
    "A model provider's own lock error is not shown as an OpenCode storage failure.",
  );
  report.providerLock = { error: providerLockError };

  report.slowPlugins = await startWithActivationFailures(
    "slow-plugins",
    2,
    10_000,
    0,
    (row) => row?.state !== "starting",
  );
  assert.equal(report.slowPlugins.state, "available", "OpenCode starts once its plugins finish loading.");
  assert.equal(report.slowPlugins.starts, 1, "The first start waits for the plugins; it does not fail.");
  assert.equal(report.slowPlugins.activationFailures, 2);

  report.stuckPlugins = await startWithActivationFailures(
    "stuck-plugins",
    -1,
    6_000,
    1_500,
    (row) => row?.state === "error",
  );
  assert.equal(
    report.stuckPlugins.message,
    sourceText("error.provider.opencodeStillStarting"),
    "A start that OpenCode's plugins never let finish shows plain text.",
  );
  assert.equal(report.stuckPlugins.starts, 1, "The model list is asked again inside the same start.");
  assert.ok(report.stuckPlugins.activationFailures > 1, "The start asks again before it gives up.");

  report.blockedLocalService = await startWithActivationFailures(
    "blocked-local-service",
    -1,
    6_000,
    0,
    (row) => row?.state === "error",
    "server-unavailable",
    3,
  );
  assert.equal(report.blockedLocalService.starts, 3, "Each request starts OpenCode again.");
  assert.equal(
    report.blockedLocalService.message,
    sourceText("error.provider.opencodeLocalServiceBlocked"),
    "Starts that fail many times in a row still say what can block OpenCode's local service.",
  );

  [report.loadingModel, report.goneModel, report.stuckModel] = await Promise.all([
    turnWithModelRefusals("loading-model", 2, LOADING_REFUSAL_MS),
    turnWithModelRefusals("gone-model", -1, 0),
    turnWithModelRefusals("stuck-model", -1, LOADING_REFUSAL_MS),
  ]);
  assert.equal(report.loadingModel.notOffered, false, "A turn waits for a model that OpenCode still loads.");
  assert.equal(report.loadingModel.refusals, 2);
  assert.equal(report.loadingModel.prompts, 1, "The message is sent one time, after the model is set.");
  assert.equal(report.goneModel.notOffered, true, "A model that OpenCode does not have is refused.");
  assert.equal(report.goneModel.refusals, 1, "A quick refusal is final, so the agent can use its backup at once.");
  assert.equal(report.goneModel.prompts, 0);
  assert.equal(report.stuckModel.notOffered, true, "A load that never ends does not hold the turn without end.");
  assert.ok(report.stuckModel.refusals > 1);
  assert.ok(report.stuckModel.durationMs <= WAIT_MS + LOADING_REFUSAL_MS, "The wait for the model has a limit.");
  assert.equal(report.stuckModel.prompts, 0);
  report.passed = true;
} finally {
  await stopClients(clients);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
