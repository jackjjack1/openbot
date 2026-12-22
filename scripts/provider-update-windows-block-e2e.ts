import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";

Object.defineProperty(process, "platform", { value: "win32" });
const { ConversationRuntime } = await import("../src/backend/agent/conversation-runtime");
const { ProviderRuntime } = await import("../src/backend/agent/provider-runtime");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { BUILT_IN_PROVIDER_DRIVERS, NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-update-windows-block-e2e");
const systemPath = process.env.PATH;
const OLD = "2026.12.10-bbb5732";
const NEW = "2026.12.15-99da7c2";
const POLICY = "An Application Control policy has blocked this file.";
const TREE_SITTER = "C:\\cursor\\node_modules\\tree-sitter\\tree_sitter_runtime_binding.node";
const SQLITE = "C:\\cursor\\node_sqlite3.node";

const BLOCKED = sourceText("error.provider.windowsBlocked");
const BLOCKED_UPDATE = sourceText("error.provider.windowsBlockedUpdate", { provider: "Cursor" });
const updateFailed = (reason: string) => sourceText("error.provider.cliUpdateFailed", { provider: "Cursor", reason });

interface Scenario {
  name: string;
  failsAt: "version" | "start";
  stderr: string;
  olderCopy: boolean;
  installedCli?: boolean;
  earlierIsBlocked?: boolean;
  earlierIsSlow?: boolean;
  runningBefore?: boolean;
  expected: string;
}

interface Outcome {
  name: string;
  message: string;
  state: string | undefined;
  version: string | null | undefined;
  startErrors: string[];
  passed: boolean;
}

const scenarios: Scenario[] = [
  {
    name: "version check, English Windows text",
    failsAt: "version",
    stderr: `Error: ${POLICY}\r\n\\\\?\\${TREE_SITTER}\n    at Module.load {\n  code: 'ERR_DLOPEN_FAILED'\n}`,
    olderCopy: true,
    expected: BLOCKED_UPDATE,
  },
  {
    name: "version check, English Windows text, older copy runs",
    failsAt: "version",
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${TREE_SITTER}`,
    olderCopy: true,
    runningBefore: true,
    expected: BLOCKED_UPDATE,
  },
  {
    name: "start, Windows error number",
    failsAt: "start",
    stderr: `Error: node-loader:\nError: error: 4551${SQLITE}`,
    olderCopy: true,
    expected: BLOCKED_UPDATE,
  },
  {
    name: "start, English Windows text with the path on its own line",
    failsAt: "start",
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: true,
    expected: BLOCKED_UPDATE,
  },
  {
    name: "start, older copy runs",
    failsAt: "start",
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: true,
    runningBefore: true,
    expected: BLOCKED_UPDATE,
  },
  ...[false, true].map((runningBefore) => ({
    name: `start, only the CLI of the user works${runningBefore ? " and runs" : ""}`,
    failsAt: "start" as const,
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: false,
    installedCli: true,
    runningBefore,
    expected: BLOCKED_UPDATE,
  })),
  {
    name: "start, the older copy is slow and OpenBot tries it again",
    failsAt: "start",
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: true,
    earlierIsSlow: true,
    expected: BLOCKED_UPDATE,
  },
  ...[false, true].map((installedCli) => ({
    name: `start, the ${installedCli ? "CLI of the user" : "older copy"} is blocked too`,
    failsAt: "start" as const,
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: !installedCli,
    installedCli,
    earlierIsBlocked: true,
    expected: updateFailed(BLOCKED),
  })),
  {
    name: "first install, version check",
    failsAt: "version",
    stderr: `Error: error: 4551\\\\?\\${TREE_SITTER}`,
    olderCopy: false,
    expected: updateFailed(BLOCKED),
  },
  {
    name: "first install, start",
    failsAt: "start",
    stderr: `Error: node-loader:\nError: ${POLICY}\r\n${SQLITE}`,
    olderCopy: false,
    expected: updateFailed(BLOCKED),
  },
  {
    name: "other module failure",
    failsAt: "version",
    stderr: `Error: The specified module could not be found.\r\n${TREE_SITTER} {\n  code: 'ERR_DLOPEN_FAILED'\n}`,
    olderCopy: true,
    expected: updateFailed(sourceText("error.provider.cursorNotStarted")),
  },
];

const fakeCursor = (
  version: string,
  failure: { at: "version" | "start"; stderr: string | null } | null,
) => `#!/usr/bin/env node
const fs = require("node:fs");
const NL = String.fromCharCode(10);
const failure = ${JSON.stringify(failure)};
const versionCheck = process.argv[2] === "--version";
if (failure && failure.stderr === null && !versionCheck) {
  fs.appendFileSync(process.env.FAKE_CURSOR_LOG, process.pid + NL);
  setInterval(() => {}, 1000);
} else if (failure && failure.stderr !== null && failure.at === (versionCheck ? "version" : "start")) {
  process.stderr.write(failure.stderr + NL);
  process.exitCode = 1;
} else if (versionCheck) process.stdout.write("${version}" + NL);
else serve();
function serve() {
  fs.appendFileSync(process.env.FAKE_CURSOR_LOG, process.pid + NL);
  const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + NL);
  const handle = (message) => {
    if (message.id === undefined) return;
    if (message.method === "initialize")
      return write({ id: message.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
    if (message.method === "session/new")
      return write({ id: message.id, result: {
        sessionId: "s-" + message.id,
        models: { availableModels: [{ modelId: "auto", name: "Auto" }], currentModelId: "auto" },
      } });
    write({ id: message.id, result: {} });
  };
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf(NL)) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim()) handle(JSON.parse(line));
    }
  });
  setInterval(() => {}, 1000);
}
`;

const root = await mkdtemp(join(tmpdir(), "openbot-provider-update-windows-block-e2e-"));
const log = join(root, "cursor.log");
const tools = join(root, "tools");
await mkdir(tools);
await writeFile(join(tools, "windows\\System32\\where.exe"), '#!/bin/sh\necho "$FAKE_INSTALLED_CURSOR"\n', {
  mode: 0o755,
});
process.env.SystemRoot = "windows";
await writeFile(log, "");
process.env.FAKE_CURSOR_LOG = log;
process.env.HOME = join(root, "home");

async function writeCopy(folder: string, version: string, failure: Parameters<typeof fakeCursor>[1]): Promise<string> {
  const executable = join(folder, version, "bin", "cursor-agent");
  await mkdir(join(folder, version, "bin"), { recursive: true });
  await writeFile(executable, fakeCursor(version, failure));
  await chmod(executable, 0o755);
  return executable;
}

async function run(scenario: Scenario, index: number): Promise<Outcome> {
  const folder = join(root, `scenario-${index}`);
  const profile = join(folder, "profile");
  const store = new AgentStore(profile, join(folder, "home"), new OpenBotDatabase(profile));
  const blocked = { at: scenario.failsAt, stderr: scenario.stderr };
  const slow = scenario.earlierIsSlow ? { at: "start" as const, stderr: null } : null;
  const earlierFailure = scenario.earlierIsBlocked ? blocked : slow;
  const older = scenario.olderCopy
    ? await writeCopy(folder, OLD, earlierFailure)
    : join(folder, NEW, "bin", "cursor-agent");
  const installedCli = join(folder, "installed", "cursor-agent.exe");
  if (scenario.installedCli) {
    await mkdir(join(folder, "installed"), { recursive: true });
    await writeFile(installedCli, fakeCursor(OLD, earlierFailure), { mode: 0o755 });
  }
  process.env.FAKE_INSTALLED_CURSOR = scenario.installedCli ? installedCli : "";
  process.env.PATH = [tools, join(folder, "installed"), systemPath].join(delimiter);
  const startErrors: string[] = [];
  const providers = new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "cursor"),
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
    emitError: (code, error) => {
      if (code === "cursor_start_failed") startErrors.push(error instanceof Error ? error.message : String(error));
    },
    requestTimeoutMs: 5_000,
    preferredProvider: "cursor",
    clientFactory: null,
    bundledExecutables: { cursor: older },
    credentials: { ...NO_PROVIDER_CREDENTIALS, providerTempDirectory: join(folder, "temp") },
    redactMcp: (text) => text,
  });
  try {
    if (scenario.runningBefore) await runCauseEffect(providers.ensureProvider("cursor"));
    const update = await runCauseEffect(
      Effect.result(
        providers.updateProviderCli(
          "cursor",
          () => Effect.promise(() => writeCopy(folder, NEW, blocked)),
          new AbortController().signal,
          () => undefined,
          scenario.olderCopy || scenario.installedCli === true,
        ),
      ),
    );
    assert.ok(Result.isFailure(update), `${scenario.name}: the update fails`);
    const { cause } = update.failure;
    const message = cause instanceof Error ? cause.message : String(cause);
    const row = providers.status().providers?.find((candidate) => candidate.id === "cursor");
    const oneMessage =
      !scenario.earlierIsBlocked ||
      (row?.state === "error" &&
        row.version === OLD &&
        row.cliSource === (scenario.installedCli ? "system" : "managed") &&
        startErrors.length === 0);
    let worksLater = true;
    if (scenario.earlierIsBlocked) {
      await writeFile(scenario.installedCli ? installedCli : older, fakeCursor(OLD, null));
      await runCauseEffect(providers.ensureProvider("cursor"));
      const later = providers.status().providers?.find((candidate) => candidate.id === "cursor");
      worksLater = later?.state === "available" && later.version === OLD;
    }
    const keepsOlder =
      scenario.expected !== BLOCKED_UPDATE ||
      (row?.version === OLD &&
        startErrors.length === 0 &&
        (scenario.earlierIsSlow ? row.connectionState === "connecting" : row.state === "available"));
    return {
      name: scenario.name,
      message,
      state: row?.state,
      version: row?.version,
      startErrors,
      passed: message === scenario.expected && keepsOlder && oneMessage && worksLater,
    };
  } finally {
    await runCauseEffect(providers.dispose());
  }
}

const report: { passed: boolean; outcomes: Outcome[]; error?: string } = { passed: false, outcomes: [] };
try {
  for (const [index, scenario] of scenarios.entries()) report.outcomes.push(await run(scenario, index));
  report.passed = report.outcomes.every((outcome) => outcome.passed);
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  for (const pid of (await readFile(log, "utf8")).split("\n").filter(Boolean).map(Number)) {
    try {
      process.kill(pid);
    } catch {}
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit(report.passed ? 0 : 1);
