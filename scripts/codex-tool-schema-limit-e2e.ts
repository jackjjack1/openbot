import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  COMPUTER_USE_MCP_SERVER_ID,
  COMPUTER_USE_MCP_SERVER_NAME,
  type McpServerConfig,
} from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { CODE_MODE_MODEL } from "./provider-fakes/codex-code-mode-model";
import {
  completeProviderTurn,
  modelStreamServer,
  readJsonl,
  waitForProvider,
  writeProviderReport,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-tool-schema-limit-e2e");
const NL = String.fromCharCode(10);
const LIMIT = 65_536;
const OPERATIONS = 16;
const LAST_OPERATION = `operation_${OPERATIONS - 1}`;
const DIRECT_MODEL = "direct-model";

const root = await mkdtemp(join(tmpdir(), "openbot-tool-schema-"));
const home = join(root, "home");
const fakeCodex = join(root, "codex");
const fakeLog = join(root, "codex.jsonl");
const fakeRoute = join(root, "route.json");
await mkdir(home, { recursive: true });

const { resolveCodexCli } = await import("../src/backend/cli");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const realCodex = await runCauseEffect(resolveCodexCli());

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;

const { CodexAppServerClient } = await import("../src/backend/app-server-client");
const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { readCodexModelRoute } = await import("../src/backend/agent/codex-model-source");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { codexDirectMcpNamespaces, codexMcpServers, codexThreadMcpServers, usableMcpServers } = await import(
  "../src/backend/mcp-provider-shapes"
);
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { decodeRecordResponse, getRecord, getString } = await import("../src/backend/protocol");
const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

const operation = (index: number) => ({
  type: "object",
  properties: {
    type: { type: "string", const: `operation_${index}` },
    ...Object.fromEntries(
      Array.from({ length: 8 }, (_, field) => [
        `field_${field}`,
        { type: "number", description: "A position or a size on the page." },
      ]),
    ),
  },
  required: ["type"],
  additionalProperties: false,
});

const EDIT_DESIGN = {
  name: "edit_design",
  description: "Edits a design.",
  inputSchema: {
    type: "object",
    properties: {
      transaction_id: { type: "string" },
      operations: { type: "array", items: { anyOf: Array.from({ length: OPERATIONS }, (_, i) => operation(i)) } },
    },
    required: ["transaction_id", "operations"],
  },
};

async function listen(server: Server) {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

const appServer = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  if (request.method !== "POST") return void response.writeHead(405).end();
  const message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (message.id === undefined) return void response.writeHead(202).end();
  const result =
    message.method === "initialize"
      ? {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "designs", version: "1.0.0" },
        }
      : message.method === "tools/list"
        ? { tools: [EDIT_DESIGN] }
        : {};
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
});
const appUrl = `${await listen(appServer)}/mcp`;

function row(name: string, id = `row-${name}`): McpServerConfig {
  return {
    id,
    name,
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: appUrl,
    headers: [],
  };
}

const DESIGNS = row("designs");
const COMPUTER_USE = row(COMPUTER_USE_MCP_SERVER_NAME, COMPUTER_USE_MCP_SERVER_ID);

type SchemaLimits = Record<string, number | null>;

interface ModelView {
  routesToOpenai: boolean;
  limits: SchemaLimits;
  schemaInFirstRequest: boolean;
  declaredOperations: number;
}

