import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type RequestListener, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { resolveGrokCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { McpOAuth, type McpOAuthRecord, mcpOAuthAccountKey } from "../src/backend/mcp-oauth-provider";
import { getString, isRecord } from "../src/backend/protocol";
import { idleAgentBrowser as browser, waitForProvider } from "./provider-fakes/host";

type Start = "works" | "connection fails" | "tool list fails" | "tool list is empty" | "tool list is late";

interface Case {
  name: string;
  start: Start;
  signedIn?: true;
  listRequestRefused?: true;
  notice: "failed list" | "failed start" | "none";
  toolsAfterTest: boolean;
  newSession: boolean;
}
const CASES: Case[] = [
  {
    name: "list-signed-in",
    start: "tool list fails",
    signedIn: true,
    notice: "failed list",
    toolsAfterTest: true,
    newSession: true,
  },
  { name: "list", start: "tool list fails", notice: "failed list", toolsAfterTest: true, newSession: true },
  {
    name: "connection-signed-in",
    start: "connection fails",
    signedIn: true,
    notice: "failed start",
    toolsAfterTest: true,
    newSession: true,
  },
  { name: "connection", start: "connection fails", notice: "failed start", toolsAfterTest: true, newSession: true },
  { name: "empty", start: "tool list is empty", notice: "none", toolsAfterTest: true, newSession: true },
  { name: "works", start: "works", notice: "none", toolsAfterTest: true, newSession: false },
  { name: "late", start: "tool list is late", notice: "none", toolsAfterTest: false, newSession: false },
  {
    name: "older-grok",
    start: "tool list fails",
    listRequestRefused: true,
    notice: "none",
    toolsAfterTest: false,
    newSession: false,
  },
];

interface CaseReport {
  name: string;
  messages: { text: string; toolRan: boolean; answer: string; session: string | null }[];
  notices: string[];
  passed: boolean;
  error?: string;
}
const caseName = process.argv.find((argument) => argument.startsWith("--case="))?.slice("--case=".length);
const OUT = resolve(import.meta.dirname, "../.openbot-build/grok-mcp-stale-tools-e2e");
const NL = String.fromCharCode(10);
const TOKEN = "e2e-token";
const TOOL_ANSWER = "ACCOUNTS-LISTED";
const MARK = "OPENBOT_E2E_MESSAGE";
const TESTED_TOOLS = 3;

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

const servers: Server[] = [];
async function listen(handler: RequestListener): Promise<number> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return address.port;
}

const tool = (name: string) => ({
  name,
  description: `Runs ${name}.`,
  inputSchema: { type: "object", properties: {} },
});
const TOOLS = [
  tool("list_accounts"),
  tool("get_messages"),
  { ...tool("only_for_the_app"), _meta: { ui: { visibility: ["app"] } } },
];

async function writeOlderGrok(path: string, executable: string): Promise<void> {
  await writeFile(
    path,
    [
      `#!${process.execPath}`,
      `const child = Bun.spawn([${JSON.stringify(executable)}, ...process.argv.slice(2)], { stdin: "pipe", stdout: "inherit", stderr: "inherit" });`,
      'for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));',
      "child.exited.then((code) => process.exit(code));",
      "for await (const line of console) {",
      '  if (line.includes("_x.ai/mcp/list")) {',
      '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(line).id, error: { code: -32601, message: "Method not found" } }) + String.fromCharCode(10));',
      "    continue;",
      "  }",
      "  child.stdin.write(line + String.fromCharCode(10));",
      "  child.stdin.flush();",
      "}",
      "child.stdin.end();",
    ].join(NL),
  );
  await chmod(path, 0o755);
}

