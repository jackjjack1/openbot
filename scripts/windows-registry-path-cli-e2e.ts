import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { teeLogLines } from "@openbot/logging";
import { Effect } from "effect";
import type { ProcessLaunch } from "../src/backend/process-launch";
import { writeProviderReport } from "./provider-fakes/host";

Object.defineProperty(process, "platform", { value: "win32" });
const { ConversationRuntime } = await import("../src/backend/agent/conversation-runtime");
const { ProviderRuntime } = await import("../src/backend/agent/provider-runtime");
const { AgentStore } = await import("../src/backend/agent-store");
const { forgetWindowsLookups, windowsRegistryPathFolders } = await import("../src/backend/cli");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { BUILT_IN_PROVIDER_DRIVERS, NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

const OUT = resolve(import.meta.dirname, "../.openbot-build/windows-registry-path-cli-e2e");
const FAKE_CLINE = resolve(import.meta.dirname, "provider-fakes/agents/cline.ts");
const SIGN_IN_WAIT_MS = 5_000;
const NOT_STARTED = sourceText("error.provider.clineNotStarted");
const TOO_OLD = sourceText("error.provider.clineOutdated", { version: "2.18.0" });

interface Launch {
  readonly program: "where" | "version" | "agent";
  readonly pathNames: readonly string[];
  readonly path: string;
}

interface Row {
  readonly state: string | undefined;
  readonly message: string | null | undefined;
}

interface Outcome {
  readonly name: string;
  readonly rows: readonly Row[];
  readonly launches: readonly Launch[];
  readonly signIn: readonly Launch[];
}

const root = await mkdtemp(join(tmpdir(), "openbot-windows-registry-path-"));
const tools = join(root, "tools");
const node = join(root, "nodejs");
const npm = join(root, "npm");
const registry = join(root, "registry");
for (const folder of [tools, node, npm]) await mkdir(folder);
await writeFile(join(node, "node.exe"), "");
await writeFile(join(npm, "cline.cmd"), "");
await writeFile(
  join(tools, "windows\\System32\\reg.exe"),
  `#!/bin/sh\necho "    Path    REG_SZ    $(/bin/cat "${registry}")"\n`,
  { mode: 0o755 },
);
process.env.SystemRoot = "windows";
process.env.ComSpec = "cmd.exe";
process.env.HOME = join(root, "home");
globalThis.fetch = Object.assign(async () => new Response("unavailable", { status: 503 }), {
  preconnect: globalThis.fetch.preconnect,
});

const logLines: string[] = [];
const stopLog = teeLogLines(["provider-runtime"], (line) => logLines.push(line));
let clineVersion = "3.0.73";
let launches: Launch[] = [];

function findInPath(path: string, file: string): string | undefined {
  return path
    .split(";")
    .map((folder) => join(folder, file))
    .find(existsSync);
}

const launchProcess: ProcessLaunch = ({ command, args, cwd, env }) => {
  const pathNames = Object.keys(env).filter((name) => name.toUpperCase() === "PATH");
  const path = env[pathNames[0] ?? ""] ?? "";
  const version = args.some((argument) => argument.includes("--version"));
  const program = command.endsWith("where.exe") ? "where" : version ? "version" : "agent";
  launches.push({ program, pathNames, path });
  const start = (script: readonly string[]) =>
    spawn(process.execPath, [...script], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  const print = (stream: "stdout" | "stderr", text: string, code: number) =>
    start(["-e", `process.${stream}.write(${JSON.stringify(text)}); process.exitCode = ${code};`]);
  if (program === "where") {
    const found = findInPath(path, `${args[0]}.cmd`);
    return found ? print("stdout", `${found}\r\n`, 0) : print("stderr", "INFO: Could not find files.", 1);
  }
  if (!findInPath(path, "node.exe")) return print("stderr", "'node' is not recognized", 1);
  return version ? print("stdout", `${clineVersion}\n`, 0) : start([FAKE_CLINE]);
};

function createProviders(folder: string) {
  const profile = join(folder, "profile");
  const store = new AgentStore(profile, join(folder, "home"), new OpenBotDatabase(profile));
  return new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "cline"),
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
    requestTimeoutMs: 10_000,
    preferredProvider: "cline",
    clientFactory: null,
    bundledExecutables: {},
    credentials: { ...NO_PROVIDER_CREDENTIALS, launchProcess, providerTempDirectory: join(folder, "temp") },
    redactMcp: (text) => text,
  });
}

interface Scenario {
  readonly name: string;
  readonly version?: string;
  readonly registryPath: string;
  readonly laterRegistryPath?: string;
  readonly windowsPathName?: boolean;
  readonly check: (outcome: Outcome) => void;
}

