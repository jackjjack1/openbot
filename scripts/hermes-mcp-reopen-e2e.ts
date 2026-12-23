import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import type { AgentClient } from "../src/backend/agent-client";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, type AppServerRequest, getString, isRecord } from "../src/backend/protocol";
import { requireProviderDriver } from "../src/backend/provider-drivers";
import { completeLines } from "./complete-lines";

const out = resolve(import.meta.dirname, "../.openbot-build/hermes-mcp-reopen-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-hermes-mcp-reopen-"));

const fixtureSource = String.raw`
const fs = require("node:fs");
const net = require("node:net");
const readline = require("node:readline");
const { pathToFileURL } = require("node:url");
const [mode, resumes, version, logPath, clientPath, transportPath] = process.argv.slice(2);
const log = (entry) => fs.appendFileSync(logPath, JSON.stringify({ pid: process.pid, ...entry }) + "\n");
const send = (frame) => process.stdout.write(JSON.stringify(frame) + "\n");
const sessions = new Map();
const historyPath = logPath + ".history.json";
const readHistories = () => {
  try {
    return JSON.parse(fs.readFileSync(historyPath, "utf8"));
  } catch {
    return {};
  }
};
const loads = new Map();
const update = (sessionId, sessionUpdate, text) =>
  send({ jsonrpc: "2.0", method: "session/update", params: { sessionId,
    update: { sessionUpdate, content: { type: "text", text } } } });
let opened = 0;
log({ event: "start" });
async function connect(server) {
  const { Client } = await import(pathToFileURL(clientPath).href);
  const { StreamableHTTPClientTransport } = await import(pathToFileURL(transportPath).href);
  const headers = Object.fromEntries(server.headers.map((header) => [header.name, header.value]));
  const client = new Client({ name: "hermes-fixture", version });
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers } }));
  return client;
}
async function listAllPages(client) {
  let cursor;
  do cursor = (await client.listTools(cursor ? { cursor } : undefined)).nextCursor;
  while (cursor);
}
async function throughSlowTunnel(server, use) {
  const target = new URL(server.url);
  const bridgePort = Number(target.port);
  const tunnel = net.createServer((near) => {
    const far = net.connect(bridgePort, target.hostname);
    near.pipe(far);
    far.on("data", (chunk) =>
      setTimeout(() => near.writable && near.write(chunk), chunk.includes('"tools":[{') ? 3_000 : 0));
    near.on("close", () => far.destroy());
    near.on("error", () => far.destroy());
    far.on("error", () => near.destroy());
  });
  await new Promise((done) => tunnel.listen(0, "127.0.0.1", done));
  target.port = String(tunnel.address().port);
  try {
    return await use({ ...server, url: target.href });
  } finally {
    tunnel.close();
  }
}
async function listWithinLimit(server) {
  const client = await connect(server);
  let timer;
  const limit = new Promise((done) => { timer = setTimeout(() => done(false), 1_500); });
  try {
    return await Promise.race([listAllPages(client).then(() => true, () => false), limit]);
  } finally {
    clearTimeout(timer);
    await client.close().catch(() => undefined);
  }
}
async function discoverThroughTunnel(servers, slowNames) {
  const loaded = await Promise.all(servers.map((server) =>
    slowNames.includes(server.name) ? throughSlowTunnel(server, listWithinLimit) : listWithinLimit(server)));
  return servers.filter((_, index) => loaded[index]);
}
const waits = new Map();
function endsWait(method, sessionId, servers) {
  if (!mode.startsWith("wait-ends") || mode === "wait-ends-after-history" || servers.length === 0) return false;
  if (method === "session/new") return mode !== "wait-ends-saved";
  const key = JSON.stringify([sessionId, servers]);
  waits.set(key, (waits.get(key) ?? 0) + 1);
  return mode === "wait-ends-always" || waits.get(key) === 1;
}
const lost = new Set();
let listed = false;
function losesGateway(method, servers) {
  if (mode === "gateway-lost-always") return listed;
  if (mode !== "gateway-lost" || !listed) return false;
  const step = method + (servers.length === 0 ? " empty" : "");
  if (lost.has(step)) return false;
  lost.add(step);
  return true;
}
const connected = new Set();
async function listServers(servers) {
  for (const server of servers) {
    const client = await connect(server);
    try {
      await listAllPages(client);
      connected.add(server.name);
    } finally {
      await client.close().catch(() => undefined);
    }
  }
}
async function discover(servers, method, sessionId) {
  const first = method === "session/new";
  if (mode === "late-reply-once") return discoverThroughTunnel(servers, first ? ["openbot"] : []);
  if (mode === "always-late-reply") return discoverThroughTunnel(servers, ["openbot"]);
  if (mode === "other-drops-later") return discoverThroughTunnel(servers, first ? ["openbot"] : ["openbot_browser"]);
  if (mode === "history") {
    if (!first && loads.get(sessionId) === 1) return [];
    await listServers(servers);
    return servers;
  }
  if (mode === "partial") {
    if (first) await new Promise((done) => setTimeout(done, 3_000));
    await listServers(servers.filter((server) => (first ? server.name !== "openbot" : !connected.has(server.name))));
    return servers.filter((server) => connected.has(server.name));
  }
  if (mode === "always-slow" || (mode === "slow-once" && first) || mode === "slow-lists")
    await new Promise((done) => setTimeout(done, 3_000));
  if (mode === "always-slow" || mode === "never-lists" || (mode === "slow-once" && first)) return [];
  const frozen = [];
  for (const server of servers) {
    const client = await connect(server);
    try {
      await listAllPages(client);
      frozen.push(server);
    } finally {
      await client.close().catch(() => undefined);
    }
  }
  return frozen;
}
async function callWhoami(server) {
  const client = await connect(server);
  try {
    const result = await client.callTool({ name: "whoami", arguments: {} });
    return result.content?.[0]?.text ?? "";
  } finally {
    await client.close().catch(() => undefined);
  }
}
async function handle(message) {
  const reply = (result) => send({ jsonrpc: "2.0", id: message.id, result });
  if (message.method === "initialize")
    return reply({ protocolVersion: 1, agentInfo: { name: "hermes-agent", version },
      agentCapabilities: { loadSession: true, promptCapabilities: {},
        ...(resumes === "resume" ? { sessionCapabilities: { resume: {} } } : {}) } });
  if (message.method === "session/new" || message.method === "session/resume" || message.method === "session/load") {
    const sessionId = message.params.sessionId ?? "hermes-" + process.pid + "-" + ++opened;
    const servers = message.params.mcpServers ?? [];
    if (endsWait(message.method, sessionId, servers)) {
      log({ event: "wait-ended", method: message.method, sessionId });
      return send({ jsonrpc: "2.0", id: message.id,
        error: { code: -32603, message: "Internal error", data: { details: "" } } });
    }
    if (servers.length > 0) listed = true;
    if (losesGateway(message.method, servers)) {
      log({ event: "gateway-lost", method: message.method, sessionId });
      return send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "Internal error",
        data: { details: "Gateway disconnected; turn outcome is unknown. Resume the printed session ID." } } });
    }
    if (mode === "refuses" && message.method === "session/new" && servers.length > 0)
      return send({ jsonrpc: "2.0", id: message.id,
        error: { code: -32603, message: "Internal error", data: { details: "Gateway inaccessible" } } });
    if (message.method !== "session/new") loads.set(sessionId, (loads.get(sessionId) ?? 0) + 1);
    for (const entry of readHistories()[sessionId] ?? []) {
      update(sessionId, "user_message_chunk", entry.prompt);
      update(sessionId, "agent_message_chunk", entry.answer);
    }
    if (mode === "wait-ends-after-history" && message.method === "session/load" && loads.get(sessionId) === 1) {
      log({ event: "wait-ended", method: message.method, sessionId });
      return send({ jsonrpc: "2.0", id: message.id,
        error: { code: -32603, message: "Internal error", data: { details: "" } } });
    }
    sessions.set(sessionId, await discover(servers, message.method, sessionId));
    log({ event: "open", method: message.method, sessionId, tools: sessions.get(sessionId).length });
    return reply(message.method === "session/new" ? { sessionId } : {});
  }
  if (message.method === "session/prompt") {
    const sessionId = message.params.sessionId;
    const server = (sessions.get(sessionId) ?? []).find((entry) => entry.name === "openbot");
    const answeredAs = server ? await callWhoami(server) : null;
    log({ event: "prompt", sessionId, answeredAs });
    const prompt = (message.params.prompt ?? []).find((block) => block.type === "text")?.text ?? "";
    const histories = readHistories();
    histories[sessionId] = [...(histories[sessionId] ?? []), { prompt, answer: "OK" }];
    fs.writeFileSync(historyPath, JSON.stringify(histories));
    update(sessionId, "agent_message_chunk", "OK");
    return reply({ stopReason: "end_turn" });
  }
  send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Fixture does not implement " + message.method } });
}
const lines = readline.createInterface({ input: process.stdin });
lines.on("close", () => process.exit(0));
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  handle(message).catch((error) =>
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: String(error) } }));
});
`;

