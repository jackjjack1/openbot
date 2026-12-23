import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type RequestListener, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { resolveCodexCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { getString, isRecord } from "../src/backend/protocol";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const caseName = process.argv.find((argument) => argument.startsWith("--case="))?.slice("--case=".length);
const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-mcp-stale-tools-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-codex-mcp-stale-tools-"));
const home = join(root, "home");
const codexHome = join(home, ".codex");
const codex = await runCauseEffect(resolveCodexCli({ bundledExecutable: process.env.CODEX_CLI ?? null }));
const readsChatTools = codex.version === undefined || Bun.semver.order(codex.version, "0.159.0") >= 0;

interface FakeTool {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, never> };
  _meta?: { ui: { visibility: string[] } };
}
const tool = (name: string): FakeTool => ({
  name,
  description: `Runs ${name.slice(0, 40)}.`,
  inputSchema: { type: "object", properties: {} },
});
const MAIL = [tool("search_threads"), tool("send_message")];
const MANY = [
  ...Array.from({ length: 57 }, (_, index) => tool(`mail-tool.${index}`)),
  tool(`long_${"n".repeat(140)}`),
  { ...tool("only_for_the_app"), _meta: { ui: { visibility: ["app"] } } },
  tool("search_threads"),
];

interface Case {
  name: string;
  first: FakeTool[];
  tested: FakeTool[];
  testDuringTurn?: true;
  startsLate?: true;
  repairs: boolean;
}
const CASES: Case[] = [
  { name: "empty", first: [], tested: MAIL, repairs: true },
  { name: "old", first: [tool("list_servers")], tested: MAIL, repairs: true },
  { name: "during", first: [], tested: MAIL, testDuringTurn: true, repairs: true },
  { name: "starting", first: [], tested: MAIL, startsLate: true, repairs: false },
  { name: "equal", first: MAIL, tested: MAIL, repairs: false },
  { name: "many", first: MANY, tested: MANY, repairs: false },
];

interface Message {
  text: string;
  hasSearch: boolean;
  session: string | null;
}
interface CaseReport {
  name: string;
  messages: Message[];
  tests: string[];
  notices: string[];
  passed: boolean;
  error?: string;
}
const report: { codexVersion: string | undefined; cases: CaseReport[]; passed: boolean } = {
  codexVersion: codex.version,
  cases: [],
  passed: false,
};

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

const served = new Map<string, FakeTool[]>();
const starts = new Map<string, Promise<void>>();
const mcpPort = await listen(async (request, response) => {
  const raw = await bodyOf(request);
  if (request.method !== "POST") return void response.writeHead(request.method === "DELETE" ? 200 : 405).end();
  const message = JSON.parse(raw);
  if (!isRecord(message) || message.id === undefined) return void response.writeHead(202).end();
  const method = getString(message, "method");
  if (request.headers["user-agent"]?.startsWith("codex")) await starts.get((request.url ?? "").slice(1));
  const result =
    method === "initialize"
      ? {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "mail", version: "1.0.0" },
        }
      : method === "tools/list"
        ? { tools: served.get((request.url ?? "").slice(1)) ?? [] }
        : null;
  response.writeHead(200, {
    "content-type": "application/json",
    ...(method === "initialize" ? { "mcp-session-id": randomUUID() } : {}),
  });
  response.end(
    JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      ...(result ? { result } : { error: { code: -32601, message: "Unknown method" } }),
    }),
  );
});

const CELL = `text("TOOLS " + ALL_TOOLS.map((tool) => tool.name).filter((name) => name.includes("openbot_mail")).join(" "));`;
const seen = new Map<string, boolean>();
const held = new Map<string, { started: () => void; release: Promise<void> }>();
let answers = 0;
const modelPort = await listen(async (request, response) => {
  const raw = await bodyOf(request);
  if (request.method !== "POST") return void response.writeHead(404).end();
  const name = raw.match(/\[case (\w+)\]/)?.[1] ?? "";
  const parsed = JSON.parse(raw);
  const input = isRecord(parsed) && Array.isArray(parsed.input) ? parsed.input : [];
  const last = input.at(-1);
  const listed = isRecord(last) && last.type === "custom_tool_call_output" ? JSON.stringify(last.output) : null;
  const runsCells = raw.includes("ALL_TOOLS");
  if (listed) seen.set(name, listed.includes(`openbot_mail_${name}__search_threads`));
  else if (!runsCells)
    seen.set(name, isRecord(parsed) && JSON.stringify(parsed.tools ?? []).includes("search_threads"));
  const hold = held.get(name);
  if (hold && (listed || !runsCells)) {
    hold.started();
    await hold.release;
  }
  answers += 1;
  const item =
    listed || !runsCells
      ? {
          id: `msg_${answers}`,
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: "Done." }],
        }
      : { id: `ctc_${answers}`, type: "custom_tool_call", call_id: `call_${answers}`, name: "exec", input: CELL };
  const id = `resp_${answers}`;
  response.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of [
    { type: "response.created", response: { id, status: "in_progress", output: [] } },
    { type: "response.output_item.done", output_index: 0, item },
    {
      type: "response.completed",
      response: {
        id,
        status: "completed",
        output: [item],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      },
    },
  ])
    response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  response.end();
});

