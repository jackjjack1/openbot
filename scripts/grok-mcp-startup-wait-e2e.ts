import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type McpServerConfig } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { appendRoutineDigest } from "../src/backend/agent/handoff-history";
import type { AgentClient } from "../src/backend/agent-client";
import { type AgentCliInfo, resolveGrokCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, getRecord, getString, isRecord } from "../src/backend/protocol";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import { idleAgentBrowser, runTurn, startThread, stopClients, waitForProvider } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/grok-mcp-startup-wait-e2e");
const NL = String.fromCharCode(10);
const CONNECTING_NOTE = "MCP servers currently connecting";
const STARTUP_WAIT_MS = 10_000;
const NEXT_MESSAGE = "OPENBOT_E2E_NEXT_MESSAGE";
const FIRST_MESSAGE = "Does Notion work?";
const INSTRUCTIONS = "Always answer in one sentence.";

interface CaseReport {
  name: string;
  mcpDelayMs: number;
  mcpReadyAfterMs: number | null;
  firstModelRequestAfterMs: number | null;
  turnMs: number;
  status: string | null;
  connectingNoteSent: boolean;
  steerRefusal?: string | null;
  afterStop?: {
    status: string | null;
    instructionsSent: boolean;
    stoppedMessageSent: boolean;
    connectingNoteSent: boolean;
  };
}

interface HandoffReport {
  afterStop: string;
  keptAfterStop: boolean | null;
  earlierConversation: number;
  lateRoutineResult: number;
  stoppedMessage: number;
  deletedAfterSend: boolean;
}

interface Report {
  passed: boolean;
  grokVersion?: string;
  cases: CaseReport[];
  handoffs: HandoffReport[];
  sentAgainAfterLostClient?: { stoppedMessage: number; retriedMessage: number };
  error?: string;
}

const report: Report = { passed: false, cases: [], handoffs: [] };
const root = await realpath(await mkdtemp(join(tmpdir(), "openbot-grok-mcp-startup-wait-e2e-")));
const clients: AgentClient[] = [];
const servers: Server[] = [];
const saved = { ...process.env };
const modelRequests: Array<{ at: number; body: string }> = [];
let mcpDelayMs = 0;
let mcpReadyAt: number | null = null;

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
  });
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sse(data: unknown): string {
  return `data: ${JSON.stringify(data)}${NL}${NL}`;
}

const model = createServer(async (request: IncomingMessage, response: ServerResponse) => {
  const body = await readBody(request);
  if (!request.url?.includes("/chat/completions")) {
    response.writeHead(404, { "content-type": "application/json" });
    response.end("{}");
    return;
  }
  modelRequests.push({ at: Date.now(), body });
  const base = { id: "e2e", object: "chat.completion.chunk", created: 1, model: "fake" };
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(
    sse({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] }) +
      sse({
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }) +
      `data: [DONE]${NL}${NL}`,
  );
});

const mcp = createServer(async (request: IncomingMessage, response: ServerResponse) => {
  const body = await readBody(request);
  if (request.method === "POST" && request.url?.startsWith("/broken")) {
    response.writeHead(500);
    response.end();
    return;
  }
  if (request.method !== "POST" || !request.url?.startsWith("/mcp")) {
    response.writeHead(405);
    response.end();
    return;
  }
  const message = parseJson(body);
  if (message === null) {
    response.writeHead(400);
    response.end();
    return;
  }
  const id = isRecord(message) ? message.id : undefined;
  const method = getString(message, "method");
  if (id === undefined) {
    response.writeHead(202);
    response.end();
    return;
  }
  if (method === "initialize") await new Promise((settle) => setTimeout(settle, mcpDelayMs));
  const result =
    method === "initialize"
      ? {
          protocolVersion: getString(getRecord(message, "params"), "protocolVersion") ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "notion", version: "1" },
        }
      : method === "tools/list"
        ? { tools: [{ name: "search", description: "Search pages", inputSchema: { type: "object", properties: {} } }] }
        : {};
  if (method === "tools/list") mcpReadyAt = Date.now();
  if (response.destroyed) return;
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
});

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The test server has no port.");
  return address.port;
}