const complete = [tools, node, npm].join(";");
const tooLong = [complete, ...Array.from({ length: 90 }, (_, index) => `C:\\${"x".repeat(90)}${index}`)].join(";");
const started = (outcome: Outcome) => outcome.launches.filter(({ program }) => program !== "where");

const scenarios: Scenario[] = [
  {
    name: "Node.js is only in the registry PATH",
    registryPath: complete,
    windowsPathName: true,
    check: (outcome) => {
      assert.equal(outcome.rows[0]?.state, "available");
      assert.ok(started(outcome).some(({ program }) => program === "agent"));
      for (const { pathNames, path } of started(outcome)) {
        assert.deepEqual(pathNames, ["Path"], "A program gets one PATH variable with the name that Windows uses.");
        assert.equal(path, complete, "The start-time folders come first, then the registry folders.");
      }
    },
  },
  {
    name: "Cline is too old",
    version: "2.18.0",
    registryPath: complete,
    check: (outcome) => assert.equal(outcome.rows[0]?.message, TOO_OLD),
  },
  {
    name: "Node.js is installed while OpenBot is open, then a refresh",
    registryPath: [tools, npm].join(";"),
    laterRegistryPath: complete,
    check: (outcome) => {
      assert.equal(outcome.rows[0]?.message, NOT_STARTED);
      assert.equal(outcome.rows[1]?.state, "available");
      const signIn = outcome.signIn.filter(({ program }) => program === "agent");
      assert.ok(signIn.length > 0, "The sign-in starts Cline.");
      for (const { pathNames, path } of signIn) assert.deepEqual([pathNames.length, path], [1, complete]);
      const logged = logLines.filter((line) => line.includes("Provider CLI did not start."));
      assert.ok(
        logged.some((line) => line.includes("cline")),
        "The log keeps the failed start.",
      );
      assert.ok(!logged.some((line) => line.includes(root)), "The log has no path of the user.");
    },
  },
  {
    name: "The registry PATH is too long for cmd.exe",
    registryPath: tooLong,
    check: (outcome) => {
      assert.ok(started(outcome).length > 0);
      for (const { path } of started(outcome)) assert.equal(path, tools, "The start-time PATH stays.");
    },
  },
  {
    name: "The registry PATH adds nothing",
    registryPath: tools,
    check: (outcome) => {
      assert.equal(outcome.rows[0]?.state, "not-installed");
      for (const { path } of outcome.launches) assert.equal(path, tools);
    },
  },
];

async function run(scenario: Scenario, index: number): Promise<Outcome> {
  const providers = createProviders(join(root, `scenario-${index}`));
  const row = (): Row => {
    const found = providers.status().providers?.find(({ id }) => id === "cline");
    return { state: found?.state, message: found?.message };
  };
  delete process.env.Path;
  process.env.PATH = tools;
  clineVersion = scenario.version ?? "3.0.73";
  launches = [];
  await writeFile(registry, scenario.registryPath);
  forgetWindowsLookups();
  await runCauseEffect(windowsRegistryPathFolders());
  if (scenario.windowsPathName) {
    delete process.env.PATH;
    process.env.Path = tools;
  }
  try {
    await runCauseEffect(Effect.result(providers.ensureProvider("cline")));
    const rows = [row()];
    const signIn: Launch[] = [];
    if (scenario.laterRegistryPath) {
      await writeFile(registry, scenario.laterRegistryPath);
      await runCauseEffect(Effect.result(providers.refreshProvider("cline")));
      rows.push(row());
      const before = launches.length;
      await runCauseEffect(
        providers
          .connectProvider("cline", async () => undefined)
          .pipe(Effect.result, Effect.timeoutOption(SIGN_IN_WAIT_MS)),
      );
      signIn.push(...launches.slice(before));
    }
    return { name: scenario.name, rows, launches, signIn };
  } finally {
    await runCauseEffect(providers.dispose());
  }
}

function shorten(outcome: Outcome) {
  const text = (value: string) =>
    value
      .split(";")
      .slice(0, 4)
      .map((folder) => basename(folder))
      .join(";");
  const short = (launch: Launch) => ({ ...launch, path: text(launch.path) });
  return { ...outcome, launches: outcome.launches.map(short), signIn: outcome.signIn.map(short) };
}

const results: { passed: boolean; error?: string; outcome: ReturnType<typeof shorten> }[] = [];
try {
  for (const [index, scenario] of scenarios.entries()) {
    const outcome = await run(scenario, index);
    try {
      scenario.check(outcome);
      results.push({ passed: true, outcome: shorten(outcome) });
    } catch (error) {
      results.push({ passed: false, error: String(error), outcome: shorten(outcome) });
    }
  }
} finally {
  stopLog();
  await rm(root, { recursive: true, force: true });
}
const passed = results.length === scenarios.length && results.every((result) => result.passed);
process.stdout.write(await writeProviderReport(OUT, { passed, results }));
process.exit(passed ? 0 : 1);
