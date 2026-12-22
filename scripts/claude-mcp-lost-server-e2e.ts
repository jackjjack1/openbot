import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { ClaudeAgentClient } from "../src/backend/claude-client";
import { type ClaudeCliInfo, resolveClaudeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, getRecord, getString, isRecord } from "../src/backend/protocol";
import { makeGitWorkspace, observedQuery, removeRun } from "./claude-agent-harness";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-mcp-lost-server-e2e");
const MODEL = "claude-haiku-5-5";
const CONNECT_LIMIT_MS = 5_000;
const DEADLINE_MS = 30_000;
const MODEL_DELAY_MS = 500;
const ANSWER = "PONG-11541";
const LOST = /timed out connecting|is not connected/u;

const SERVER_SOURCE = `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
const folder = process.argv[2];
const [behavior, count] = readFileSync(folder + "/next-starts", "utf8").trim().split(":");
appendFileSync(folder + "/starts", behavior + " " + process.pid + "\\n");
if (count === "1") writeFileSync(folder + "/next-starts", "answer");
else if (count) writeFileSync(folder + "/next-starts", behavior + ":" + (Number(count) - 1));
if (behavior === "exit") process.exit(1);
const lines = createInterface({ input: process.stdin });
lines.on("close", () => process.exit(0));
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (behavior !== "answer" || message.id === undefined) return;
  const results = {
    initialize: {
      protocolVersion: message.params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "lost", version: "1.0.0" },
    },
    "tools/list": { tools: [{ name: "ping", description: "Answers.", inputSchema: { type: "object" } }] },
    "tools/call": { content: [{ type: "text", text: "${ANSWER}" }] },
  };
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: results[message.method] ?? {} }) + "\\n");
});
`;

interface Scenario {
  server: string;
  tool: string;
  startsAfterCrash: string;
  passes: (report: ScenarioReport) => boolean;
}

interface ScenarioReport {
  results: string[][];
  reconnects: number;
  starts: string[];
  processesLeft: number;
}

const answered = (results: string[] | undefined) => results?.at(-1)?.includes(ANSWER) === true;

const SCENARIOS: Scenario[] = [
  {
    server: "hangs once",
    tool: "mcp__hangs_once__ping",
    startsAfterCrash: "hang:1",
    passes: ({ results, reconnects }) =>
      reconnects === 1 && LOST.test(results[1]?.[0] ?? "") && answered(results[1]) && answered(results[2]),
  },
  {
    server: "exits",
    tool: "mcp__exits__ping",
    startsAfterCrash: "exit:2",
    passes: ({ results, reconnects }) =>
      reconnects === 1 && LOST.test(results[1]?.[0] ?? "") && answered(results[1]) && answered(results[2]),
  },
  {
    server: "stays-down",
    tool: "mcp__stays-down__ping",
    startsAfterCrash: "hang:2",
    passes: ({ results, reconnects }) => reconnects === 2 && !answered(results[1]) && answered(results[2]),
  },
  {
    server: "restarts",
    tool: "mcp__restarts__ping",
    startsAfterCrash: "answer",
    passes: ({ results, reconnects }) => reconnects === 0 && answered(results[1]) && answered(results[2]),
  },
];

interface StreamEvent {
  type: string;
  index?: number;
  message?: { id: string; type: string; role: string; model: string; content: []; stop_reason: null; usage: Usage };
  content_block?: { type: string; id?: string; name?: string; input?: { text?: string }; text?: string };
  delta?: { type?: string; partial_json?: string; text?: string; stop_reason?: string; stop_sequence?: null };
  usage?: Usage;
}

interface Usage {
  input_tokens: number;
  output_tokens: number;
}

const event = (data: StreamEvent) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;

function reply(id: number, tool: string | null) {
  const usage = { input_tokens: 1, output_tokens: 1 };
  return [
    event({
      type: "message_start",
      message: {
        id: `msg_${id}`,
        type: "message",
        role: "assistant",
        model: MODEL,
        content: [],
        stop_reason: null,
        usage,
      },
    }),
    event({
      type: "content_block_start",
      index: 0,
      content_block: tool ? { type: "tool_use", id: `toolu_${id}`, name: tool, input: {} } : { type: "text", text: "" },
    }),
    event({
      type: "content_block_delta",
      index: 0,
      delta: tool ? { type: "input_json_delta", partial_json: "{}" } : { type: "text_delta", text: "Done." },
    }),
    event({ type: "content_block_stop", index: 0 }),
    event({
      type: "message_delta",
      delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null },
      usage,
    }),
    event({ type: "message_stop" }),
  ].join("");
}

function toolResultTexts(message: unknown): string[] {
  if (!isRecord(message) || !Array.isArray(message.content)) return [];
  return message.content
    .filter((block) => isRecord(block) && block.type === "tool_result")
    .map((block) => JSON.stringify(block.content));
}

