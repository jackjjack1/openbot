import assert from "node:assert/strict";
import { connect } from "node:net";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  type DynamicToolNamespace,
  LocalMcpBridge,
  type LocalMcpSession,
  type LocalMcpTrace,
} from "../src/backend/local-mcp-bridge";
import { isRecord, PROVIDER_STOPPED_WAITING } from "../src/backend/protocol";
import { writeProviderReport } from "./provider-fakes/host";

const calls: string[] = [];
const refusals: string[] = [];
const report: { passed: boolean; calls: string[]; refusals: string[]; trace?: LocalMcpTrace } = {
  calls,
  refusals,
  passed: false,
};
const identity = {
  name: "whoami",
  type: "function" as const,
  inputSchema: { properties: {}, type: "object" as const },
};
const namespace: DynamicToolNamespace = { tools: [identity], name: "openbot", type: "namespace" };
const turns = new Map<string, string | null>();
const bridge = new LocalMcpBridge();
function open(id: string, cwd?: string) {
  const current = () => turns.get(id) ?? null;
  const session = bridge.createSession(
    id,
    [namespace],
    current,
    ({ threadId }) => {
      const result = { type: "inputText" as const, text: threadId };
      return Effect.succeed({ contentItems: [result], success: true });
    },
    cwd,
  );
  return runCauseEffect(session);
}

function authorization({ servers }: LocalMcpSession) {
  const credential = servers[0]?.headers.find(({ name }) => name === "Authorization")?.value;
  assert.ok(credential, "The MCP connection must supply its bearer token.");
  return credential;
}

function asTransport(inner: {
  start(): Promise<void>;
  send: Transport["send"];
  close(): Promise<void>;
  onclose?: (() => void) | undefined;
  onerror?: ((error: Error) => void) | undefined;
  onmessage?: Transport["onmessage"] | undefined;
  setProtocolVersion?: ((version: string) => void) | undefined;
}): Transport {
  const transport: Transport = {
    start: () => {
      inner.onclose = () => transport.onclose?.();
      inner.onerror = (error) => transport.onerror?.(error);
      inner.onmessage = (message, extra) => transport.onmessage?.(message, extra);
      return inner.start();
    },
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
    setProtocolVersion: (version) => inner.setProtocolVersion?.(version),
  };
  return transport;
}

async function whoami(session: LocalMcpSession, caller?: string): Promise<string> {
  const [server] = session.servers;
  assert.ok(server);
  const credentials = { Authorization: authorization(session) };
  const connection = new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: credentials } });
  const client = new Client({ version: "1.0.0", name: "e2e-opencode" });
  try {
    await client.connect(asTransport(connection));
    const result = await client.callTool({
      name: "whoami",
      arguments: {},
      ...(caller === undefined ? {} : { _meta: { "ai.opencode/sessionID": caller } }),
    });
    const part = Array.isArray(result.content) && result.content[0];
    const answer = isRecord(part) && typeof part.text === "string" ? part.text : "";
    calls.push(answer);
    return answer;
  } finally {
    await client.close().catch(() => undefined);
  }
}

function withToken(session: LocalMcpSession, token: string): LocalMcpSession {
  const [server] = session.servers;
  assert.ok(server);
  const headers = [{ value: token, name: "Authorization" }];
  return { ...session, servers: [{ ...server, headers }] };
}

async function refused(session: LocalMcpSession) {
  return whoami(session).then(
    () => false,
    (cause) => {
      const reason = redactText(String(cause));
      refusals.push(reason);
      return reason.includes("unauthorized");
    },
  );
}

async function untilTrue(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, "The bridge did not reach the expected state.");
    await new Promise((done) => setImmediate(done));
  }
}

