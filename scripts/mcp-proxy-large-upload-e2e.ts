import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createServer,
  request as httpRequest,
  type RequestListener,
  type Server,
  type ServerResponse,
} from "node:http";
import { connect, type Socket } from "node:net";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { EnvHttpProxyAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { McpOAuthProxy, mcpOAuthProxyRoute } from "../src/backend/mcp-oauth-proxy";

const OUTPUT = resolve(import.meta.dirname, "../.openbot-build/mcp-proxy-large-upload-e2e");
const HEADER_LIMIT_MS = 1_000;
const SMALL_BYTES = 10 * 1024;
const LARGE_BYTES = 45 * 1024 * 1024;
const MCP_HOST = "mcp.internal.invalid";

async function listen(handler: RequestListener): Promise<{ server: Server; port: number }> {
  const server = createServer(handler);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { server, port: address.port };
}

function post(url: string, bearer: string, bytes: number): Promise<{ status: number; text: string }> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "upload", arguments: { file: "a".repeat(bytes) } },
  });
  return new Promise((done, reject) => {
    const request = httpRequest(
      url,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearer}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (response) => {
        const parts: Buffer[] = [];
        response.on("data", (part: Buffer) => parts.push(part));
        response.on("end", () =>
          done({ status: response.statusCode ?? 0, text: Buffer.concat(parts).toString("utf8") }),
        );
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}

function errorCode(error: unknown): string | null {
  return error instanceof Error && isDynamicRecord(error.cause) ? String(error.cause.code) : null;
}

const received: number[] = [];
let hold: ((answer: () => void) => void) | null = null;
const mcp = await listen((request, response: ServerResponse) => {
  let bytes = 0;
  request.on("data", (part: Buffer) => {
    bytes += part.length;
  });
  request.on("end", () => {
    if (request.url === "/never") return;
    received.push(bytes);
    const answer = () => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { bytes } }));
    };
    if (hold) hold(answer);
    else answer();
  });
});

let tunnels = 0;
const network = await listen((_request, response) => {
  response.writeHead(501);
  response.end();
});
network.server.on("connect", (_request, client: Socket) => {
  tunnels += 1;
  const upstream = connect(mcp.port, "127.0.0.1", () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});

const url = `http://${MCP_HOST}/mcp`;
const proxy = new McpOAuthProxy({
  settings: null,
  target: () => Effect.succeed({ url, headers: [], token: "e2e-access" }),
  refresh: () => Effect.succeed(null),
  scopeRefused: () => Effect.succeed("sign-in"),
  signInEnded: () => false,
  signInNeeded: () => false,
});
const appDispatcher = getGlobalDispatcher();
const networkAgent = new EnvHttpProxyAgent({
  httpProxy: `http://127.0.0.1:${network.port}`,
  noProxy: "",
  headersTimeout: HEADER_LIMIT_MS,
});
setGlobalDispatcher(networkAgent);
try {
  const route = await runCauseEffect(proxy.route(mcpOAuthProxyRoute("media", url)));
  for (const bytes of [SMALL_BYTES, LARGE_BYTES]) {
    const answer = await post(route.url, route.bearer, bytes);
    assert.equal(answer.status, 200, `${bytes} bytes did not go through the network proxy: ${answer.text}`);
    assert.ok((received.at(-1) ?? 0) > bytes, "The MCP server did not get the whole body.");
  }
  assert.ok(tunnels > 0, "The network proxy saw no request.");

  const held = new Promise<() => void>((done) => {
    hold = done;
  });
  const slow = post(route.url, route.bearer, LARGE_BYTES);
  const answerSlow = await held;
  const limit = await fetch(`http://${MCP_HOST}/never`, { method: "POST", body: "x" }).then(() => null, errorCode);
  assert.equal(limit, "UND_ERR_HEADERS_TIMEOUT", "The header limit of fetch did not end a request.");
  answerSlow();
  const slowAnswer = await slow;
  assert.equal(slowAnswer.status, 200, `The header limit of fetch ended the large upload: ${slowAnswer.text}`);

  const report = {
    passed: true,
    networkProxy: { small: SMALL_BYTES, large: LARGE_BYTES, received, tunnels },
    largeUploadOutlivesHeaderLimit: { fetchLimitMs: HEADER_LIMIT_MS, otherRequest: limit, upload: slowAnswer.status },
  };
  await mkdir(OUTPUT, { recursive: true });
  await writeFile(join(OUTPUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`PASS. Report: ${join(OUTPUT, "report.json")}\n`);
} finally {
  await runCauseEffect(proxy.close());
  setGlobalDispatcher(appDispatcher);
  await networkAgent.destroy();
  for (const { server } of [mcp, network]) {
    server.closeAllConnections();
    server.close();
  }
}