function stopWhenStarted(client: AgentClient, thread: string): Promise<void> {
  return new Promise((done, fail) => {
    const listener = (notification: AppServerNotification) => {
      if (notification.method !== "turn/started" || getString(notification.params, "threadId") !== thread) return;
      client.off("notification", listener);
      runCauseEffect(client.request("turn/interrupt", { threadId: thread }, (value) => value)).then(() => done(), fail);
    };
    client.on("notification", listener);
  });
}

function steerWhenStarted(client: AgentClient, thread: string): Promise<string | null> {
  return new Promise((done) => {
    const listener = (notification: AppServerNotification) => {
      if (notification.method !== "turn/started" || getString(notification.params, "threadId") !== thread) return;
      client.off("notification", listener);
      const input = [{ type: "text", text: "Also check the wiki.", text_elements: [] }];
      const expectedTurnId = getString(getRecord(notification.params, "turn"), "id");
      runCauseEffect(
        client.request(
          "turn/steer",
          { threadId: thread, expectedTurnId, clientUserMessageId: "steer-1", input },
          (value) => value,
        ),
      ).then(
        () => done(null),
        (error: unknown) => done(error instanceof Error ? error.message : String(error)),
      );
    };
    client.on("notification", listener);
  });
}

async function runCase(
  name: string,
  delayMs: number,
  cli: AgentCliInfo,
  servers: McpServerConfig[],
  workspace: string,
  action: "none" | "stop" | "stop then other chat" | "steer" = "none",
): Promise<CaseReport> {
  mcpDelayMs = delayMs;
  mcpReadyAt = null;
  modelRequests.length = 0;
  const client = requireProviderDriver("grok").createClient(cli, 60_000, {
    ...NO_PROVIDER_CREDENTIALS,
    mcpServers: () => servers,
  });
  clients.push(client);
  client.start();
  const thread = await startThread(client, { cwd: workspace, developerInstructions: INSTRUCTIONS });
  const startedAt = Date.now();
  const stops = action === "stop" || action === "stop then other chat";
  const stopped = stops ? stopWhenStarted(client, thread) : Promise.resolve();
  const steered = action === "steer" ? steerWhenStarted(client, thread) : Promise.resolve(undefined);
  const turn = await runTurn(client, thread, { text: FIRST_MESSAGE, timeoutMs: 60_000 });
  await stopped;
  const steerRefusal = await steered;
  const turnMs = Date.now() - startedAt;
  const first = modelRequests[0];
  const result: CaseReport = {
    name,
    mcpDelayMs: delayMs,
    mcpReadyAfterMs: mcpReadyAt === null ? null : mcpReadyAt - startedAt,
    firstModelRequestAfterMs: first ? first.at - startedAt : null,
    turnMs,
    status: turn.status,
    connectingNoteSent: modelRequests.some((request) => request.body.includes(CONNECTING_NOTE)),
    ...(steerRefusal === undefined ? {} : { steerRefusal }),
  };
  if (stops) {
    if (action === "stop then other chat") {
      const other = await startThread(client, { cwd: workspace });
      assert.equal((await runTurn(client, other, { text: "Hello.", timeoutMs: 60_000 })).status, "completed");
      modelRequests.length = 0;
    }
    const next = await runTurn(client, thread, { text: "Try again.", timeoutMs: 60_000 });
    result.afterStop = {
      status: next.status,
      instructionsSent: modelRequests.some((request) => request.body.includes(INSTRUCTIONS)),
      stoppedMessageSent: modelRequests.some((request) => request.body.includes(FIRST_MESSAGE)),
      connectingNoteSent: modelRequests.some((request) => request.body.includes(CONNECTING_NOTE)),
    };
  }
  report.cases.push(result);
  await stopClients([client]);
  return result;
}