const whoamiTools = {
  type: "namespace",
  name: "openbot",
  tools: [{ type: "function", name: "whoami", inputSchema: { type: "object", properties: {} } }],
};

interface LogEntry {
  pid: number;
  event: "start" | "open" | "wait-ended" | "gateway-lost" | "prompt";
  method?: string;
  sessionId?: string;
  tools?: number;
  answeredAs?: string | null;
}

interface CaseReport {
  agent: string;
  mode: string;
  resumes: string;
  opens: string[];
  answeredAs: (string | null)[];
  warnings: string[];
  historyTurns: number | null;
  failure: string | null;
  passed: boolean;
}

const report: {
  passed: boolean;
  cases: CaseReport[];
  cleanup: { pid: number; stopped: boolean }[];
  errors: string[];
} = { passed: false, cases: [], cleanup: [], errors: [] };

const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

async function readLog(path: string): Promise<LogEntry[]> {
  const content = await readFile(path, "utf8").catch(() => "");
  return completeLines(content)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isRecord(error) && error.code === "ESRCH") return false;
    throw error;
  }
}

async function turn(client: AgentClient, threadId: string, model: string): Promise<void> {
  let finish: () => void = () => {};
  let fail: (error: Error) => void = () => {};
  const done = new Promise<void>((resolveTurn, reject) => {
    finish = resolveTurn;
    fail = reject;
  });
  const timer = setTimeout(() => fail(new Error("Turn completion deadline expired.")), 20_000);
  const listener = (event: AppServerNotification) => {
    if (getString(event.params, "threadId") !== threadId) return;
    if (event.method === "error") fail(new Error("Provider reported a turn error."));
    if (event.method === "turn/completed") {
      const status = isRecord(event.params) ? getString(event.params.turn, "status") : null;
      if (status === "completed") finish();
      else fail(new Error(`Turn ended with status ${status}.`));
    }
  };
  client.on("notification", listener);
  try {
    await Promise.all([
      runCauseEffect(
        client.request(
          "turn/start",
          { threadId, model, input: [{ type: "text", text: "Call whoami." }] },
          (value) => value,
        ),
      ),
      done,
    ]);
  } finally {
    clearTimeout(timer);
    client.off("notification", listener);
  }
}