async function checkDirectory() {
  const path = "/agents/borae";
  const a = "thread-first";
  const b = "thread-second";
  const first = await open(a, path);
  const second = await open(b, path);
  const token = authorization(first);
  assert.ok(token === authorization(second), "Chats in one directory must share credentials.");
  for (const [active, idle, connection, turn] of [
    [a, b, second, "turn-1"],
    [b, a, first, "turn-2"],
  ] as const) {
    turns.set(idle, null);
    turns.set(active, turn);
    assert.equal(await whoami(connection), active);
  }
  turns.set(a, "turn-1b");
  assert.equal(await whoami(first, b), b);
  assert.equal(await whoami(second, a), a);
  turns.set(a, null);
  turns.set(b, null);
  second.close();
  turns.set(a, "turn-3");
  assert.equal(await whoami(first), a);
  const renamed = "thread-first-renamed";
  first.setThreadId(renamed);
  turns.set(renamed, "turn-4");
  assert.equal(await whoami(first), renamed);
  first.close();
  assert.ok(await refused(first));
  const next = await open("thread-third", path);
  assert.ok(authorization(next) === token);
  next.close();
}

async function checkIsolation() {
  const own = await open("thread-own");
  const other = await open("thread-other");
  assert.ok(authorization(own) !== authorization(other));
  other.close();
  assert.equal(await whoami(own), "thread-own");
  own.close();
  const directories = [await open("thread-left", "/agents/left"), await open("thread-right", "/agents/right")];
  assert.equal(new Set(directories.map(authorization)).size, directories.length);
  for (const session of directories) session.close();
}

