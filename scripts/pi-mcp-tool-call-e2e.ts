import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type McpServerConfig } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { CustomProviderConfig } from "../src/backend/opencode-config";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pi-mcp-tool-call-e2e");
const NL = String.fromCharCode(10);
const PROVIDER = "pi";
const root = await mkdtemp(join(tmpdir(), "openbot-pi-mcp-tool-call-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const piDirectory = join(root, "pi-agent");
mkdirSync(home, { recursive: true });
mkdirSync(piDirectory, { recursive: true });
writeFileSync(join(piDirectory, "settings.json"), "{}");
writeFileSync(join(piDirectory, "auth.json"), "{}");
process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = piDirectory;
if (process.env.PI_CLI) process.env.OPENBOT_PI_PATH = process.env.PI_CLI;

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { McpServerStore } = await import("../src/backend/mcp-server-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { piMcpServerName } = await import("../src/backend/pi-mcp-names");
const { requireProviderDriver } = await import("../src/backend/provider-drivers");

const REMOTE = `mcp__${piMcpServerName("external", "Cloud Flare")}__`;
const LOCAL = `mcp__${piMcpServerName("external", "notes")}__`;
const HUB_SERVER = piMcpServerName("external", "hub");
const HUB = `mcp__${HUB_SERVER}__`;
const LONG_TOOL = "calendar_create_detailed_event_with_attendees";
const LONG_TOOL_IN_PI = `${`${HUB}${LONG_TOOL}`.slice(0, 55)}_${createHash("sha256").update(`${HUB_SERVER}\0${LONG_TOOL}`).digest("hex").slice(0, 8)}`;
const OPENBOT = `mcp__${piMcpServerName("local", "openbot")}__`;

type ToolArguments = Record<string, string | string[] | Record<string, string>>;
interface Case {
  tool: "tool_call" | "tool_describe" | "tool_search";
  input: ToolArguments;
  loads: string[];
}

const CASES: Record<string, Case> = {
  "server-name": {
    tool: "tool_call",
    input: { name: "Cloud_Flare.whoami", arguments: {} },
    loads: [`${REMOTE}whoami`],
  },
  "mcp-name": {
    tool: "tool_call",
    input: { name: `${REMOTE}execute-read`, arguments: {} },
    loads: [`${REMOTE}execute_read`],
  },
  "native-search-name": {
    tool: "tool_call",
    input: { name: "tool_search", arguments: { query: "cloud flare" } },
    loads: [`${REMOTE}whoami`, `${REMOTE}execute_read`],
  },
  describe: { tool: "tool_describe", input: { names: ["Cloud Flare.whoami"] }, loads: [`${REMOTE}whoami`] },
  search: {
    tool: "tool_search",
    input: { query: "cloud flare whoami" },
    loads: [`${REMOTE}whoami`],
  },
  "search-by-id": { tool: "tool_search", input: { query: LOCAL }, loads: [`${LOCAL}read_note`] },
  "local-server": {
    tool: "tool_call",
    input: { name: "notes.read_note", arguments: {} },
    loads: [`${LOCAL}read_note`],
  },
  "long-name": { tool: "tool_call", input: { name: `hub.${LONG_TOOL}`, arguments: {} }, loads: [LONG_TOOL_IN_PI] },
  "mcp-prefix": { tool: "tool_call", input: { name: "hub.mcp-find", arguments: {} }, loads: [`${HUB}mcp_find`] },
  "large-server": {
    tool: "tool_search",
    input: { query: "hub create issue" },
    loads: [`${HUB}create_issue`, LONG_TOOL_IN_PI, ...[0, 1, 2, 3, 4, 5].map((index) => `${HUB}report_${index}`)],
  },
  "refused-schema": { tool: "tool_call", input: { name: "Cloud_Flare.bad_schema", arguments: {} }, loads: [] },
  "unknown-server": { tool: "tool_call", input: { name: "other.whoami", arguments: {} }, loads: [] },
  "openbot-search": { tool: "tool_search", input: { query: "send message to a teammate" }, loads: [] },
  "openbot-call": { tool: "tool_call", input: { name: "openbot.list_mcp_servers", arguments: {} }, loads: [] },
};

interface CaseReport {
  loaded: string[];
  result: string;
  answer: string | null;
}

const report: { piVersion?: string; cases: Record<string, CaseReport>; passed: boolean; error?: string } = {
  cases: {},
  passed: false,
};

const tool = (name: string, properties: Record<string, { type: string }> = {}) => ({
  name,
  description: `Runs ${name}.`,
  inputSchema: { type: "object", properties },
});
const MANY_TOOLS = [
  ...Array.from({ length: 10 }, (_, index) => ({
    ...tool(`report_${index}`),
    description: "Many hub reports about an issue, an issue and an issue of the hub.",
  })),
  tool("create_issue"),
  tool(LONG_TOOL),
  tool("mcp-find"),
];
const REMOTE_TOOLS = [tool("whoami"), tool("execute-read"), tool("bad_schema", { "$bad<name": { type: "string" } })];

const LOCAL_SERVER = `
const readline = require("node:readline");
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + String.fromCharCode(10));
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (method === "initialize")
    setTimeout(send, 2_000, { id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "notes", version: "1" } } });
  else if (method === "tools/list") send({ id, result: { tools: [${JSON.stringify(tool("read_note"))}] } });
  else if (method === "tools/call") send({ id, result: { content: [{ type: "text", text: "ran " + params.name }] } });
  else send({ id, result: {} });
});
`;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const part of request) chunks.push(Buffer.from(part));
  return Buffer.concat(chunks).toString("utf8");
}

const mcpServer = createServer((request, response) => {
  void (async () => {
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const message = JSON.parse(await readBody(request));
    if (message.id === undefined) {
      response.writeHead(202).end();
      return;
    }
    const result =
      message.method === "initialize"
        ? {
            protocolVersion: message.params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "remote", version: "1" },
          }
        : message.method === "tools/list"
          ? { tools: request.url === "/hub" ? MANY_TOOLS : REMOTE_TOOLS }
          : message.method === "tools/call"
            ? { content: [{ type: "text", text: `ran ${message.params.name}` }] }
            : {};
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  })();
});

