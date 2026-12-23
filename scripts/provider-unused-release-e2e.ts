import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import { AgentStore } from "../src/backend/agent-store";
import { CodexAppServerClient } from "../src/backend/app-server-client";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import {
  BUILT_IN_PROVIDER_DRIVERS,
  NO_PROVIDER_CREDENTIALS,
  requireProviderDriver,
} from "../src/backend/provider-drivers";

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-unused-release-e2e");

const FAKE_PI = `#!${process.execPath}
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("1.2.0\\n");
  process.exit(0);
}
fs.appendFileSync(process.env.FAKE_LAUNCH_LOG, "pi " + process.pid + "\\n");
const send = (frame) => process.stdout.write(JSON.stringify(frame) + "\\n");
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("close", () => process.exit(0));
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const reply = (data) => send({ type: "response", id: message.id, command: message.type, success: true, data });
  if (message.type === "get_available_models")
    return reply({ models: [{ provider: "openai", id: "gpt-fake", name: "GPT Fake" }] });
  reply({});
});
`;
const FAKE_CODEX = `#!${process.execPath}
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.164.0\\n");
  process.exit(0);
}
fs.appendFileSync(process.env.FAKE_LAUNCH_LOG, "codex " + process.pid + "\\n");
const replies = new Map([
  ["initialize", {}],
  ["config/read", { layers: [], config: { mcp_servers: {} } }],
  ["config/batchWrite", {}],
  ["account/read", { account: { email: "fixture@example.com", type: "chatgpt" } }],
  ["account/rateLimits/read", { rateLimitsByLimitId: null, rateLimits: null }],
  ["plugin/list", { marketplaces: [] }],
  ["model/list", { data: [{ displayName: "GPT-5.5", model: "gpt-5.5" }] }],
]);
const rpc = require("node:readline").createInterface({ input: process.stdin, crlfDelay: Infinity });
rpc.on("line", line => {
  const { id, method } = JSON.parse(line);
  if (id === undefined) return;
  const result = replies.get(method);
  const error = { code: -32601, message: "Unsupported fixture method" };
  console.log(JSON.stringify(result ? { id, result } : { id, error }));
});
`;

const UNASSIGNED_AFTER_MS = 1_500;
const NEVER_CHECK_MS = 600_000;

interface Report {
  passed: boolean;
  unusedStoppedAfterMs?: number;
  statusBefore?: string | null;
  statusAfter?: string | null;
  modelsKept?: boolean;
  wakeMs?: number;
  assignedKeptRunning?: boolean;
  firstRunKeptRunning?: boolean;
  error?: string;
}

const report: Report = { passed: false };
const names = ["OPENBOT_PI_PATH", "OPENBOT_CODEX_PATH", "PI_CODING_AGENT_DIR", "FAKE_LAUNCH_LOG"] as const;
const saved = names.map((name) => [name, process.env[name]] as const);
const root = await mkdtemp(join(tmpdir(), "openbot-provider-unused-release-e2e-"));

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(condition: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, message);
    await new Promise((done) => setTimeout(done, 25));
  }
}