try {
  await checkDirectory();
  await checkIsolation();
  const slow = await open("thread-slow", "/agents/slow");
  const firstToken = authorization(slow);
  assert.equal(slow.dropped(Date.now(), 30_000), false, "A session request that just left has not given up.");
  assert.equal(slow.dropped(Date.now() - 31_000, 30_000), true, "A server not listed by the limit is given up.");
  const joiner = await open("thread-joiner", "/agents/slow");
  const secondToken = authorization(joiner);
  assert.notEqual(secondToken, firstToken, "A chat that joins a given-up server gets a new token.");
  assert.equal(slow.dropped(Date.now() - 31_000, 30_000), false, "Only the session that sent a token judges it.");
  assert.equal(joiner.dropped(Date.now() - 31_000, 30_000), true, "The joiner judges its own token.");
  const renewed = joiner.renew();
  const thirdToken = authorization(joiner);
  assert.equal(renewed, joiner.servers, "A renew changes the session's servers in place.");
  assert.notEqual(thirdToken, secondToken, "A renew of a given-up server makes a new token.");
  slow.renew();
  assert.equal(authorization(slow), thirdToken, "A renew gives each session of the folder the newest token.");
  turns.set("thread-slow", "turn-slow");
  for (const token of [firstToken, secondToken, thirdToken])
    assert.equal(await whoami(withToken(slow, token)), "thread-slow", "Each token of the folder reaches its sessions.");
  turns.set("thread-slow", null);
  slow.close();
  joiner.close();
  for (const token of [firstToken, secondToken, thirdToken])
    assert.ok(await refused(withToken(slow, token)), "All tokens end with the last session in the directory.");
  const back = await open("thread-back", "/agents/slow");
  assert.equal(authorization(back), thirdToken, "A directory that opens again gets its newest token.");
  assert.equal(await refused(withToken(back, firstToken)), true, "An older token stays refused after the reopen.");
  assert.equal(back.dropped(Date.now() - 31_000, 30_000), true, "A server not listed by the limit is given up.");
  back.close();
  const fresh = await open("thread-fresh", "/agents/slow");
  assert.notEqual(authorization(fresh), thirdToken, "A given-up directory gets a new token when it opens again.");
  fresh.close();

  const traced = await open("thread-traced", "/agents/traced");
  const tracedFrom = Date.now();
  const before = traced.trace(tracedFrom);
  turns.set("thread-traced", "turn-traced");
  assert.equal(await whoami(traced), "thread-traced", "The traced session gets its call.");
  turns.set("thread-traced", null);
  const url = traced.servers[0]?.url ?? "";
  assert.equal((await fetch(url, { method: "POST" })).status, 401, "A request without a token is refused.");
  assert.equal(
    (await fetch(url, { method: "POST", headers: { Authorization: "Bearer wrong" } })).status,
    401,
    "A request with a wrong token is refused.",
  );
  assert.equal(
    (await fetch(url, { method: "POST", headers: { Authorization: "Basic wrong" } })).status,
    401,
    "A request without a Bearer token is refused.",
  );
  const silent = connect(traced.trace(0).port ?? 0, "127.0.0.1");
  await untilTrue(() => traced.trace(tracedFrom).connectionsWithoutRequest === 1);
  silent.destroy();
  await untilTrue(() => traced.trace(tracedFrom).closedWithoutRequest === 1);
  const trace = traced.trace(tracedFrom);
  report.trace = trace;
  assert.equal(trace.connectionsWithoutRequest, 0, "A closed silent connection is no longer open.");
  const requests = trace.servers[0]?.requests ?? [];
  assert.ok(traced.trace(0).connections > 0, "The trace counts connections.");
  assert.equal(traced.trace(Date.now() + 1).connections, 0, "The trace counts no connection before its start.");
  for (const kind of ["refusedWithoutHeader", "refusedWrongToken", "refusedNotBearer"] as const)
    assert.equal(trace[kind] - before[kind], 1, `The trace counts one more ${kind} request.`);
  assert.equal(trace.servers[0]?.listed, false, "The trace shows that no tool list was asked for.");
  for (const expected of [/ POST initialize 200 in \d+ms$/, / POST tools\/call 200 in \d+ms$/])
    assert.ok(
      requests.some((request) => expected.test(request)),
      `The trace has a request like ${expected}: ${requests.join("; ")}`,
    );
  const serialized = JSON.stringify(trace);
  assert.ok(!serialized.includes(authorization(traced).slice(7)), "The trace does not contain the token.");
  traced.close();

  const jsonSession = await open("thread-json", "/agents/json");
  const jsonUrl = jsonSession.servers[0]?.url ?? "";
  const jsonAuth = authorization(jsonSession);
  const mcpHeaders = {
    Authorization: jsonAuth,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  const discoverResponse = await fetch(jsonUrl, {
    method: "POST",
    headers: { ...mcpHeaders, "MCP-Protocol-Version": "2026-07-28" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: {} }),
  });
  assert.equal(discoverResponse.status, 200, "A server/discover probe returns HTTP 200.");
  assert.match(
    discoverResponse.headers.get("content-type") ?? "",
    /^application\/json\b/i,
    "A server/discover probe answers as JSON.",
  );
  assert.deepEqual(await discoverResponse.json(), {
    jsonrpc: "2.0",
    id: 1,
    error: { code: -32601, message: "Method not found" },
  });

  const initResponse = await fetch(jsonUrl, {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { clientInfo: { name: "e2e-client", version: "1.0.0" }, protocolVersion: "2025-11-25", capabilities: {} },
    }),
  });
  assert.equal(initResponse.status, 200, "Initialize returns HTTP 200.");
  assert.match(
    initResponse.headers.get("content-type") ?? "",
    /^application\/json\b/i,
    "Initialize answers as JSON instead of SSE.",
  );
  const initPayload = await initResponse.json();
  assert.equal(isRecord(initPayload) ? initPayload.id : null, 2, "Initialize carries the request id.");

  const listResponse = await fetch(jsonUrl, {
    method: "POST",
    headers: { ...mcpHeaders, "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
  });
  assert.equal(listResponse.status, 200, "List tools returns HTTP 200.");
  assert.match(listResponse.headers.get("content-type") ?? "", /^application\/json\b/i, "List tools answers as JSON.");

  const listPayload = await listResponse.json();
  assert.equal(isRecord(listPayload) ? listPayload.id : null, 3, "List tools carries the request id.");

  turns.set("thread-json", "turn-json");
  const callResponse = await fetch(jsonUrl, {
    method: "POST",
    headers: { ...mcpHeaders, "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "whoami", arguments: {} } }),
  });
  assert.equal(callResponse.status, 200, "A tool call without a progress token returns HTTP 200.");
  assert.match(
    callResponse.headers.get("content-type") ?? "",
    /^application\/json\b/i,
    "A tool call without a progress token answers as JSON.",
  );
  const callPayload = await callResponse.json();
  assert.equal(isRecord(callPayload) ? callPayload.id : null, 4, "A plain tool call carries the request id.");

  const progressCallResponse = await fetch(jsonUrl, {
    method: "POST",
    headers: { ...mcpHeaders, "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "whoami", arguments: {}, _meta: { progressToken: "tok-1" } },
    }),
  });
  assert.equal(progressCallResponse.status, 200, "A tool call with a progress token returns HTTP 200.");
  assert.match(
    progressCallResponse.headers.get("content-type") ?? "",
    /^text\/event-stream\b/i,
    "A tool call with a progress token streams over SSE.",
  );
  await progressCallResponse.text();
  turns.set("thread-json", null);
  jsonSession.close();

  const detachTimes: Array<number | undefined> = [];
  const quietSession = await runCauseEffect(
    bridge.createSession(
      "thread-no-progress",
      [namespace],
      () => "turn-no-progress",
      (_call, _signal, detachAfterMs) => {
        detachTimes.push(detachAfterMs);
        return Effect.succeed({ success: true, contentItems: [{ type: "inputText", text: "quiet" }] });
      },
      undefined,
      false,
    ),
  );
  const quietResponse = await fetch(quietSession.servers[0]?.url ?? "", {
    method: "POST",
    headers: { ...mcpHeaders, Authorization: authorization(quietSession), "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "whoami", arguments: {}, _meta: { progressToken: "tok-2" } },
    }),
  });
  assert.match(
    quietResponse.headers.get("content-type") ?? "",
    /^application\/json\b/i,
    "A client that ignores progress gets a JSON reply, also with a progress token.",
  );
  assert.deepEqual(
    await quietResponse.json(),
    { jsonrpc: "2.0", id: 7, result: { isError: false, content: [{ type: "text", text: "quiet" }] } },
    "The JSON reply carries the tool result.",
  );
  assert.deepEqual(detachTimes, [undefined], "A progress token still means that a question can wait in its call.");
  quietSession.close();

  let disconnectReason: unknown;
  let callStarted = false;
  const disconnectSession = await runCauseEffect(
    bridge.createSession(
      "thread-disconnect",
      [namespace],
      () => "turn-disconnect",
      (_call, signal) =>
        Effect.callback((resume) => {
          callStarted = true;
          signal.addEventListener(
            "abort",
            () => {
              disconnectReason = signal.reason;
              resume(Effect.succeed({ success: false, contentItems: [{ type: "inputText", text: "aborted" }] }));
            },
            { once: true },
          );
        }),
    ),
  );
  const disconnectController = new AbortController();
  const pendingDisconnect = fetch(disconnectSession.servers[0]?.url ?? "", {
    method: "POST",
    headers: {
      Authorization: authorization(disconnectSession),
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "whoami", arguments: {} } }),
    signal: disconnectController.signal,
  }).catch(() => undefined);
  await untilTrue(() => callStarted);
  disconnectController.abort();
  await pendingDisconnect;
  await untilTrue(() => disconnectReason !== undefined);
  assert.equal(
    disconnectReason,
    PROVIDER_STOPPED_WAITING,
    "A client disconnect during a JSON-mode tool call aborts the handler as stopped waiting.",
  );
  disconnectSession.close();

  report.passed = true;
} finally {
  await runCauseEffect(bridge.close());
  const directory = resolve(import.meta.dirname, "../.openbot-build/acp-mcp-shared-token-e2e");
  process.stdout.write(await writeProviderReport(directory, report));
}