interface ChatMessage {
  role?: string;
  content?: string | Array<{ text?: string }>;
}
interface Delta {
  role?: "assistant";
  content?: string;
  tool_calls?: Array<{ index: number; id: string; type: "function"; function: { name: string; arguments: string } }>;
}
interface ChatRequest {
  tools?: Array<{ function?: { name?: string } }>;
  messages?: ChatMessage[];
}

const messageText = ({ content }: ChatMessage): string =>
  typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join("");

const modelServer = createServer((request, response) => {
  void (async () => {
    const parsed: ChatRequest = JSON.parse((await readBody(request)) || "{}");
    const names = (parsed.tools ?? []).flatMap((entry) => entry.function?.name ?? []);
    const messages = parsed.messages ?? [];
    const caseName = messages.map((message) => /\[case ([a-z-]+)\]/u.exec(messageText(message))?.[1]).find(Boolean);
    const planned = caseName ? CASES[caseName] : undefined;
    const results = messages.filter((message) => message.role === "tool").map(messageText);
    const send = (sent: Delta, finish: string) => {
      const chunk = (delta: Delta, finish_reason: string | null) =>
        `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model: "fake", choices: [{ index: 0, delta, finish_reason }] })}${NL}${NL}`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`${chunk(sent, null)}${chunk({}, finish)}data: [DONE]${NL}${NL}`);
    };
    const call = (name: string, input: ToolArguments) =>
      send(
        {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: `call_${results.length}`,
              type: "function",
              function: { name, arguments: JSON.stringify(input) },
            },
          ],
        },
        "tool_calls",
      );
    if (!planned || !caseName || names.length === 0) {
      send({ role: "assistant", content: "done" }, "stop");
      return;
    }
    if (results.length === 0) {
      call(`${OPENBOT}${planned.tool}`, planned.input);
      return;
    }
    const loaded = names.filter((name) => [REMOTE, LOCAL, HUB].some((prefix) => name.startsWith(prefix)));
    report.cases[caseName] = { loaded, result: results[0] ?? "", answer: results[1] ?? null };
    const [first] = loaded;
    if (first && results.length === 1) call(first, {});
    else send({ role: "assistant", content: "done" }, "stop");
  })();
});