const chatRequests = () => modelRequests.filter(({ body }) => body.includes("run_terminal_command"));

async function sendAgainAfterLostClient(cli: AgentCliInfo, server: McpServerConfig, workspace: string): Promise<void> {
  const connect = () => {
    const client = requireProviderDriver("grok").createClient(cli, 60_000, {
      ...NO_PROVIDER_CREDENTIALS,
      mcpServers: () => [server],
    });
    clients.push(client);
    client.start();
    return client;
  };
  mcpDelayMs = 0;
  const first = connect();
  const thread = await startThread(first, { cwd: workspace });
  assert.equal((await runTurn(first, thread, { text: "Hello.", timeoutMs: 60_000 })).status, "completed");
  await stopClients([first]);

  const stopped = `Does Notion work? ${randomUUID()}`;
  const text = `Try again. ${randomUUID()}`;
  const resume = (client: AgentClient) =>
    runCauseEffect(client.request("thread/resume", { threadId: thread, cwd: workspace }, (value) => value));
  mcpDelayMs = 8_000;
  modelRequests.length = 0;
  const lost = connect();
  await resume(lost);
  const interrupted = stopWhenStarted(lost, thread);
  assert.equal((await runTurn(lost, thread, { text: stopped, timeoutMs: 60_000 })).status, "interrupted");
  await interrupted;
  await runCauseEffect(
    lost.request(
      "turn/start",
      { threadId: thread, input: [{ type: "text", text, text_elements: [] }] },
      (value) => value,
    ),
  );
  await stopClients([lost]);
  assert.equal(chatRequests().length, 0, "The message was not sent before the client went away.");

  mcpDelayMs = 0;
  const next = connect();
  await resume(next);
  assert.equal((await runTurn(next, thread, { text, timeoutMs: 60_000 })).status, "completed");
  const body = chatRequests()[0]?.body ?? "";
  report.sentAgainAfterLostClient = {
    stoppedMessage: body.split(stopped).length - 1,
    retriedMessage: body.split(text).length - 1,
  };
  assert.deepEqual(
    report.sentAgainAfterLostClient,
    { stoppedMessage: 1, retriedMessage: 1 },
    "The retry carries the stopped message, and no message is sent twice.",
  );
  await stopClients([next]);
}

async function openApp(userData: string, home: string, server: McpServerConfig) {
  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const service = new AgentService({
    store,
    mailbox: new MailboxStore(userData, store.sharedRoot, store.database),
    browser: idleAgentBrowser,
    preferredProvider: "grok",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "grok"),
    credentials: { ...NO_PROVIDER_CREDENTIALS, mcpServers: () => [server] },
  });
  await runCauseEffect(service.initialize());
  return {
    service,
    store,
    send: (agentId: string, text: string) => runCauseEffect(service.sendMessage({ agentId, text })),
    settled: (agentId: string) =>
      waitForProvider("the message to end", () =>
        service
          .listQueue(agentId)
          .deliveries.every(({ status }) => status !== "queued" && status !== "starting" && status !== "running"),
      ),
    restartGrok: async () => {
      await runCauseEffect(service.restartProvider("grok"));
      await waitForProvider("Grok to restart", () =>
        service
          .getStatus()
          .providers?.some(
            ({ id, state, restartPending }) => id === "grok" && state === "available" && !restartPending,
          ),
      );
    },
    close: async () => {
      await runCauseEffect(service.stop());
      database.close();
    },
  };
}

async function sendInNewProcess(userData: string, home: string, server: McpServerConfig, id: string): Promise<void> {
  const child = spawn(process.execPath, [import.meta.filename], {
    env: { ...process.env, [NEXT_MESSAGE]: JSON.stringify({ userData, home, server, id }) },
    stdio: "ignore",
  });
  const code = await new Promise((done) => child.once("exit", done));
  assert.equal(code, 0, "The new process sends the next message.");
}