async function modelView(
  name: string,
  test: { openaiRoute: boolean; server: McpServerConfig; model: string },
): Promise<ModelView> {
  const codexHome = join(root, name);
  await mkdir(codexHome, { recursive: true });
  const bodies: string[] = [];
  const model = modelStreamServer((body) => {
    bodies.push(body);
    if (test.model === CODE_MODE_MODEL.slug && bodies.length === 1)
      return Object.assign(
        { type: "custom_tool_call", id: "c" },
        { call_id: "c", name: "exec", input: "text(ALL_TOOLS.map((tool) => tool.description).join(' '));" },
      );
    return Object.assign(
      { type: "message", id: "m" },
      { role: "assistant", content: [{ type: "output_text", text: "done" }] },
    );
  });
  const modelUrl = await listen(model);
  const catalog = join(codexHome, "models.json");
  const { tool_mode: _toolMode, use_responses_lite: _lite, ...directModel } = CODE_MODE_MODEL;
  await writeFile(
    catalog,
    JSON.stringify({
      models: [
        { ...CODE_MODE_MODEL, truncation_policy: { mode: "tokens", limit: 100_000 } },
        { ...directModel, slug: DIRECT_MODEL, supports_search_tool: false },
      ],
    }),
  );
  await writeFile(
    join(codexHome, "config.toml"),
    [
      `model_catalog_json = ${JSON.stringify(catalog)}`,
      ...(test.openaiRoute ? [] : ['model_provider = "local"']),
      "[model_providers.local]",
      'name = "local"',
      `base_url = "${modelUrl}/v1"`,
      'env_key = "FAKE_KEY"',
      'wire_api = "responses"',
      "",
    ].join(NL),
  );
  const client = new CodexAppServerClient(realCodex.executable, 30_000, { CODEX_HOME: codexHome, FAKE_KEY: "e2e" });
  client.start();
  try {
    await runCauseEffect(
      client.request(
        "initialize",
        {
          clientInfo: { name: "openbot_e2e", title: "OpenBot E2E", version: "0.0.0" },
          capabilities: { experimentalApi: true },
        },
        decodeRecordResponse,
      ),
    );
    client.notify("initialized");
    const route = await runCauseEffect(readCodexModelRoute(client, 10_000));
    const { servers } = codexMcpServers(await runCauseEffect(usableMcpServers([test.server])));
    const threadServers = codexThreadMcpServers({}, servers, route.routesToOpenai);
    const started = await runCauseEffect(
      client.request(
        "thread/start",
        {
          cwd: codexHome,
          approvalPolicy: "never",
          sandbox: "danger-full-access",
          model: test.model,
          modelProvider: "local",
          config: {
            mcp_servers: threadServers,
            "features.code_mode.direct_only_tool_namespaces": codexDirectMcpNamespaces(servers),
          },
        },
        decodeRecordResponse,
      ),
    );
    const threadId = getString(getRecord(started, "thread"), "id");
    assert(threadId, "thread/start returned no thread ID");
    const input = [{ type: "text", text: "Edit the design." }];
    await completeProviderTurn(client, threadId, input, test.model);
    const [first = "", second = ""] = bodies;
    assert.ok(first.includes("Edit the design."), `${name}: the model got no request`);
    return {
      routesToOpenai: route.routesToOpenai,
      limits: schemaLimits({ ...threadServers }),
      schemaInFirstRequest: first.includes(LAST_OPERATION),
      declaredOperations: new Set(second.match(/operation_\d+/gu)).size,
    };
  } finally {
    await runCauseEffect(client.stop());
    model.closeAllConnections();
    model.close();
  }
}

function schemaLimits(servers: DynamicRecord): SchemaLimits {
  return Object.fromEntries(
    Object.entries(servers).map(([name, server]) => {
      const limit = isDynamicRecord(server) ? server.tool_input_schema_max_bytes : undefined;
      return [name, typeof limit === "number" ? limit : null];
    }),
  );
}

