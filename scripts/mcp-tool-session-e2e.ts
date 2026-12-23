import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect, Fiber } from "effect";
import { McpGateway } from "../src/backend/agent/mcp-gateway";
import { mcpServersFromGateway } from "../src/backend/agent/mcp-tools";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { McpToolArguments } from "../src/backend/mcp-probe";
import { McpServerStore } from "../src/backend/mcp-server-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { NO_PROVIDER_CREDENTIALS } from "../src/backend/provider-drivers";

const OUT = resolve(import.meta.dirname, "../.openbot-build/mcp-tool-session-e2e");

interface Session {
  transport: StreamableHTTPServerTransport;
  requests: Set<string>;
}

const sessions = new Map<string, Session>();
const counts = { initialized: 0, executions: 0, deletes: 0, unknownSession: 0 };
const slowHandshake: { ms: number; arrived: (() => void) | null } = { ms: 0, arrived: null };
const lostSession = { status: 404, text: "Session not found" };

function sessionServer(requests: Set<string>): Server {
  const server = new Server({ name: "session-executor", version: "1" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      { name: "execute", inputSchema: { type: "object", properties: {} } },
      { name: "resume", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === "execute") {
      counts.executions += 1;
      const id = randomUUID();
      requests.add(id);
      return { content: [{ type: "text", text: id }] };
    }
    const id = String(request.params.arguments?.id ?? "");
    return requests.has(id)
      ? { content: [{ type: "text", text: "resumed" }] }
      : { content: [{ type: "text", text: "not-found" }], isError: true };
  });
  return server;
}

function asTransport(inner: StreamableHTTPServerTransport): Transport {
  const transport: Transport = {
    start: () => {
      inner.onclose = () => transport.onclose?.();
      inner.onerror = (error) => transport.onerror?.(error);
      inner.onmessage = (message, extra) => transport.onmessage?.(message, extra);
      return inner.start();
    },
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
  };
  return transport;
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const header = request.headers["mcp-session-id"];
  const sessionId = Array.isArray(header) ? header[0] : header;
  if (sessionId !== undefined) {
    const session = sessions.get(sessionId);
    if (!session) {
      counts.unknownSession += 1;
      response.writeHead(lostSession.status).end(lostSession.text);
      return;
    }
    if (request.method === "DELETE") {
      counts.deletes += 1;
      sessions.delete(sessionId);
    }
    await session.transport.handleRequest(request, response);
    return;
  }
  if (slowHandshake.ms > 0) {
    slowHandshake.arrived?.();
    await new Promise((done) => setTimeout(done, slowHandshake.ms));
  }
  const requests = new Set<string>();
  const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (id) => {
      counts.initialized += 1;
      sessions.set(id, { transport, requests });
    },
  });
  await sessionServer(requests).connect(asTransport(transport));
  await transport.handleRequest(request, response);
}

const http = createServer((request, response) => {
  handle(request, response).catch((error: unknown) => {
    if (!response.headersSent) response.writeHead(500).end(String(error));
  });
});
await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
const address = http.address();
assert(address && typeof address === "object");

const root = await mkdtemp(join(tmpdir(), "openbot-mcp-tool-session-"));
const database = new OpenBotDatabase(root);
interface ToolText {
  text: string;
  isError: boolean;
}

const report: {
  passed: boolean;
  sameChatResume?: ToolText;
  otherChatResume?: ToolText;
  restart?: { executions: number };
  unauthorizedRestart?: { executions: number };
  cancelledParallel?: ToolText;
} = { passed: false };

const config: McpServerConfig = {
  id: "executor",
  name: "executor",
  transport: "http",
  enabled: true,
  command: "",
  args: [],
  env: [],
  envPassthrough: [],
  workingDirectory: "",
  url: `http://127.0.0.1:${address.port}/mcp`,
  headers: [],
};