async function runHandoffCases(home: string, server: McpServerConfig): Promise<void> {
  const userData = join(root, "user-data");
  mcpDelayMs = 0;
  const app = await openApp(userData, home, server);
  try {
    const { id } = await runCauseEffect(
      app.service.createAgent({
        name: "Notion helper",
        description: "Checks the Notion pages.",
        avatarSeed: "notion",
        avatarHue: null,
        provider: "grok",
        model: "fake",
        initialMessage: "Hello.",
      }),
    );
    await app.settled(id);
    for (const afterStop of ["no Stop", "next message", "Grok restart", "routine result", "app restart"] as const) {
      const stops = afterStop !== "no Stop";
      const session = app.store.activeProviderSession(id)?.externalSessionId;
      assert.ok(session, "The agent has a Grok session.");
      const earlier = `Earlier conversation ${randomUUID()}`;
      const late = `Late routine result ${randomUUID()}`;
      const question = `Does Notion work? ${randomUUID()}`;
      const file = join(userData, "provider-handoffs", createHash("sha256").update(session).digest("hex"));
      await mkdir(join(userData, "provider-handoffs"), { recursive: true });
      const handoff = appendRoutineDigest(undefined, "Morning brief", earlier);
      await writeFile(file, handoff);
      await app.restartGrok();
      mcpDelayMs = stops ? 8_000 : 2_000;
      modelRequests.length = 0;
      mcpReadyAt = null;
      const sentAt = Date.now();
      await app.send(id, question);
      let keptAfterStop: boolean | null = null;
      if (stops) {
        const turn = await waitForProvider(
          "the turn to start",
          async () => (await runCauseEffect(app.service.readConversation(id))).activeTurnId,
        );
        await waitForProvider("the message to run", () =>
          app.service.listQueue(id).deliveries.some(({ status }) => status === "running"),
        );
        assert.ok(mcpReadyAt === null && Date.now() - sentAt < 7_000, "Stop comes while the app connects.");
        await runCauseEffect(app.service.interrupt(id, turn));
        await app.settled(id);
        assert.equal(chatRequests().length, 0, "A stopped message is not sent to the model.");
        keptAfterStop = existsSync(file);
        mcpDelayMs = 0;
        if (afterStop === "routine result") await writeFile(file, appendRoutineDigest(handoff, "Late run", late));
        if (afterStop === "Grok restart") await app.restartGrok();
        if (afterStop === "app restart") {
          await app.close();
          await sendInNewProcess(userData, home, server, id);
        } else await app.send(id, "Try again.");
      }
      if (afterStop !== "app restart") await app.settled(id);
      const body = chatRequests()[0]?.body ?? "";
      const timesSent = (text: string) => body.split(text).length - 1;
      const result: HandoffReport = {
        afterStop,
        keptAfterStop,
        earlierConversation: timesSent(earlier),
        lateRoutineResult: timesSent(late),
        stoppedMessage: timesSent(question),
        deletedAfterSend: await waitForProvider("the handoff file to go", () => !existsSync(file), 5_000).catch(
          () => false,
        ),
      };
      report.handoffs.push(result);
      assert.deepEqual(result, {
        afterStop,
        keptAfterStop: stops ? true : null,
        earlierConversation: 1,
        lateRoutineResult: afterStop === "routine result" ? 1 : 0,
        stoppedMessage: afterStop === "app restart" ? 0 : 1,
        deletedAfterSend: true,
      });
    }
  } finally {
    await app.close().catch(() => undefined);
  }
}

const nextMessage = process.env[NEXT_MESSAGE];
if (nextMessage) {
  const { userData, home, server, id } = JSON.parse(nextMessage);
  const app = await openApp(userData, home, server);
  await app.send(id, "Try again.");
  await app.settled(id);
  await app.close();
  await rm(root, { recursive: true, force: true });
  process.exit(0);
}