async function startModel() {
  let replies = 0;
  const results = new Map<string, string[][]>(SCENARIOS.map(({ tool }) => [tool, []]));
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : {};
      replies += 1;
      if (!isRecord(body) || body.stream !== true) {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ input_tokens: 1 }));
        return;
      }
      response.setHeader("content-type", "text/event-stream");
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const tool = /CALL (mcp__[\w-]+__ping)/u.exec(JSON.stringify(messages))?.[1];
      const turns = tool ? results.get(tool) : undefined;
      if (!tool || !turns || !Array.isArray(body.tools) || body.tools.length < 3) {
        response.end(reply(replies, null));
        return;
      }
      const lastMessage = messages.findLast((message) => getString(message, "role") === "user");
      const texts = toolResultTexts(lastMessage);
      if (texts.length === 0) {
        response.end(reply(replies, JSON.stringify(lastMessage).includes(`CALL ${tool}`) ? tool : null));
        return;
      }
      const turn = turns.at(-1) ?? [];
      turn.push(...texts);
      const next = reply(replies, turn.length < 2 && LOST.test(texts[0] ?? "") ? tool : null);
      setTimeout(() => response.end(next), MODEL_DELAY_MS);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The model endpoint has no port.");
  return { url: `http://127.0.0.1:${address.port}`, results, close: () => server.close() };
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(check: () => boolean | Promise<boolean>, what: string) {
  const deadline = Date.now() + DEADLINE_MS;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}.`);
    await Bun.sleep(100);
  }
}

async function runScenario(root: string, cli: ClaudeCliInfo, scenario: Scenario, results: string[][]) {
  const folder = join(root, scenario.tool);
  const workspace = join(folder, "workspace");
  mkdirSync(workspace, { recursive: true });
  await makeGitWorkspace(workspace);
  writeFileSync(join(folder, "server.mjs"), SERVER_SOURCE);
  writeFileSync(join(folder, "next-starts"), "answer");
  const starts = () =>
    readFileSync(join(folder, "starts"), "utf8")
      .trim()
      .split("\n")
      .map((line) => ({ behavior: line.split(" ")[0] ?? "", pid: Number(line.split(" ")[1]) }));
  const server: McpServerConfig = {
    id: scenario.server,
    name: scenario.server,
    transport: "stdio",
    enabled: true,
    command: "node",
    args: [join(folder, "server.mjs"), folder],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: "",
    headers: [],
  };
  const queries: Query[] = [];
  let reconnects = 0;
  const createQuery = observedQuery(() => {});
  const client = new ClaudeAgentClient(
    cli,
    (params) => {
      const query = createQuery(params);
      const reconnect = query.reconnectMcpServer.bind(query);
      query.reconnectMcpServer = (name) => {
        reconnects += 1;
        return reconnect(name);
      };
      queries.push(query);
      return query;
    },
    undefined,
    120_000,
    () => [server],
    undefined,
    undefined,
    undefined,
    join(folder, "state"),
    undefined,
    undefined,
    undefined,
    () => true,
  );
  let completed = 0;
  client.on("notification", (notification: AppServerNotification) => {
    if (notification.method === "turn/completed") completed += 1;
  });
  client.on("request", (request) => client.respond(request.id, { decision: "accept" }));
  client.start();
  try {
    const threadId = await runCauseEffect(
      client.request(
        "thread/start",
        { cwd: workspace, model: MODEL, developerInstructions: "You are Ada." },
        (value) => getString(getRecord(value, "thread"), "id") ?? "",
      ),
    );
    const status = async () =>
      (await queries.at(-1)?.mcpServerStatus())?.find((row) => row.name === scenario.server)?.status;
    const turn = async () => {
      const before = completed;
      results.push([]);
      const input = [{ type: "text", text: `CALL ${scenario.tool}` }];
      await runCauseEffect(client.request("turn/start", { threadId, model: MODEL, input }, () => null));
      await waitUntil(() => completed > before, `a turn of "${scenario.server}"`);
    };
    await waitUntil(async () => (await status()) === "connected", `the start of "${scenario.server}"`);
    await turn();
    const crashed = starts().at(-1)?.pid ?? 0;
    writeFileSync(join(folder, "next-starts"), scenario.startsAfterCrash);
    process.kill(crashed, "SIGKILL");
    await waitUntil(() => !isAlive(crashed), `the crash of "${scenario.server}"`);
    await turn();
    await waitUntil(async () => (await status()) !== "pending", `the reconnect of "${scenario.server}"`);
    await turn();
  } finally {
    await runCauseEffect(client.stop()).catch(() => undefined);
  }
  await waitUntil(() => !starts().some(({ pid }) => isAlive(pid)), `the stop of "${scenario.server}"`).catch(
    () => undefined,
  );
  const report: ScenarioReport = {
    results,
    reconnects,
    starts: starts().map(({ behavior }) => behavior),
    processesLeft: starts().filter(({ pid }) => isAlive(pid)).length,
  };
  return { server: scenario.server, passed: scenario.passes(report) && report.processesLeft === 0, ...report };
}

const cli = await runCauseEffect(resolveClaudeCli());
const root = await realpath(await mkdtemp(join(tmpdir(), "openbot-claude-mcp-lost-server-e2e-")));
const model = await startModel();
for (const name of Object.keys(process.env)) if (/^(?:ANTHROPIC_|CLAUDE)/u.test(name)) delete process.env[name];
const configFolder = join(root, "claude");
mkdirSync(configFolder, { recursive: true });
Object.assign(process.env, {
  HOME: root,
  CLAUDE_CONFIG_DIR: configFolder,
  ANTHROPIC_BASE_URL: model.url,
  ANTHROPIC_API_KEY: "e2e",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  ENABLE_TOOL_SEARCH: "false",
  MCP_TIMEOUT: String(CONNECT_LIMIT_MS),
});
const scenarios = await Promise.all(
  SCENARIOS.map((scenario) =>
    runScenario(root, cli, scenario, model.results.get(scenario.tool) ?? []).catch((cause: unknown) => ({
      server: scenario.server,
      passed: false,
      error: cause instanceof Error ? cause.message : String(cause),
      results: model.results.get(scenario.tool),
    })),
  ),
);
model.close();
await removeRun(root);
const report = { passed: scenarios.every(({ passed }) => passed), cli: cli.version, scenarios };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\nReport: ${join(OUT, "report.json")}\n`);
process.exit(report.passed ? 0 : 1);
