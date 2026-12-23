import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server, type Socket } from "node:net";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { GITHUB_TOOL_SERVER_NETWORK_FAILURE } from "../src/backend/mcp-probe";
import { GitHubMcpProxy } from "../src/main/github-mcp-proxy";

const OUT = resolve(import.meta.dirname, "../.openbot-build/github-mcp-proxy-stall-e2e");
const AGENT_MCP_TIMEOUT_MS = 60_000;
const SECRET = "github-mcp-proxy-stall-e2e";

interface Attempt {
  status: number | null;
  body: string;
  elapsedMs: number;
}

interface ScenarioReport {
  name: string;
  passed: boolean;
  attempts: Attempt[];
  upstreamConnections: number;
  upstreamConnectionsClosed: number;
  error?: string;
}

interface Upstream {
  server: Server;
  sockets: Set<Socket>;
  counts: { connections: number; closed: number };
}

function trackSockets(server: Server, countConnection: boolean): Upstream {
  const upstream: Upstream = { server, sockets: new Set(), counts: { connections: 0, closed: 0 } };
  server.on("connection", (socket: Socket) => {
    upstream.sockets.add(socket);
    if (countConnection) upstream.counts.connections += 1;
    socket.once("close", () => {
      upstream.counts.closed += 1;
      upstream.sockets.delete(socket);
    });
  });
  return upstream;
}

function silentUpstream(): Upstream {
  const server = createServer((socket) => {
    socket.on("data", () => undefined);
  });
  return trackSockets(server, true);
}

function stalledInitializedUpstream(): Upstream {
  const server = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      const message = JSON.parse(body);
      if (!isDynamicRecord(message) || message.method !== "initialize") return;
      const params = isDynamicRecord(message.params) ? message.params : {};
      upstream.counts.connections += 1;
      response.writeHead(200, { "content-type": "application/json", "mcp-session-id": `stall-${message.id}` });
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: message.id,
          result: {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "stalled-initialized", version: "1" },
          },
        }),
      );
    });
  });
  const upstream = trackSockets(server, false);
  return upstream;
}

async function initialize(port: number): Promise<Attempt> {
  const started = performance.now();
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${SECRET}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stall-e2e", version: "1" } },
    }),
    signal: AbortSignal.timeout(AGENT_MCP_TIMEOUT_MS),
  }).then(
    async (answer) => ({ status: answer.status, body: await answer.text() }),
    (error: unknown) => ({ status: null, body: error instanceof Error ? error.name : String(error) }),
  );
  return { ...response, elapsedMs: Math.round(performance.now() - started) };
}

async function runScenario(name: string, upstream: Upstream): Promise<ScenarioReport> {
  await new Promise<void>((done) => upstream.server.listen(0, "127.0.0.1", done));
  const address = upstream.server.address();
  assert(address && typeof address !== "string");
  const proxy = new GitHubMcpProxy({
    upstreamUrl: `http://127.0.0.1:${address.port}/mcp/`,
    secret: () => SECRET,
    userToken: () => Effect.succeed("user-token"),
    repositoryToken: () => null,
    canRead: () => Effect.succeed(null),
    refused: () => Effect.void,
  });
  const report: ScenarioReport = {
    name,
    passed: false,
    attempts: [],
    upstreamConnections: 0,
    upstreamConnectionsClosed: 0,
  };
  try {
    const port = await Effect.runPromise(proxy.start(null));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await initialize(port);
      report.attempts.push(result);
      assert.equal(result.status, 502, `${name}: attempt ${attempt + 1} did not answer before the agent limit`);
      assert.equal(JSON.parse(result.body).error, GITHUB_TOOL_SERVER_NETWORK_FAILURE);
      assert(
        result.elapsedMs < AGENT_MCP_TIMEOUT_MS / 2,
        `${name}: attempt ${attempt + 1} took ${result.elapsedMs} ms`,
      );
    }
    report.upstreamConnections = upstream.counts.connections;
    report.upstreamConnectionsClosed = upstream.counts.closed;
    assert(upstream.counts.connections >= 2, `${name}: the second attempt did not open a new upstream connection`);
    assert(upstream.counts.closed >= 1, `${name}: the timed-out upstream connection stayed open`);
    report.passed = true;
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
  } finally {
    await Effect.runPromise(proxy.stop());
    for (const socket of upstream.sockets) socket.destroy();
    upstream.server.close();
  }
  return report;
}

const scenarios = [
  await runScenario("silent upstream", silentUpstream()),
  await runScenario("upstream holds notifications/initialized", stalledInitializedUpstream()),
];
const report = { passed: scenarios.every((scenario) => scenario.passed), scenarios };
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit(report.passed ? 0 : 1);