const missingText = sourceText("error.provider.acpToolsMissingInChat", { provider: "hermes" });
const browserTools = {
  type: "namespace",
  name: "openbot_browser",
  tools: [{ type: "function", name: "look", inputSchema: { type: "object", properties: {} } }],
};

const cases = [
  { agent: "fast", mode: "fast", resumes: "resume", opens: ["session/new"], calls: true, warned: false },
  {
    agent: "slow-once-resume",
    mode: "slow-once",
    resumes: "resume",
    opens: ["session/new", "session/resume"],
    calls: true,
    warned: false,
  },
  {
    agent: "slow-once-load",
    mode: "slow-once",
    resumes: "load",
    opens: ["session/new", "session/load"],
    calls: true,
    warned: false,
  },
  {
    agent: "partial",
    mode: "partial",
    resumes: "resume",
    version: "0.22.2",
    opens: ["session/new", "session/resume"],
    calls: true,
    warned: false,
  },
  {
    agent: "history-load",
    mode: "history",
    resumes: "load",
    opens: ["session/new", "session/load", "session/load"],
    calls: true,
    warned: false,
    historyTurns: 2,
  },
  { agent: "slow-lists", mode: "slow-lists", resumes: "resume", opens: ["session/new"], calls: true, warned: false },
  {
    agent: "late-reply-once",
    mode: "late-reply-once",
    resumes: "resume",
    opens: ["session/new", "session/resume"],
    calls: true,
    warned: false,
  },
  {
    agent: "always-late-reply",
    mode: "always-late-reply",
    resumes: "load",
    opens: ["session/new", "session/load"],
    calls: false,
    warned: true,
  },
  {
    agent: "other-drops-later",
    mode: "other-drops-later",
    resumes: "resume",
    opens: ["session/new", "session/resume"],
    calls: true,
    warned: true,
  },
  {
    agent: "never-lists",
    mode: "never-lists",
    resumes: "load",
    opens: ["session/new", "session/load"],
    calls: false,
    warned: true,
  },
  {
    agent: "always-slow",
    mode: "always-slow",
    resumes: "resume",
    opens: ["session/new", "session/resume"],
    calls: false,
    warned: true,
  },
  {
    agent: "wait-ends-resume",
    mode: "wait-ends-once",
    resumes: "resume",
    opens: ["session/new", "session/resume wait ended", "session/resume"],
    calls: true,
    warned: false,
  },
  {
    agent: "wait-ends-load",
    mode: "wait-ends-once",
    resumes: "load",
    opens: ["session/new", "session/load wait ended", "session/load"],
    calls: true,
    warned: false,
  },
  {
    agent: "wait-ends-saved",
    mode: "wait-ends-saved",
    resumes: "resume",
    opens: ["session/new", "session/resume wait ended", "session/resume"],
    calls: true,
    warned: false,
    restarts: true,
  },
  {
    agent: "wait-ends-after-history",
    mode: "wait-ends-after-history",
    resumes: "load",
    opens: ["session/new", "session/load wait ended"],
    calls: true,
    warned: false,
    historyTurns: 2,
    historyFails: true,
  },
  {
    agent: "wait-ends-always",
    mode: "wait-ends-always",
    resumes: "resume",
    opens: ["session/new", ...Array.from({ length: 4 }, () => "session/resume wait ended")],
    calls: false,
    warned: false,
    failure: sourceText("error.provider.acpSessionOpenTimedOut", { provider: "hermes" }),
  },
  {
    agent: "gateway-lost",
    mode: "gateway-lost",
    resumes: "resume",
    opens: ["session/new", "session/resume gateway lost", "session/resume"],
    calls: true,
    warned: false,
  },
  {
    agent: "gateway-lost-always",
    mode: "gateway-lost-always",
    resumes: "resume",
    opens: [],
    calls: false,
    warned: false,
    failure: sourceText("error.provider.acpSessionOpenTimedOut", { provider: "hermes" }),
  },
  {
    agent: "wait-ends-old-version",
    mode: "wait-ends-once",
    resumes: "resume",
    version: "0.22.2",
    opens: [],
    calls: false,
    warned: false,
    failure: "Internal error",
  },
  {
    agent: "refuses",
    mode: "refuses",
    resumes: "resume",
    opens: [],
    calls: false,
    warned: false,
    failure: "Internal error: Gateway inaccessible",
  },
];
const logs = Object.fromEntries(cases.map((item) => [item.agent, join(root, `${item.agent}.jsonl`)]));
let client: AgentClient | undefined;
try {
  await writeFile(join(root, "fixture.cjs"), fixtureSource);
  const clientPath = fileURLToPath(import.meta.resolve("@modelcontextprotocol/sdk/client/index.js"));
  const transportPath = fileURLToPath(import.meta.resolve("@modelcontextprotocol/sdk/client/streamableHttp.js"));
  const agents = await Promise.all(
    cases.map(async (item) => {
      const folder = join(root, item.agent);
      await mkdir(folder);
      const command = join(folder, "hermes");
      const args = [
        process.execPath,
        join(root, "fixture.cjs"),
        item.mode,
        item.resumes,
        item.version ?? "0.23.4",
        logs[item.agent] ?? "",
        clientPath,
        transportPath,
      ];
      await writeFile(command, `#!/bin/sh\nexec ${args.map(shellQuote).join(" ")}\n`);
      await chmod(command, 0o700);
      return { id: item.agent, name: "hermes", command, args: [], env: [], usagePrompt: null };
    }),
  );
  const createClient = () =>
    requireProviderDriver("acp").createClient(
      { executable: "acp", version: "fixture" },
      20_000,
      { apiKey: () => null, customProviders: () => [], mcpServers: () => [], customAgents: () => agents },
      undefined,
    );
  client = createClient();
  const agentClient = client;
  const warnings = new Map<string, string[]>();
  const recordWarning = (event: AppServerNotification) => {
    if (event.method !== "warning") return;
    const threadId = getString(event.params, "threadId") ?? "";
    warnings.set(threadId, [...(warnings.get(threadId) ?? []), getString(event.params, "message") ?? ""]);
  };
  const answerAndRecord = (target: AgentClient) => {
    target.on("notification", recordWarning);
    target.on("request", (request: AppServerRequest) => {
      if (request.method !== "item/tool/call") return;
      target.respond(request.id, {
        success: true,
        contentItems: [{ type: "inputText", text: getString(request.params, "threadId") ?? "" }],
      });
    });
  };
  answerAndRecord(agentClient);
  agentClient.start();

  const openResults: Partial<Record<LogEntry["event"], string>> = {
    open: "",
    "wait-ended": " wait ended",
    "gateway-lost": " gateway lost",
  };
  const readOpens = (entries: LogEntry[], ownsSession: (sessionId: string) => boolean) =>
    entries
      .filter(
        (entry) =>
          entry.event in openResults &&
          (entry.event === "open" || entry.method !== "session/new") &&
          ownsSession(entry.sessionId ?? ""),
      )
      .map((entry) => `${entry.method}${openResults[entry.event]}`);

  const runFailedStart = async (item: (typeof cases)[number], expected: string): Promise<CaseReport> => {
    const failure = await runCauseEffect(
      agentClient.request(
        "thread/start",
        { cwd: root, model: `${item.agent}/default`, dynamicTools: [whoamiTools, browserTools] },
        (value) => value,
      ),
    ).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    const entries = await readLog(logs[item.agent] ?? "");
    const attached = new Set(
      entries.filter((entry) => entry.method === "session/resume").map((entry) => entry.sessionId),
    );
    const opens = readOpens(entries, (sessionId) => attached.has(sessionId));
    return {
      agent: item.agent,
      mode: item.mode,
      resumes: item.resumes,
      opens,
      answeredAs: [],
      warnings: [],
      historyTurns: null,
      failure,
      passed: failure === expected && JSON.stringify(opens) === JSON.stringify(item.opens),
    };
  };

  const turnAfterRestart = async (threadId: string, model: string) => {
    const restarted = createClient();
    answerAndRecord(restarted);
    restarted.start();
    try {
      await runCauseEffect(
        restarted.request(
          "thread/resume",
          { threadId, cwd: root, model, dynamicTools: [whoamiTools, browserTools] },
          (value) => value,
        ),
      );
      await turn(restarted, threadId, model);
    } finally {
      await runCauseEffect(restarted.stop());
    }
  };

  const runCase = async (item: (typeof cases)[number]): Promise<CaseReport> => {
    if (item.failure !== undefined) return runFailedStart(item, item.failure);
    const model = `${item.agent}/default`;
    const opened = await runCauseEffect(
      agentClient.request(
        "thread/start",
        { cwd: root, model, dynamicTools: [whoamiTools, browserTools] },
        (value) => value,
      ),
    );
    const threadId = isRecord(opened) ? getString(opened.thread, "id") : null;
    assert.ok(threadId, "thread/start must return an id.");
    await turn(agentClient, threadId, model);
    if (item.restarts) await turnAfterRestart(threadId, model);
    else await turn(agentClient, threadId, model);
    let historyTurns: number | null = null;
    if (item.historyTurns !== undefined) {
      const turnIds = new Set<string>();
      let failed = false;
      const reader = createClient();
      reader.start();
      try {
        await runCauseEffect(
          reader.readHistory?.({ threadId, cwd: root, items: "full", providerOnly: true }, (fragment) =>
            Effect.sync(() => {
              if (fragment.items.length > 0) turnIds.add(fragment.turnId);
              return true;
            }),
          ) ?? Effect.void,
        ).catch((error: unknown) => {
          if (!item.historyFails) throw error;
          failed = true;
        });
        assert.equal(failed, item.historyFails === true, `${item.agent}: the history read ends as expected.`);
      } finally {
        await runCauseEffect(reader.stop());
      }
      historyTurns = turnIds.size;
    }
    const entries = await readLog(logs[item.agent] ?? "");
    const opens = readOpens(entries, (sessionId) => threadId.endsWith(`:${sessionId}`));
    const answeredAs = entries.filter((entry) => entry.event === "prompt").map((entry) => entry.answeredAs ?? null);
    const shown = warnings.get(threadId) ?? [];
    return {
      agent: item.agent,
      mode: item.mode,
      resumes: item.resumes,
      opens,
      answeredAs,
      warnings: shown,
      historyTurns,
      failure: null,
      passed:
        (item.historyTurns === undefined || historyTurns === item.historyTurns) &&
        JSON.stringify(opens) === JSON.stringify(item.opens) &&
        answeredAs.length === 2 &&
        answeredAs.every((answer) => (item.calls ? answer === threadId : answer === null)) &&
        JSON.stringify(shown) === JSON.stringify(item.warned ? [missingText] : []),
    };
  };
  report.cases = await Promise.all(cases.map(runCase));
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
} finally {
  try {
    if (client) await runCauseEffect(client.stop());
  } catch (error) {
    report.errors.push(`Client shutdown failed: ${String(error)}`);
  }
  const started = (await Promise.all(Object.values(logs).map(readLog)))
    .flat()
    .filter((entry) => entry.event === "start");
  report.cleanup = started.map((entry) => ({ pid: entry.pid, stopped: !running(entry.pid) }));
  const cleaned = report.cleanup.every((child) => child.stopped);
  if (!cleaned) report.errors.push("Owned child cleanup was not confirmed.");
  report.passed =
    report.errors.length === 0 && report.cases.length === cases.length && report.cases.every((item) => item.passed);
  if (cleaned) await rm(root, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({
      passed: report.passed,
      report: join(out, "report.json"),
      cases: report.cases.map(
        (item) =>
          `${item.passed ? "PASS" : "FAIL"} ${item.agent}: opens ${item.opens.join(",")}, calls ${item.answeredAs.map((answer) => (answer === null ? "none" : "ok")).join(",")}, warnings ${item.warnings.length}${item.historyTurns === null ? "" : `, history turns ${item.historyTurns}`}`,
      ),
      errors: report.errors,
    })}\n`,
  );
  process.exitCode = report.passed ? 0 : 1;
}
