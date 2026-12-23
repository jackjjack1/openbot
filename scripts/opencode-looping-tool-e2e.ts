import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { visibleDynamicTools } from "../src/backend/agent/tool-catalog";
import type { AgentClient } from "../src/backend/agent-client";
import { resolveOpencodeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { McpServerDrop } from "../src/backend/mcp-provider-shapes";
import { hasSchemaLoop } from "../src/backend/mcp-schema-loops";
import { getArray, getRecord, getString } from "../src/backend/protocol";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import { runTurn, stopClients, type TurnResult, waitForProvider, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-looping-tool-e2e");
const MODEL = "opencode-go/deepseek-v4.1-flash";
const REFUSAL = "Recursive JSON schemas are not currently supported";
const CASES = ["app", "slow-app", "stop", "app-accepted", "own-config"] as const;
const TURN_MS = 100_000;
const FIRST = "First question of the user.";
const SECOND = "Second question of the user.";
const THIRD = "Third question of the user.";
const SLOW_APP_MS = 12_000;

type Case = (typeof CASES)[number];

interface ModelRequest {
  readonly tools: string[];
  readonly looping: string[];
  readonly refused: boolean;
  readonly firstSent: number;
}

interface Report {
  passed: boolean;
  case: Case;
  openCodeVersion: string;
  turns: TurnResult[];
  requests: ModelRequest[];
  drops: McpServerDrop[];
  error?: string;
}

const appSource = (tool: string, inputSchema: unknown, delayMs: number) => `const send = (entry) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...entry }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") return send({ id: message.id, result: {
    protocolVersion: message.params.protocolVersion, capabilities: { tools: {} },
    serverInfo: { name: "e2e", version: "1" } } });
  if (message.method === "tools/list") return setTimeout(() => send({ id: message.id, result: { tools: [
    { name: ${JSON.stringify(tool)}, description: "Test tool.", inputSchema: ${JSON.stringify(inputSchema)} }] } }), ${delayMs});
  if (message.id !== undefined) send({ id: message.id, error: { code: -32601, message: "unsupported" } });
});
`;

const LOOPING_SCHEMA = {
  type: "object",
  properties: { expression: { $ref: "#/$defs/Node" } },
  $defs: {
    Node: { anyOf: [{ type: "string" }, { $ref: "#/$defs/Add" }] },
    Add: { type: "object", properties: { left: { $ref: "#/$defs/Node" }, right: { $ref: "#/$defs/Node" } } },
  },
};

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

async function runCase(name: Case): Promise<Report> {
  const root = await mkdtemp(join(tmpdir(), `openbot-opencode-looping-${name}-`));
  const workspace = join(root, "workspace");
  const bundledExecutable = process.env.OPENCODE_CLI;
  const seed = process.env.OPENCODE_SEED;
  for (const variable of Object.keys(process.env))
    if (/^OPENCODE_|_API_KEY$/u.test(variable)) delete process.env[variable];
  for (const [variable, folder] of [
    ["HOME", "home"],
    ["XDG_CONFIG_HOME", "config"],
    ["XDG_DATA_HOME", "data"],
    ["XDG_STATE_HOME", "state"],
    ["XDG_CACHE_HOME", "cache"],
  ] as const) {
    process.env[variable] = join(root, folder);
    await mkdir(join(root, folder), { recursive: true });
    if (seed) await cp(join(seed, folder), join(root, folder), { recursive: true });
  }
  await mkdir(workspace);
  await mkdir(join(root, "config", "opencode"), { recursive: true });

  const report: Report = { passed: false, case: name, openCodeVersion: "", turns: [], requests: [], drops: [] };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
      const tools = getArray(body, "tools").map((tool) => getRecord(tool, "function"));
      const looping = tools.filter((tool) => hasSchemaLoop(getRecord(tool, "parameters")));
      const refused = name !== "app-accepted" && looping.length > 0;
      report.requests.push({
        tools: tools.map((tool) => getString(tool, "name") ?? ""),
        looping: looping.map((tool) => getString(tool, "name") ?? ""),
        refused,
        firstSent: count(JSON.stringify(getArray(body, "messages")), FIRST),
      });
      if (refused) {
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: REFUSAL, type: "invalid_request_error", code: null } }));
        return;
      }
      const chunk = (delta: { role?: string; content?: string }, finish: string | null) =>
        `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model: "e2e", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`${chunk({ role: "assistant", content: "OK" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const address = server.address();
  assert.ok(address && typeof address !== "string", "The fake model has a port.");

  const app = async (id: string, inputSchema: unknown, delayMs = 0): Promise<McpServerConfig> => {
    const file = join(root, `${id}.cjs`);
    await writeFile(file, appSource(`${id}_tool`, inputSchema, delayMs));
    return {
      id,
      name: id,
      transport: "stdio",
      enabled: true,
      command: process.execPath,
      args: [file],
      env: [],
      envPassthrough: [],
      workingDirectory: "",
      url: "",
      headers: [],
    };
  };
  const looper = await app("looper", LOOPING_SCHEMA, name === "slow-app" ? SLOW_APP_MS : 0);
  const plain = await app("plain", { type: "object", properties: { query: { type: "string" } } });
  const own = { type: "local", command: [looper.command, ...looper.args] };
  const clients: AgentClient[] = [];
  try {
    const cli = await runCauseEffect(resolveOpencodeCli({ bundledExecutable }));
    report.openCodeVersion = cli.version;
    const firstMajor = cli.version.startsWith("1.");
    const repeats = name === "app" || name === "slow-app" || name === "stop";
    await writeFile(
      join(root, "config", "opencode", "opencode.json"),
      JSON.stringify({
        provider: { "opencode-go": { options: { baseURL: `http://127.0.0.1:${address.port}/v1` } } },
        ...(name !== "own-config"
          ? {}
          : { mcp: firstMajor ? { looper: own } : { servers: { looper: { ...own, codemode: false } } } }),
      }),
    );
    const open = () => {
      const client = requireProviderDriver("opencode").createClient(cli, 60_000, {
        ...NO_PROVIDER_CREDENTIALS,
        apiKey: (provider) => (provider === "opencode" ? "e2e-key" : null),
        mcpServers: () => (name === "own-config" ? [plain] : [looper, plain]),
        reportMcpDrops: (_provider, drops) => report.drops.push(...drops),
        providerStateDirectory: join(root, "provider-state"),
      });
      clients.push(client);
      client.start();
      return client;
    };
    const chat = { cwd: workspace, model: MODEL, dynamicTools: visibleDynamicTools("opencode") };
    const client = open();
    const started = await runCauseEffect(client.request("thread/start", chat, (value) => value));
    const thread = getString(getRecord(started, "thread"), "id");
    assert.ok(thread, "OpenCode starts a chat.");
    if (name === "stop")
      client.on("notification", ({ method, params }) => {
        if (method !== "turn/started" || report.turns.length > 0) return;
        const turnId = getString(getRecord(params, "turn"), "id");
        void waitForProvider("the refusal", () => report.requests.some((request) => request.refused), TURN_MS).then(
          () => runCauseEffect(client.request("turn/interrupt", { threadId: thread, turnId }, (value) => value)),
        );
      });
    report.turns.push(await runTurn(client, thread, { text: FIRST, timeoutMs: TURN_MS }));
    if (repeats) report.turns.push(await runTurn(client, thread, { text: SECOND, timeoutMs: TURN_MS }));
    if (name === "app") {
      await runCauseEffect(client.stop());
      const reopened = open();
      await runCauseEffect(reopened.request("thread/resume", { ...chat, threadId: thread }, (value) => value));
      report.turns.push(await runTurn(reopened, thread, { text: THIRD, timeoutMs: TURN_MS }));
    }

    const [first, second, third] = report.turns;
    const refusals = report.requests.filter((request) => request.refused).length;
    if (name === "own-config") {
      assert.equal(refusals, 1, "A server that OpenBot does not own causes no second try.");
      assert.equal(first?.error, sourceText("error.provider.opencodeToolFormatRefused"), "The chat says what to do.");
      assert.deepEqual(report.drops, [], "OpenBot reports no app of its own.");
    } else if (name === "app-accepted" || !firstMajor) {
      assert.deepEqual([first?.reply, first?.error, refusals], ["OK", null, 0], "The model answers at once.");
      assert.deepEqual(report.drops, [], "The agent keeps its app.");
    } else {
      const alert = sourceText("error.backend.mcpServerToolFormatRefusedByModel", {
        name: "looper",
        tool: "looper_tool",
      });
      if (name === "stop") assert.equal(first?.status, "interrupted", "Stop ends the turn during the recovery.");
      else assert.deepEqual([first?.reply, first?.error], ["OK", null], "The agent answers the refused message.");
      assert.deepEqual([second?.reply, second?.error], ["OK", null], "The next message works in the same chat.");
      const after = report.requests.filter((request) => !request.refused && request.tools.length > 0);
      for (const request of after) {
        assert.equal(request.firstSent, 1, "The message of the user is in the chat one time.");
        assert.ok(request.tools.includes("plain_plain_tool"), "The other app stays.");
        assert.ok(request.tools.includes("openbot_ask_user"), "OpenBot's own tools stay.");
        assert.ok(!request.tools.some((tool) => tool.startsWith("looper_")), "The looping app is left out.");
      }
      if (name === "app") {
        assert.deepEqual([third?.reply, third?.error], ["OK", null], "A chat that opens again also recovers.");
        assert.equal(refusals, 2, "The model refuses one request each time the chat opens.");
      } else if (name === "slow-app") assert.equal(refusals, 1, "Only the first request has the looping tool.");
      assert.deepEqual(
        report.drops.map((drop) => [drop.name, drop.detail]),
        Array.from({ length: name === "stop" ? 1 : refusals }, () => ["looper", alert]),
        "Each recovery names the app and the tool.",
      );
    }
    report.passed = true;
  } catch (error) {
    report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  } finally {
    await stopClients(clients);
    if (bundledExecutable && report.openCodeVersion.startsWith("2."))
      await promisify(execFile)(bundledExecutable, ["service", "stop"]).catch(() => undefined);
    server.close();
    server.closeAllConnections();
    await rm(root, { recursive: true, force: true });
  }
  return report;
}

const selected = CASES.find((name) => name === process.argv[2]);
if (!selected) throw new Error(`Select a case: ${CASES.join(", ")}.`);
const report = await runCase(selected);
process.stdout.write(await writeProviderReport(OUT, report, `${selected}-${report.openCodeVersion}.json`));
process.exit(report.passed ? 0 : 1);
