import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { inspectMcpServer } from "../src/backend/mcp-probe";

const NEWER_VERSION = "2026-07-28";
const AUTHORIZATION = "Bearer local-test-key";

type OlderHandshake = "works" | "invalid length" | "web page" | 400 | 401 | 404 | 405 | 500;

interface ProbeCase {
  name: string;
  older: OlderHandshake;
  newerWorks: boolean;
  error: string | null;
  triesNewer: boolean;
}

const incompatible = sourceText("error.backend.mcpServerIncompatible");
const cases: ProbeCase[] = [
  { name: "the older handshake works", older: "works", newerWorks: true, error: null, triesNewer: false },
  {
    name: "the older handshake gets an invalid length",
    older: "invalid length",
    newerWorks: true,
    error: null,
    triesNewer: true,
  },
  { name: "the older handshake gets 405", older: 405, newerWorks: true, error: null, triesNewer: true },
  { name: "the older handshake gets 400", older: 400, newerWorks: true, error: null, triesNewer: true },
  {
    name: "both handshakes fail",
    older: "invalid length",
    newerWorks: false,
    error: incompatible,
    triesNewer: true,
  },
  { name: "a web page", older: "web page", newerWorks: false, error: incompatible, triesNewer: true },
  {
    name: "a refused key",
    older: 401,
    newerWorks: true,
    error: sourceText("error.backend.mcpServerHttpCredentials", { status: 401 }),
    triesNewer: false,
  },
  {
    name: "a wrong path",
    older: 404,
    newerWorks: true,
    error: sourceText("error.backend.mcpServerHttpUrl", { status: 404 }),
    triesNewer: false,
  },
  {
    name: "a server error",
    older: 500,
    newerWorks: true,
    error: sourceText("error.backend.mcpServerTemporaryFailure", { host: "127.0.0.1" }),
    triesNewer: false,
  },
];

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function answer(response: ServerResponse, status: number, body?: unknown) {
  response.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

function answerWebPage(response: ServerResponse) {
  response.writeHead(200, { "content-type": "text/html" });
  response.end("<h1>Not an MCP server</h1>");
}

const TOOLS = { tools: [{ name: "session", inputSchema: { type: "object" } }] };
const CACHE = { resultType: "complete", ttlMs: 0, cacheScope: "private" };

function newerResult(method: string) {
  return method === "server/discover"
    ? {
        ...CACHE,
        supportedVersions: [NEWER_VERSION],
        capabilities: { tools: {} },
        serverInfo: { name: "fake-mcp", version: "1" },
      }
    : { ...CACHE, ...TOOLS };
}

async function runCases() {
  let current: ProbeCase | undefined;
  const received: Array<{ method: string; newer: boolean; authorized: boolean }> = [];

  const server = createServer((request, response) => {
    void (async () => {
      const body = await readBody(request);
      if (!current || request.method !== "POST") return answer(response, 405);
      const message = JSON.parse(body);
      const newer = request.headers["mcp-protocol-version"] === NEWER_VERSION;
      received.push({ method: message.method, newer, authorized: request.headers.authorization === AUTHORIZATION });
      const { older, newerWorks } = current;
      if (older === "web page") return answerWebPage(response);
      if (newer) {
        if (!newerWorks) return answer(response, 404);
        return answer(response, 200, { jsonrpc: "2.0", id: message.id, result: newerResult(message.method) });
      }
      if (typeof older === "number") return answer(response, older);
      if (!("id" in message)) {
        if (older === "works") return answer(response, 202);
        response.socket?.end("HTTP/1.1 202 Accepted\r\nContent-Length: -1\r\n\r\n");
        return;
      }
      const result =
        message.method === "initialize"
          ? {
              protocolVersion: message.params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "fake-mcp", version: "1" },
            }
          : TOOLS;
      answer(response, 200, { jsonrpc: "2.0", id: message.id, result });
    })();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The fake MCP server has no port.");

  const config: McpServerConfig = {
    id: "probe-newer-handshake",
    name: "probe-newer-handshake",
    enabled: true,
    transport: "http",
    url: `http://127.0.0.1:${address.port}/mcp`,
    headers: [{ key: "Authorization", value: AUTHORIZATION }],
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
  };

  const results = [];
  try {
    for (const testCase of cases) {
      current = testCase;
      received.length = 0;
      const outcome = await Effect.runPromise(inspectMcpServer(config, 10_000));
      const triedNewer = received.some(({ newer }) => newer);
      results.push({
        name: testCase.name,
        error: outcome.error,
        tools: outcome.tools,
        triedNewer,
        received: received.map(({ method }) => method),
      });
      assert.equal(outcome.error, testCase.error, testCase.name);
      assert.deepEqual(outcome.tools, testCase.error === null ? ["session"] : [], testCase.name);
      assert.equal(triedNewer, testCase.triesNewer, `${testCase.name}: the newer handshake`);
      assert.ok(
        received.every(({ authorized }) => authorized),
        `${testCase.name}: each request has the key`,
      );
    }
  } finally {
    server.close();
    server.closeAllConnections();
    const report = join(process.cwd(), "report.json");
    writeFileSync(report, `${JSON.stringify({ node: process.version, results }, null, 2)}\n`);
    process.stdout.write(`mcp-probe-newer-handshake-e2e: ${results.length} cases ran. Report: ${report}\n`);
  }
}

function runInNode() {
  const out = resolve(import.meta.dirname, "..", ".openbot-build", "mcp-probe-newer-handshake");
  const bundle = join(out, "probe.mjs");
  mkdirSync(out, { recursive: true });
  const built = spawnSync("bun", ["build", import.meta.filename, "--target=node", `--outfile=${bundle}`], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (built.status !== 0) throw new Error("The test could not be built for Node.");
  process.exitCode = spawnSync("node", [bundle], { cwd: out, stdio: "inherit" }).status ?? 1;
}

if (process.versions.bun) runInNode();
else await runCases();
