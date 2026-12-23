import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import { AgentStore } from "../src/backend/agent-store";
import { CodexAppServerClient } from "../src/backend/app-server-client";
import { forgetLoginPath } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { BUILT_IN_PROVIDER_DRIVERS, NO_PROVIDER_CREDENTIALS } from "../src/backend/provider-drivers";
import { prepareLoginShell, providerExited, waitForProvider, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-wake-missing-host-e2e");
const HOST = "codex-code-mode-host";
const INSTALLED_VERSION = "998.0.1";
const OWN_VERSION = "998.0.0";
const IDLE_MS = 500;

const fakeCodex = (version: string) => `
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const log = (event: string) => appendFileSync(process.env.FAKE_CODEX_LOG!, event + " ${version} " + process.pid + "\\n");
if (process.argv.includes("--version")) {
  log("version");
  console.log("codex-cli ${version}");
  process.exit(0);
}
log("start");
const replies = new Map<string, object>([
  ["initialize", {}],
  ["config/read", { layers: [], config: { mcp_servers: {} } }],
  ["config/batchWrite", {}],
  ["account/read", { account: { email: "fixture@example.com", type: "chatgpt" } }],
  ["account/rateLimits/read", { rateLimitsByLimitId: null, rateLimits: null }],
  ["plugin/list", { marketplaces: [] }],
  ["model/list", { data: [{ displayName: "GPT-5.5", model: "gpt-5.5" }] }],
]);
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  if (id === undefined) return;
  const result = replies.get(method);
  console.log(JSON.stringify(result ? { id, result } : { id, error: { code: -32601, message: "Unsupported" } }));
});
`;

interface Case {
  name: string;
  removeHost: boolean;
  ownCopy: boolean;
  configured: boolean;
  runsAfterWake: string;
  reportedIncomplete: boolean;
}

interface Result {
  name: string;
  before: string;
  after: string;
  source: string | null;
  incomplete: boolean;
}

const cases: Case[] = [
  {
    name: "complete Codex is reused",
    removeHost: false,
    ownCopy: true,
    configured: false,
    runsAfterWake: INSTALLED_VERSION,
    reportedIncomplete: false,
  },
  {
    name: "own copy replaces a Codex that lost its host",
    removeHost: true,
    ownCopy: true,
    configured: false,
    runsAfterWake: OWN_VERSION,
    reportedIncomplete: false,
  },
  {
    name: "chosen path is not checked",
    removeHost: true,
    ownCopy: false,
    configured: true,
    runsAfterWake: INSTALLED_VERSION,
    reportedIncomplete: false,
  },
];
if (process.argv.includes("--no-other-codex"))
  cases.push({
    name: "Codex without its host is reported when no other copy exists",
    removeHost: true,
    ownCopy: false,
    configured: false,
    runsAfterWake: INSTALLED_VERSION,
    reportedIncomplete: true,
  });

const report: { passed: boolean; results: Result[]; error?: string } = { passed: false, results: [] };
const root = await mkdtemp(join(tmpdir(), "openbot-codex-wake-host-"));

async function compile(version: string): Promise<string> {
  const source = join(root, `codex-${version}.ts`);
  const executable = join(root, `codex-${version}`);
  await writeFile(source, fakeCodex(version));
  execFileSync(process.execPath, ["build", "--compile", source, "--outfile", executable], { stdio: "ignore" });
  return executable;
}

async function runCase(test: Case, builds: Readonly<Record<string, string>>): Promise<Result> {
  const directory = join(root, String(report.results.length));
  const home = join(directory, "home");
  const installedBin = join(directory, "installed", "bin");
  const ownBin = join(directory, "own", "bin");
  const log = join(directory, "codex.log");
  for (const [bin, version] of [
    [installedBin, INSTALLED_VERSION],
    [ownBin, OWN_VERSION],
  ] as const) {
    await mkdir(bin, { recursive: true });
    execFileSync("cp", [builds[version] ?? "", join(bin, "codex")]);
    await writeFile(join(bin, HOST), "host");
  }
  await mkdir(home, { recursive: true });
  await writeFile(log, "");
  process.env.FAKE_CODEX_LOG = log;
  if (test.configured) process.env.OPENBOT_CODEX_PATH = join(installedBin, "codex");
  else delete process.env.OPENBOT_CODEX_PATH;
  await prepareLoginShell(home, `export PATH="${installedBin}:/usr/bin:/bin"\n`, installedBin);
  forgetLoginPath();

  const store = new AgentStore(join(directory, "profile"), home, new OpenBotDatabase(join(directory, "profile")));
  const providers = new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "codex"),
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
      sharedRoot: () => join(directory, "shared"),
      onProviderResumed: () => undefined,
      onProviderActivated: () => Effect.void,
      captureConfigRevision: () => 0,
    },
    emit: () => undefined,
    emitError: () => undefined,
    requestTimeoutMs: 5_000,
    preferredProvider: "codex",
    bundledExecutables: test.ownCopy ? { codex: join(ownBin, "codex") } : {},
    credentials: NO_PROVIDER_CREDENTIALS,
    redactMcp: (text) => text,
    idleRelease: { afterMs: IDLE_MS, checkMs: 50 },
    clientFactory: (_provider, cli) =>
      new CodexAppServerClient(cli.executable, 5_000, { CODEX_HOME: join(directory, "codex-home") }),
  });
  const lines = async () => (await readFile(log, "utf8")).split("\n").filter(Boolean);
  const lastStart = async () => {
    const [, version = "", pid = "0"] = (await lines()).findLast((line) => line.startsWith("start "))?.split(" ") ?? [];
    return { version, pid: Number(pid) };
  };
  try {
    await runCauseEffect(providers.start());
    const first = await lastStart();
    assert.ok(first.pid > 0, `${test.name}: Codex starts at launch`);
    await waitForProvider("the idle stop of Codex", () => providerExited(first.pid));
    if (test.removeHost) await rm(join(installedBin, HOST));
    await runCauseEffect(providers.ensureProvider("codex"));
    const row = providers.status().providers?.find((provider) => provider.id === "codex");
    return {
      name: test.name,
      before: first.version,
      after: (await lastStart()).version,
      source: row?.cliSource ?? null,
      incomplete: row?.cliIncomplete ?? false,
    };
  } finally {
    for (const client of await runCauseEffect(providers.dispose())) await runCauseEffect(client.stop());
  }
}

try {
  const builds = { [INSTALLED_VERSION]: await compile(INSTALLED_VERSION), [OWN_VERSION]: await compile(OWN_VERSION) };
  for (const test of cases) report.results.push(await runCase(test, builds));
  for (const [index, test] of cases.entries()) {
    const result = report.results[index];
    assert.ok(result);
    assert.equal(result.before, INSTALLED_VERSION, `${test.name}: the installed Codex runs first`);
    assert.equal(result.after, test.runsAfterWake, `${test.name}: Codex after the wake`);
    assert.equal(result.incomplete, test.reportedIncomplete, `${test.name}: Settings knows that a file is missing`);
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
  process.stdout.write(await writeProviderReport(OUT, report));
}
process.exit();