async function launch(name: string, assigned: ReadonlySet<string>) {
  const directory = join(root, name);
  const log = join(directory, "launch.log");
  await mkdir(directory, { recursive: true });
  process.env.FAKE_LAUNCH_LOG = log;
  const store = new AgentStore(
    join(directory, "profile"),
    join(directory, "home"),
    new OpenBotDatabase(join(directory, "profile")),
  );
  const providers = new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "pi" && id !== "codex"),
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
      isProviderAssigned: (provider) => assigned.has(provider),
      onAgentClientLost: () => Effect.void,
      sharedRoot: () => join(directory, "shared"),
      onProviderResumed: () => undefined,
      onProviderActivated: () => Effect.void,
      captureConfigRevision: () => 0,
    },
    emit: () => undefined,
    emitError: () => undefined,
    requestTimeoutMs: 5_000,
    preferredProvider: "pi",
    bundledExecutables: {},
    credentials: NO_PROVIDER_CREDENTIALS,
    redactMcp: (text) => text,
    idleRelease: { afterMs: NEVER_CHECK_MS, checkMs: NEVER_CHECK_MS, unassignedAfterMs: UNASSIGNED_AFTER_MS },
    clientFactory: (provider, cli) =>
      provider === "codex"
        ? new CodexAppServerClient(cli.executable, 5_000, { CODEX_HOME: join(directory, "codex-home") })
        : requireProviderDriver(provider).createClient(cli, 5_000, NO_PROVIDER_CREDENTIALS),
  });
  const pidsOf = async (provider: string) =>
    (await readFile(log, "utf8"))
      .split("\n")
      .filter((line) => line.startsWith(`${provider} `))
      .map((line) => Number(line.split(" ")[1]));
  const state = (id: string) => providers.status().providers?.find((row) => row.id === id)?.state ?? null;
  const models = () => JSON.stringify(providers.listModels());
  await runCauseEffect(providers.start());
  const [codex] = await pidsOf("codex");
  assert.ok(codex, "the Codex CLI started at launch");
  return { providers, pidsOf, state, models, codex };
}

async function close(providers: ProviderRuntime): Promise<void> {
  for (const client of await runCauseEffect(providers.dispose())) await runCauseEffect(client.stop());
}

try {
  const pi = join(root, "bin", "pi");
  const codex = join(root, "bin", "codex");
  const piDirectory = join(root, "pi-agent");
  process.env.OPENBOT_PI_PATH = pi;
  process.env.OPENBOT_CODEX_PATH = codex;
  process.env.PI_CODING_AGENT_DIR = piDirectory;
  await mkdir(join(root, "bin"), { recursive: true });
  await mkdir(piDirectory, { recursive: true });
  await writeFile(join(piDirectory, "auth.json"), JSON.stringify({ openai: { type: "oauth" } }));
  await writeFile(pi, FAKE_PI);
  await writeFile(codex, FAKE_CODEX);
  await chmod(pi, 0o755);
  await chmod(codex, 0o755);

  const used = await launch("one-assigned", new Set(["pi"]));
  const launchedAt = performance.now();
  report.statusBefore = used.state("codex");
  const modelsBefore = used.models();
  await until(() => !running(used.codex), "the unused CLI stops after the launch without an idle timer tick");
  report.unusedStoppedAfterMs = Math.round(performance.now() - launchedAt);
  report.statusAfter = used.state("codex");
  report.modelsKept = used.models() === modelsBefore;
  assert.ok(report.unusedStoppedAfterMs >= UNASSIGNED_AFTER_MS / 2, "the unused CLI does not stop at once");
  assert.equal(report.statusBefore, "available");
  assert.equal(report.statusAfter, "available", "the provider stays available in the app");
  assert.ok(report.modelsKept, "the model list stays the same");
  assert.ok(used.providers.wakesAfterIdleStop("codex"), "a message starts the CLI again");
  const wakeStart = performance.now();
  await runCauseEffect(used.providers.ensureProvider("codex"));
  report.wakeMs = Math.round(performance.now() - wakeStart);
  const wokenPid = (await used.pidsOf("codex")).at(-1);
  assert.ok(wokenPid && wokenPid !== used.codex && running(wokenPid), "the CLI runs again after a wake");
  await close(used.providers);

  const chosen = await launch("codex-assigned", new Set(["codex"]));
  await new Promise((done) => setTimeout(done, UNASSIGNED_AFTER_MS * 2));
  report.assignedKeptRunning = running(chosen.codex);
  assert.ok(report.assignedKeptRunning, "the CLI of an agent keeps running");
  await close(chosen.providers);

  const firstRun = await launch("none-assigned", new Set());
  await new Promise((done) => setTimeout(done, UNASSIGNED_AFTER_MS * 2));
  report.firstRunKeptRunning = running(firstRun.codex);
  assert.ok(report.firstRunKeptRunning, "no CLI stops early while the user has not chosen a provider");
  await close(firstRun.providers);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