try {
  const modelPort = await listen(model);
  const mcpPort = await listen(mcp);
  const grokHome = join(root, ".grok");
  const workspace = join(root, "workspace");
  await mkdir(grokHome, { recursive: true });
  await mkdir(workspace, { recursive: true });
  await writeFile(
    join(grokHome, "config.toml"),
    [
      "[models]",
      'default = "fake"',
      "[model.fake]",
      'model = "fake"',
      `base_url = "http://127.0.0.1:${modelPort}/v1"`,
      'api_key = "dummy"',
      'api_backend = "chat_completions"',
      "",
    ].join(NL),
  );
  await writeFile(join(grokHome, "auth.json"), "{}");
  const cli = await runCauseEffect(resolveGrokCli({ bundledExecutable: process.env.GROK_CLI ?? null }));
  report.grokVersion = cli.version;
  Object.assign(process.env, { HOME: root, GROK_HOME: grokHome, XAI_API_KEY: "xai-e2e" });
  const server: McpServerConfig = {
    id: "notion",
    name: "notion",
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: `http://127.0.0.1:${mcpPort}/mcp`,
    headers: [],
  };

  const broken: McpServerConfig = {
    ...server,
    id: "broken",
    name: "broken",
    url: `http://127.0.0.1:${mcpPort}/broken`,
  };
  const slow = await runCase("server ready after 3 s, another fails at once", 3_000, cli, [server, broken], workspace);
  assert.equal(slow.status, "completed");
  assert.ok(slow.mcpReadyAfterMs !== null, "Grok lists the tools of the slow server.");
  assert.ok(
    slow.firstModelRequestAfterMs !== null && slow.firstModelRequestAfterMs >= slow.mcpReadyAfterMs,
    "The first model request goes out after the server is ready.",
  );
  assert.equal(slow.connectingNoteSent, false, "The model gets no 'still connecting' note.");

  const stalled = await runCase("server not ready in 10 s", 30_000, cli, [server], workspace);
  assert.equal(stalled.status, "completed");
  assert.ok(
    stalled.firstModelRequestAfterMs !== null &&
      stalled.firstModelRequestAfterMs >= STARTUP_WAIT_MS - 1_000 &&
      stalled.firstModelRequestAfterMs < STARTUP_WAIT_MS + 5_000,
    "A server that does not connect holds the first message for about 10 s only.",
  );
  assert.equal(stalled.connectingNoteSent, true, "Grok still tells the model about a server that is not ready.");

  const interrupted = await runCase("Stop while the server connects", 3_000, cli, [server], workspace, "stop");
  assert.equal(interrupted.status, "interrupted");
  assert.ok(interrupted.turnMs < 2_000, "Stop ends the wait at once.");
  assert.equal(interrupted.firstModelRequestAfterMs, null, "A stopped message is not sent to the model.");
  const nothingLost = {
    status: "completed",
    instructionsSent: true,
    stoppedMessageSent: true,
    connectingNoteSent: false,
  };
  assert.deepEqual(interrupted.afterStop, nothingLost, "The next message carries all of the unsent prompt and waits.");

  const closed = await runCase(
    "Stop, then a turn in another chat closes this one",
    2_000,
    cli,
    [server],
    workspace,
    "stop then other chat",
  );
  assert.deepEqual(closed.afterStop, nothingLost, "The unsent prompt stays when the idle session closes.");

  const steered = await runCase("Steer while the server connects", 3_000, cli, [server], workspace, "steer");
  assert.equal(steered.status, "completed");
  assert.equal(
    steered.steerRefusal,
    sourceText("error.backend.steerTurnChanged"),
    "A steer waits in the queue until the first prompt is sent.",
  );
  assert.equal(steered.connectingNoteSent, false, "The first prompt still waits for the server.");

  await sendAgainAfterLostClient(cli, server, workspace);
  process.env.OPENBOT_GROK_PATH = cli.executable;
  await runHandoffCases(root, server);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await stopClients(clients);
  process.env = saved;
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await rm(root, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}${NL}`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}${NL}`);
}