try {
  await runCauseEffect(database.initialize());
  const gateway = new McpGateway({
    servers: new McpServerStore(database),
    credentials: NO_PROVIDER_CREDENTIALS,
    computerUseMcpServer: () => null,
    logger: createOpenBotLogger("agent-service", () => undefined),
    hooks: { emitError: () => undefined, refreshAllAgentRuntimes: () => Effect.void },
  });
  const tools = mcpServersFromGateway(gateway);
  const call = async (tool: string, args: McpToolArguments, owner?: string): Promise<ToolText> => {
    const outcome = await runCauseEffect(tools.callTool(config, tool, args, undefined, owner));
    assert("result" in outcome, `${tool} failed: ${"error" in outcome ? outcome.error : ""}`);
    const first = Array.isArray(outcome.result.content) ? outcome.result.content[0] : undefined;
    return { text: first?.type === "text" ? first.text : "", isError: outcome.result.isError === true };
  };

  const withoutOwner = await call("execute", {});
  const resumedWithoutOwner = await call("resume", { id: withoutOwner.text });
  assert.deepEqual(
    resumedWithoutOwner,
    { text: "not-found", isError: true },
    "a call with no chat opens a new session",
  );

  const executed = await call("execute", {}, "thread-a");
  const resumed = await call("resume", { id: executed.text }, "thread-a");
  assert.deepEqual(resumed, { text: "resumed", isError: false }, "the same chat resumes its request");
  const otherChat = await call("resume", { id: executed.text }, "thread-b");
  assert.deepEqual(otherChat, { text: "not-found", isError: true }, "another chat has its own session");
  report.sameChatResume = resumed;
  report.otherChatResume = otherChat;

  const beforeRestart = { ...counts };
  sessions.clear();
  const afterRestart = await call("execute", {}, "thread-a");
  assert.equal(counts.executions - beforeRestart.executions, 1, "an expired session runs the tool once");
  assert.equal(counts.unknownSession - beforeRestart.unknownSession, 1);
  assert.equal(counts.initialized - beforeRestart.initialized, 1, "an expired session opens one new session");
  assert.deepEqual(await call("resume", { id: afterRestart.text }, "thread-a"), { text: "resumed", isError: false });
  report.restart = { executions: counts.executions - beforeRestart.executions };

  const beforeUnauthorized = { ...counts };
  lostSession.status = 401;
  lostSession.text = "Unauthorized: Session not found";
  sessions.clear();
  const afterUnauthorized = await call("execute", {}, "thread-a");
  assert.equal(afterUnauthorized.isError, false, "a 401 for a lost session opens a new session");
  assert.equal(counts.executions - beforeUnauthorized.executions, 1, "a 401 lost session runs the tool once");
  assert.equal(counts.initialized - beforeUnauthorized.initialized, 1, "a 401 lost session opens one new session");
  assert.deepEqual(await call("resume", { id: afterUnauthorized.text }, "thread-a"), {
    text: "resumed",
    isError: false,
  });
  lostSession.status = 404;
  lostSession.text = "Session not found";
  report.unauthorizedRestart = { executions: counts.executions - beforeUnauthorized.executions };

  const beforeCancel = counts.initialized;
  slowHandshake.ms = 500;
  const handshake = new Promise<void>((done) => {
    slowHandshake.arrived = done;
  });
  const cancelled = Effect.runFork(tools.callTool(config, "execute", {}, undefined, "thread-c"));
  const parallel = call("execute", {}, "thread-c");
  await handshake;
  await Effect.runPromise(Fiber.interrupt(cancelled));
  const survived = await parallel;
  slowHandshake.ms = 0;
  assert.equal(survived.isError, false, "a cancelled call does not stop a parallel call of the same chat");
  assert.equal(counts.initialized - beforeCancel, 1, "both calls share one handshake");
  report.cancelledParallel = survived;

  const beforeRelease = counts.deletes;
  await runCauseEffect(gateway.releaseToolSessions("thread-a"));
  assert.equal(counts.deletes - beforeRelease, 1, "the end of a chat ends its session on the server");
  assert.deepEqual(await call("resume", { id: afterRestart.text }, "thread-a"), { text: "not-found", isError: true });

  await runCauseEffect(gateway.close());
  assert.equal(sessions.size, 0, "closing OpenBot ends every kept session");
  report.passed = true;
} finally {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify({ ...report, counts }, null, 2)}\n`);
  http.closeAllConnections();
  await new Promise<void>((done) => http.close(() => done()));
  database.close();
  await rm(root, { recursive: true, force: true });
}

process.stdout.write(`mcp-tool-session-e2e ${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}\n`);
