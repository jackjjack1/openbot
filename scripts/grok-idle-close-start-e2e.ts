import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import type { AgentClient } from "../src/backend/agent-client";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, getString } from "../src/backend/protocol";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import {
  installFakeAgent,
  readJsonl,
  runTurn,
  startThread,
  stopClients,
  type TurnResult,
  waitForProvider,
  writeProviderReport,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/grok-idle-close-start-e2e");
const STDIO_SERVER = resolve(import.meta.dirname, "provider-fakes/stdio-mcp-server.ts");
const MODEL = "grok-fake";

interface LogEntry {
  event: string;
  sessionId: string;
}

interface CaseResult {
  name: string;
  passed: boolean;
  turn?: TurnResult;
  events?: string[];
  waitedMs?: number;
  failure?: string;
}

interface Scenario {
  name: string;
  slowRelay?: boolean;
  neverCloses?: boolean;
  send(client: AgentClient, busy: string, idle: string): Promise<TurnResult>;
  check(events: readonly string[], waitedMs: number): void;
}

const root = await mkdtemp(join(tmpdir(), "openbot-grok-idle-close-start-e2e-"));
const clients: AgentClient[] = [];

const resume = (client: AgentClient, threadId: string) =>
  runCauseEffect(
    client.request("thread/resume", { threadId, cwd: root, model: MODEL, effort: "medium" }, (value) => value),
  );

function whenTurnEnds<T>(client: AgentClient, threadId: string, action: () => Promise<T>): Promise<T> {
  return new Promise((finish, fail) => {
    const ended = ({ method, params }: AppServerNotification) => {
      if (method !== "turn/completed" || getString(params, "threadId") !== threadId) return;
      client.off("notification", ended);
      action().then(finish, fail);
    };
    client.on("notification", ended);
  });
}

const reopens = (events: readonly string[]) =>
  assert.deepEqual(
    events.filter((event) => event !== "model"),
    ["close", "closed", "resume", "prompt"],
    "OpenBot must open the session again only after its close ended.",
  );

const SCENARIOS: Scenario[] = [
  {
    name: "a resume keeps its session open while another turn ends",
    async send(client, busy, idle) {
      const resumed = whenTurnEnds(client, busy, () => resume(client, idle));
      await runTurn(client, busy, { model: MODEL, timeoutMs: 15_000 });
      await resumed;
      return runTurn(client, idle, { model: MODEL, timeoutMs: 15_000 });
    },
    check: (events) => assert.ok(!events.includes("close"), "OpenBot must not close a session that it resumes."),
  },
  {
    name: "a message waits for the close of its session",
    async send(client, busy, idle) {
      await runTurn(client, busy, { model: MODEL, timeoutMs: 15_000 });
      return runTurn(client, idle, { model: MODEL, timeoutMs: 15_000 });
    },
    check: reopens,
  },
  {
    name: "a message waits for a close that comes after a slow MCP server stop",
    slowRelay: true,
    async send(client, busy, idle) {
      await runTurn(client, busy, { model: MODEL, timeoutMs: 15_000 });
      return runTurn(client, idle, { model: MODEL, timeoutMs: 15_000 });
    },
    check(events, waitedMs) {
      reopens(events);
      assert.ok(waitedMs >= 400, "The MCP server must run, so that its stop delays the close.");
    },
  },
  {
    name: "a close that never ends does not hold the message forever",
    neverCloses: true,
    async send(client, busy, idle) {
      await runTurn(client, busy, { model: MODEL, timeoutMs: 15_000 });
      return runTurn(client, idle, { model: MODEL, timeoutMs: 25_000 });
    },
    check: (_events, waitedMs) => assert.ok(waitedMs >= 9_000, "The message waits for the close before it goes on."),
  },
];

async function run(scenario: Scenario, index: number): Promise<CaseResult> {
  const result: CaseResult = { name: scenario.name, passed: false };
  try {
    const folder = join(root, String(index));
    await mkdir(folder, { recursive: true });
    const executable = join(folder, "bin", "grok");
    const log = join(folder, "agent.jsonl");
    await installFakeAgent(executable, "grok-idle-close-start", {
      FAKE_LOG: log,
      ...(scenario.neverCloses ? { FAKE_NEVER_CLOSES: "1" } : {}),
    });
    const slowServer = join(folder, "slow-mcp-server.ts");
    await writeFile(
      slowServer,
      `process.on("SIGTERM", () => setTimeout(() => process.exit(0), 400));\nsetInterval(() => undefined, 1_000);\nawait import(${JSON.stringify(STDIO_SERVER)});\n`,
    );
    const server: McpServerConfig = {
      id: "slow",
      name: "slow",
      transport: "stdio",
      enabled: true,
      command: process.execPath,
      args: [slowServer],
      env: [],
      envPassthrough: [],
      workingDirectory: "",
      url: "",
      headers: [],
    };
    const client = requireProviderDriver("grok").createClient(
      { executable, version: "1.0.116", source: "managed" },
      20_000,
      { ...NO_PROVIDER_CREDENTIALS, mcpServers: () => (scenario.slowRelay ? [server] : []) },
    );
    clients.push(client);
    client.start();
    const busy = await startThread(client, { cwd: root, model: MODEL });
    const idle = await startThread(client, { cwd: root, model: MODEL });
    assert.equal((await runTurn(client, idle, { model: MODEL, timeoutMs: 15_000 })).status, "completed");
    const eventsOf = async () =>
      (await readJsonl<LogEntry>(log)).filter((entry) => entry.sessionId === idle).map((entry) => entry.event);
    await waitForProvider("the first turn in the log", async () => (await eventsOf()).includes("prompt"));
    const before = (await eventsOf()).length;
    const startedAt = performance.now();
    result.turn = await scenario.send(client, busy, idle);
    result.waitedMs = Math.round(performance.now() - startedAt);
    result.events = (await eventsOf()).slice(before);
    assert.deepEqual(result.turn, { reply: "grok ok", error: null, status: "completed" });
    scenario.check(result.events, result.waitedMs);
    result.passed = true;
  } catch (error) {
    result.failure = error instanceof Error ? error.message : String(error);
  }
  return result;
}

try {
  const cases = await Promise.all(SCENARIOS.map(run));
  const report = { passed: cases.every((entry) => entry.passed), cases };
  if (!report.passed) process.exitCode = 1;
  process.stdout.write(await writeProviderReport(OUT, report));
} finally {
  await stopClients(clients);
  await rm(root, { recursive: true, force: true });
}