const FAKE_CODEX = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.179.0\\n");
  process.exit(0);
}
let threads = 0;
let turns = 0;
process.stdout.on("error", () => process.exit(0));
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answers = {
  initialize: () => ({}),
  "account/read": () => ({ account: { type: "chatgpt", email: "codex@example.com" } }),
  "account/rateLimits/read": () => ({ rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null }),
  "model/list": () => ({ data: [{ model: "gpt-6-luna", displayName: "GPT-6 Luna" }] }),
  "plugin/list": () => ({ marketplaces: [] }),
  "config/batchWrite": () => ({}),
  "thread/start": () => ({ thread: { id: "thread-" + process.pid + "-" + (++threads), turns: [] } }),
  "thread/resume": ({ threadId }) => ({ thread: { id: threadId, turns: [] } }),
  "thread/name/set": () => ({}),
  "thread/unsubscribe": () => ({ status: "Unsubscribed" }),
  "thread/turns/list": () => ({ data: [], nextCursor: null }),
  "thread/items/list": () => ({ data: [], nextCursor: null }),
  "thread/read": ({ threadId }) => ({ thread: { id: threadId, turns: [] } }),
};
const answer = ({ id, method, params = {} }) => {
  if (method === "config/read") {
    const route = JSON.parse(readFileSync(${JSON.stringify(fakeRoute)}, "utf8"));
    if (route === null && !params.includeLayers) return write({ id, error: { code: -32603, message: "No configuration" } });
    const layer = { name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } };
    return write({ id, result: { config: { ...route, mcp_servers: {} }, layers: [layer] } });
  }
  if (method === "thread/start" || method === "thread/resume")
    appendFileSync(${JSON.stringify(fakeLog)}, JSON.stringify({ method, servers: params.config?.mcp_servers ?? {} }) + "\\n");
  if (method === "turn/start") {
    const turnId = "turn-" + process.pid + "-" + (++turns);
    const { threadId } = params;
    write({ id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
    write({ method: "turn/started", params: { threadId, turn: { id: turnId } } });
    const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
    write({ method: "item/completed", params: { threadId, turnId, item } });
    return write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
  }
  const result = answers[method];
  if (result) return write({ id, result: result(params) });
  return write({ id, error: { code: -32601, message: "Method not found: " + method } });
};
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line) return;
  const message = JSON.parse(line);
  if (message.method && message.id !== undefined) answer(message);
});
`;

interface ThreadRequest {
  method: string;
  servers: DynamicRecord;
}

const threadRequests = () => readJsonl<ThreadRequest>(fakeLog);

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  beginTakeover: unused,
  endTakeover: () => {},
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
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
  toolCanUseTab: () => false,
};

async function sentLimits() {
  await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
  const userData = join(root, "user-data");
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const service = () => {
    const created: InstanceType<typeof AgentService> = new AgentService({
      store,
      mailbox,
      browser,
      preferredProvider: "codex",
      offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
      credentials: { ...NO_PROVIDER_CREDENTIALS, mcpServers: () => created.enabledMcpServers() },
    });
    return created;
  };
  let agents = service();
  const idle = (agentId: string) =>
    waitForProvider("the turn to end", () => {
      const { deliveries } = agents.listQueue(agentId);
      return (
        deliveries.length > 0 &&
        deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status))
      );
    });
  const created = async (name: string, route: DynamicRecord | null) => {
    await writeFile(fakeRoute, JSON.stringify(route));
    const from = (await threadRequests()).length;
    const agent = await runCauseEffect(
      agents.createAgent({
        name,
        description: `${name} edits designs.`,
        avatarSeed: name.toLowerCase(),
        avatarHue: null,
        initialMessage: "Hello.",
      }),
    );
    await idle(agent.id);
    return { id: agent.id, limits: (await threadRequests()).slice(from).map((request) => limitOf(request)) };
  };
  try {
    await writeFile(fakeRoute, JSON.stringify({}));
    await runCauseEffect(agents.initialize());
    await runCauseEffect(agents.saveMcpServer({ config: { ...DESIGNS, id: "" } }));
    const openai = await created("Openai", {});
    const custom = await created("Custom", {
      model_provider: "proxy",
      model_providers: { proxy: { name: "Proxy", base_url: "http://127.0.0.1:1/v1" } },
    });
    const unreadable = await created("Unreadable", null);

    await runCauseEffect(agents.stop());
    await writeFile(fakeRoute, JSON.stringify({}));
    agents = service();
    await runCauseEffect(agents.initialize());
    const from = (await threadRequests()).length;
    await runCauseEffect(agents.sendMessage({ agentId: openai.id, text: "Again." }, { id: "local", name: "Alex" }));
    await waitForProvider("the resumed chat", async () => (await threadRequests()).length > from);
    await idle(openai.id);
    const resumed = (await threadRequests()).slice(from).map((request) => limitOf(request));
    return { openai: openai.limits, custom: custom.limits, unreadable: unreadable.limits, resumed };
  } finally {
    await runCauseEffect(agents.stop());
    database.close();
  }
}

function limitOf({ method, servers }: ThreadRequest) {
  return `${method} ${JSON.stringify(schemaLimits(servers))}`;
}

const report: { passed: boolean; codex: string; views?: DynamicRecord; sent?: DynamicRecord; error?: string } = {
  passed: false,
  codex: realCodex.version,
};
try {
  const [openai, custom, computerUse, sent] = await Promise.all([
    modelView("openai", { openaiRoute: true, server: DESIGNS, model: CODE_MODE_MODEL.slug }),
    modelView("custom", { openaiRoute: false, server: DESIGNS, model: DIRECT_MODEL }),
    modelView("computer-use", { openaiRoute: true, server: COMPUTER_USE, model: CODE_MODE_MODEL.slug }),
    sentLimits(),
  ]);
  report.views = { openai, custom, computerUse };
  report.sent = sent;
  assert.deepEqual(
    openai,
    {
      routesToOpenai: true,
      limits: { openbot_designs: LIMIT },
      schemaInFirstRequest: false,
      declaredOperations: OPERATIONS,
    },
    "A ChatGPT agent sees each operation of the tool, and its first request does not carry the schema.",
  );
  assert.deepEqual(
    custom,
    { routesToOpenai: false, limits: { openbot_designs: null }, schemaInFirstRequest: false, declaredOperations: 0 },
    "A custom endpoint that gets each tool in each request keeps the short schema.",
  );
  assert.deepEqual(
    computerUse,
    {
      routesToOpenai: true,
      limits: { [COMPUTER_USE_MCP_SERVER_NAME]: null },
      schemaInFirstRequest: false,
      declaredOperations: 0,
    },
    "Computer Use is in each request, so it keeps the short schema.",
  );
  const withLimit = `{"openbot_designs":${LIMIT}}`;
  const withoutLimit = '{"openbot_designs":null}';
  assert.deepEqual(sent, {
    openai: [`thread/start ${withLimit}`],
    custom: [`thread/start ${withoutLimit}`],
    unreadable: [`thread/start ${withoutLimit}`],
    resumed: [`thread/resume ${withLimit}`],
  });
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  appServer.closeAllConnections();
  appServer.close();
  await writeProviderReport(OUT, report);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(
    `${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")} with Codex ${report.codex}${NL}`,
  );
  if (report.error) process.stdout.write(`${report.error}${NL}`);
}