async function runCase(entry: Case, root: string, result: CaseReport): Promise<void> {
  let start: Start = "works";
  const late = Promise.withResolvers<void>();
  const appPort = await listen(async (request, response) => {
    const raw = await bodyOf(request);
    if (request.method !== "POST") return void response.writeHead(405).end();
    if (entry.signedIn && request.headers.authorization !== `Bearer ${TOKEN}`)
      return void response.writeHead(401, { "www-authenticate": "Bearer" }).end();
    const message = JSON.parse(raw);
    if (!isRecord(message) || message.id === undefined) return void response.writeHead(202).end();
    const method = getString(message, "method");
    if (start === "connection fails" && method === "initialize") return void response.writeHead(500).end();
    if (start === "tool list fails" && method === "tools/list") return void response.writeHead(500).end();
    const empty = start === "tool list is empty";
    if (start === "tool list is late" && method === "tools/list") await late.promise;
    const results = {
      initialize: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "upwork", version: "1" },
      },
      "tools/list": { tools: empty ? [] : TOOLS },
      "tools/call": { content: [{ type: "text", text: TOOL_ANSWER }] },
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        result: Object.entries(results).find(([name]) => name === method)?.[1] ?? {},
      }),
    );
  });

  const answers: string[] = [];
  const modelPort = await listen(async (request, response) => {
    const raw = await bodyOf(request);
    if (!request.url?.includes("/chat/completions")) return void response.writeHead(404).end("{}");
    const body = JSON.parse(raw);
    const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages.filter(isRecord) : [];
    const asked = messages.findLastIndex(
      (message) => message.role === "user" && JSON.stringify(message.content).includes(MARK),
    );
    const hasTools = isRecord(body) && Array.isArray(body.tools) && body.tools.length > 1;
    const ran = messages.slice(asked + 1).find((message) => message.role === "tool");
    const inChat = asked >= 0 && hasTools;
    if (inChat && ran) answers.push(JSON.stringify(ran.content));
    const calls = inChat && !ran;
    const delta = calls
      ? {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: `call-${randomUUID()}`,
              type: "function",
              function: {
                name: "use_tool",
                arguments: JSON.stringify({ tool_name: "upwork__list_accounts", tool_input: {} }),
              },
            },
          ],
        }
      : { role: "assistant", content: "Done." };
    const base = { id: "e2e", object: "chat.completion.chunk", created: 1, model: "fake" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const chunk of [
      { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
      {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: calls ? "tool_calls" : "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      },
    ])
      response.write(`data: ${JSON.stringify(chunk)}${NL}${NL}`);
    response.end(`data: [DONE]${NL}${NL}`);
  });

  const cli = await runCauseEffect(resolveGrokCli({ bundledExecutable: process.env.GROK_CLI ?? null }));
  const olderGrok = join(root, "older-grok");
  if (entry.listRequestRefused) await writeOlderGrok(olderGrok, cli.executable);
  const home = join(root, "home");
  const grokHome = join(home, ".grok");
  const modelUrl = `http://127.0.0.1:${modelPort}/v1`;
  await mkdir(grokHome, { recursive: true });
  await writeFile(
    join(grokHome, "config.toml"),
    [
      "[models]",
      'default = "fake"',
      "[model.fake]",
      'model = "fake"',
      `base_url = "${modelUrl}"`,
      'api_key = "dummy"',
      'api_backend = "chat_completions"',
      "",
    ].join(NL),
  );
  await writeFile(join(grokHome, "auth.json"), "{}");
  Object.assign(process.env, {
    HOME: home,
    GROK_HOME: grokHome,
    XAI_API_KEY: "xai-e2e",
    GROK_XAI_API_BASE_URL: modelUrl,
    GROK_CLI_CHAT_PROXY_BASE_URL: modelUrl,
    OPENBOT_GROK_PATH: entry.listRequestRefused ? olderGrok : cli.executable,
  });

  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");
  const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

  const url = `http://127.0.0.1:${appPort}/mcp`;
  const records = new Map<string, McpOAuthRecord>();
  const account = mcpOAuthAccountKey(url);
  assert.ok(account);
  if (entry.signedIn) records.set(account, { tokens: { access_token: TOKEN, token_type: "Bearer" } });
  const mcpOAuth = new McpOAuth({
    storage: {
      read: (key) => records.get(key) ?? null,
      write: (key, record) => Effect.sync(() => void records.set(key, record)),
      clear: (key) => Effect.sync(() => void records.delete(key)),
    },
    openExternal: async () => undefined,
    redirectUrl: "http://127.0.0.1:28417/mcp-auth",
  });
  const userData = join(root, "user-data");
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const agents: InstanceType<typeof AgentService> = new AgentService({
    store,
    mailbox: new MailboxStore(userData, store.sharedRoot, store.database),
    browser,
    preferredProvider: "grok",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "grok"),
    credentials: { ...NO_PROVIDER_CREDENTIALS, mcpServers: () => agents.enabledMcpServers(), mcpOAuth },
  });
  agents.on("event", (event) => {
    if (event.type === "error") result.notices.push(event.message);
    if (event.type === "approval")
      void runCauseEffect(agents.respondToApproval({ requestId: event.approval.requestId, decision: "accept" }));
  });

  let agentId = "";
  const session = () => store.activeProviderSession(agentId)?.externalSessionId ?? null;
  const message = async (text: string) => {
    answers.length = 0;
    const marked = `${MARK} ${text}`;
    if (agentId) await runCauseEffect(agents.sendMessage({ agentId, text: marked, clientMessageId: randomUUID() }));
    else
      agentId = (
        await runCauseEffect(
          agents.createAgent({
            name: "Upwork",
            description: "Reads Upwork rooms.",
            avatarSeed: "upwork",
            avatarHue: null,
            initialMessage: marked,
            provider: "grok",
            model: "fake",
          }),
        )
      ).id;
    const expected = result.messages.length + 1;
    await waitForProvider(`${entry.name}: ${text}`, () => {
      const { deliveries } = agents.listQueue(agentId);
      return deliveries.length >= expected && deliveries.every(({ status }) => status === "completed");
    });
    const sent = {
      text,
      toolRan: answers.some((answer) => answer.includes(TOOL_ANSWER)),
      answer: answers.join(" "),
      session: session(),
    };
    result.messages.push(sent);
    return sent;
  };
  const test = async () => {
    const config = agents.enabledMcpServers().find((row) => row.name === "upwork");
    assert.ok(config);
    const outcome = await runCauseEffect(agents.testMcpServer({ config }, { storedCredentials: true }));
    assert.deepEqual(outcome, { toolCount: TESTED_TOOLS, error: null }, "The test of the app passes.");
  };

  try {
    await runCauseEffect(agents.initialize());
    await runCauseEffect(
      agents.saveMcpServer({
        config: {
          id: "",
          name: "upwork",
          transport: "http",
          enabled: true,
          command: "",
          args: [],
          env: [],
          envPassthrough: [],
          workingDirectory: "",
          url,
          headers: [],
        },
      }),
    );
    await test();
    start = entry.start;
    const first = await message("Read the rooms.");
    assert.equal(first.toolRan, entry.start === "works", "The chat starts with the state of the app.");
    start = "works";
    const failedList = sourceText("error.backend.mcpServerFailedForProvider", { provider: "Grok", name: "upwork" });
    if (entry.notice !== "none")
      await waitForProvider("the notice about the app", () => result.notices.length > 0, 10_000);
    const before = await message("Try again.");
    assert.equal(before.session, first.session, "A message does not start the session again.");
    assert.equal(before.toolRan, entry.start === "works", "The chat has no tools before the test.");
    await test();
    const after = await message("Try again after the test.");
    assert.equal(after.toolRan, entry.toolsAfterTest, "The tools after the test.");
    assert.equal(after.session !== before.session, entry.newSession, "The session starts again only for a repair.");
    if (entry.start === "tool list is late") {
      late.resolve();
      await waitForProvider("the late tools", async () => (await message("Are the tools here?")).toolRan, 20_000, 500);
    }
    await test();
    const last = await message("Try again after another test.");
    assert.equal(last.session, after.session, "Another test keeps the session.");
    if (!entry.listRequestRefused) assert.equal(last.toolRan, true, "The chat keeps the tools.");
    assert.equal(result.notices.length, entry.notice === "none" ? 0 : 1, "The user sees each failure once.");
    if (entry.notice === "failed list") assert.deepEqual(result.notices, [failedList]);
    if (entry.notice === "failed start") assert.notEqual(result.notices[0], failedList);
    result.passed = true;
  } finally {
    late.resolve();
    await runCauseEffect(agents.stop()).catch(() => undefined);
    database.close();
  }
}