const listen = (server: ReturnType<typeof createServer>) =>
  new Promise<number>((ready) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      ready(typeof address === "object" && address ? address.port : 0);
    }),
  );
const mcpPort = await listen(mcpServer);
const modelPort = await listen(modelServer);

const endpoint: CustomProviderConfig = {
  id: "probe",
  name: "Probe",
  baseUrl: `http://127.0.0.1:${modelPort}/v1`,
  apiKey: "sk-e2e",
  headers: [],
  models: [{ id: "fake", name: "Fake", contextWindow: 200_000 }],
  harness: "pi",
};
const mcpRow = (name: string, connection: Partial<McpServerConfig>): McpServerConfig => ({
  id: "",
  name,
  transport: "http",
  enabled: true,
  command: "",
  args: [],
  env: [],
  envPassthrough: [],
  workingDirectory: "",
  url: "",
  headers: [],
  ...connection,
});

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: PROVIDER,
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== PROVIDER),
  clientFactory: (_provider, cli) => {
    report.piVersion = cli.version ?? "unknown";
    return requireProviderDriver(PROVIDER).createClient(cli, 60_000, {
      apiKey: () => null,
      customProviders: () => [endpoint],
      mcpServers: (agentId) => agents.enabledMcpServers(agentId),
      providerStateDirectory: join(root, "state"),
    });
  },
  cacheExpiryCompaction: () => false,
});

async function settled(agentId: string, caseName: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  const working = () =>
    agents.listQueue(agentId).deliveries.some(({ status }) => ["queued", "starting", "running"].includes(status));
  while (!report.cases[caseName] || working()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for the case "${caseName}".`);
    await new Promise((ready) => setTimeout(ready, 50));
  }
}

try {
  await runCauseEffect(agents.initialize());
  const servers = new McpServerStore(store.database);
  const localServer = join(root, "notes-server.cjs");
  writeFileSync(localServer, LOCAL_SERVER);
  servers.save(mcpRow("Cloud Flare", { url: `http://127.0.0.1:${mcpPort}/mcp` }));
  servers.save(mcpRow("hub", { url: `http://127.0.0.1:${mcpPort}/hub` }));
  servers.save(mcpRow("notes", { transport: "stdio", command: process.execPath, args: [localServer] }));

  await Promise.all(
    Object.keys(CASES).map(async (caseName) => {
      const agent = await runCauseEffect(
        agents.createAgent({
          name: caseName,
          description: "Checks how a Pi agent reaches the tools of the user's MCP servers.",
          avatarSeed: caseName,
          avatarHue: null,
          initialMessage: `Use the tool. [case ${caseName}]`,
          provider: PROVIDER,
          model: "probe/fake",
        }),
      );
      await settled(agent.id, caseName);
    }),
  );

  for (const [caseName, { tool: openBotTool, loads }] of Object.entries(CASES)) {
    const found = report.cases[caseName];
    assert.ok(found, `${caseName}: the case did not run.`);
    assert.deepEqual([...found.loaded].sort(), [...loads].sort(), `${caseName}: wrong tools are loaded.`);
    for (const name of loads) assert.ok(found.result.includes(name), `${caseName}: the result does not name ${name}.`);
    if (loads.length > 0) assert.match(found.answer ?? "", /^ran /u, `${caseName}: the loaded tool did not run.`);
    if (openBotTool === "tool_call" && loads.length > 0)
      assert.doesNotMatch(found.result, /found no tool/u, `${caseName}: the result still refuses the tool.`);
  }
  for (const caseName of ["refused-schema", "unknown-server"])
    assert.match(report.cases[caseName]?.result ?? "", /found no tool with this name/u, `${caseName}: not refused.`);
  assert.match(report.cases["openbot-call"]?.result ?? "", /Cloud Flare/u, "An OpenBot tool keeps its own result.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mcpServer.close();
  modelServer.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}${NL}`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}${NL}`);
}