await mkdir(codexHome, { recursive: true });
await writeFile(
  join(codexHome, "config.toml"),
  [
    'model_provider = "local_fake"',
    "[model_providers.local_fake]",
    'name = "Local Fake"',
    `base_url = "http://127.0.0.1:${modelPort}/v1"`,
    'wire_api = "responses"',
    'env_key = "OPENAI_API_KEY"',
  ].join("\n"),
);
Object.assign(process.env, {
  HOME: home,
  CODEX_HOME: codexHome,
  OPENAI_API_KEY: "test-key",
  OPENBOT_CODEX_PATH: codex.executable,
});

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

async function waitFor(label: string, ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

async function runCase(entry: Case): Promise<void> {
  const userData = join(root, entry.name);
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, join(root, `${entry.name}-home`), database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents: InstanceType<typeof AgentService> = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "codex",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
    credentials: { ...NO_PROVIDER_CREDENTIALS, mcpServers: () => agents.enabledMcpServers() },
  });
  const result: CaseReport = { name: entry.name, messages: [], tests: [], notices: [], passed: false };
  report.cases.push(result);
  agents.on("event", (event) => {
    if (event.type === "error") result.notices.push(`${event.code}: ${event.message}`);
  });
  let agentId = "";
  const message = async (text: string, beforeEnd?: () => Promise<void>): Promise<Message> => {
    seen.delete(entry.name);
    let started = () => {};
    let release = () => {};
    const running = new Promise<void>((done) => {
      started = done;
    });
    if (beforeEnd)
      held.set(entry.name, {
        started,
        release: new Promise<void>((done) => {
          release = done;
        }),
      });
    if (agentId) await runCauseEffect(agents.sendMessage({ agentId, text, clientMessageId: randomUUID() }));
    else {
      const created = await runCauseEffect(
        agents.createAgent({
          name: "Mail",
          description: `Reads mail. [case ${entry.name}]`,
          avatarSeed: entry.name,
          avatarHue: null,
          initialMessage: text,
        }),
      );
      agentId = created.id;
    }
    if (beforeEnd) {
      await running;
      const session = store.activeProviderSession(agentId)?.externalSessionId ?? null;
      await beforeEnd();
      assert.equal(
        store.activeProviderSession(agentId)?.externalSessionId ?? null,
        session,
        `${entry.name}: the test did not stop the running turn`,
      );
      held.delete(entry.name);
      release();
    }
    const expected = result.messages.length + 1;
    await waitFor(`${entry.name}: ${text}`, () => {
      const { deliveries } = agents.listQueue(agentId);
      return deliveries.length >= expected && deliveries.every((item) => item.status === "completed");
    });
    const sent: Message = {
      text,
      hasSearch: seen.get(entry.name) ?? false,
      session: store.activeProviderSession(agentId)?.externalSessionId ?? null,
    };
    result.messages.push(sent);
    return sent;
  };
  const test = async () => {
    const config = agents.enabledMcpServers().find((row) => row.name === `mail_${entry.name}`);
    assert.ok(config);
    const outcome = await runCauseEffect(agents.testMcpServer({ config }));
    result.tests.push(outcome.error ?? `ready, ${outcome.toolCount} tools`);
    assert.equal(outcome.toolCount, entry.tested.length, `${entry.name}: the test lists the tools of the server`);
  };
  try {
    await runCauseEffect(agents.initialize());
    served.set(entry.name, entry.tested);
    await runCauseEffect(
      agents.saveMcpServer({
        config: {
          id: "",
          name: `mail_${entry.name}`,
          transport: "http",
          enabled: true,
          command: "",
          args: [],
          env: [],
          envPassthrough: [],
          workingDirectory: "",
          url: `http://127.0.0.1:${mcpPort}/${entry.name}`,
          headers: [],
        },
      }),
    );
    await test();
    served.set(entry.name, entry.first);
    let finishStart = () => {};
    if (entry.startsLate)
      starts.set(
        entry.name,
        new Promise((done) => {
          finishStart = done;
        }),
      );
    const first = await message("Message 1");
    assert.equal(
      first.hasSearch,
      !entry.repairs && !entry.startsLate,
      `${entry.name}: the chat starts with the first list`,
    );
    served.set(entry.name, entry.tested);
    let before = first;
    if (entry.testDuringTurn) before = await message("Message 2", test);
    else await test();
    finishStart();
    const after = await message("After the test");
    const settled = await message("One more message");
    assert.equal(settled.hasSearch, true, `${entry.name}: the chat has the tools`);
    if (entry.name !== "old" && entry.name !== "starting")
      assert.equal(after.hasSearch, true, `${entry.name}: the next message has the tools`);
    const refreshes = entry.repairs || !readsChatTools;
    assert.equal(after.session !== before.session, refreshes, `${entry.name}: the session starts again only if needed`);
    await test();
    const last = await message("After another test");
    assert.equal(last.session, settled.session, `${entry.name}: another test keeps the session`);
    assert.equal(last.hasSearch, true, `${entry.name}: the chat keeps the tools`);
    result.passed = true;
  } finally {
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
  await runCase(entry).catch((error: unknown) => {
    const [result] = report.cases;
    if (result) result.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  });
} else {
  await rm(OUT, { recursive: true, force: true });
  report.cases = await Promise.all(CASES.map(({ name }) => runInOwnProcess(name)));
  report.passed = report.cases.every((entry) => entry.passed);
}
for (const server of servers) {
  server.close();
  server.closeAllConnections();
}
await rm(root, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
if (caseName) await writeFile(join(OUT, `${caseName}.json`), JSON.stringify(report.cases[0]));
else {
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
process.exit(caseName || report.passed ? 0 : 1);