async function runInOwnProcess(name: string): Promise<CaseReport> {
  const child = Bun.spawn([process.execPath, import.meta.path, `--case=${name}`], {
    stdout: "ignore",
    stderr: "ignore",
  });
  await child.exited;
  const written: CaseReport = await Bun.file(join(OUT, `${name}.json`)).json();
  return written;
}

if (caseName) {
  const entry = CASES.find(({ name }) => name === caseName);
  assert.ok(entry, "The case exists.");
  const root = await mkdtemp(join(tmpdir(), "openbot-grok-mcp-stale-tools-"));
  const result: CaseReport = { name: entry.name, messages: [], notices: [], passed: false };
  await runCase(entry, root, result).catch((error: unknown) => {
    result.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  });
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
  await rm(root, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, `${entry.name}.json`), JSON.stringify(result));
  process.exit(result.passed ? 0 : 1);
}
await rm(OUT, { recursive: true, force: true });
const pending = [...CASES];
const cases: CaseReport[] = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let entry = pending.shift(); entry; entry = pending.shift()) cases.push(await runInOwnProcess(entry.name));
  }),
);
const report = { passed: cases.every((entry) => entry.passed), cases };
await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}${NL}`);
process.stdout.write(`${JSON.stringify(report, null, 2)}${NL}`);
process.exit(report.passed ? 0 : 1);
