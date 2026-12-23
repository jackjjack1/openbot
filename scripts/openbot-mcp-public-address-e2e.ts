import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createSocket, type Socket } from "node:dgram";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { McpManagementInput } from "@openbot/contracts/openbot-mcp";
import { decodeMcpManagementState } from "@openbot/contracts/openbot-mcp";
import { MCP_RELAY_PATH } from "@openbot/contracts/signal-protocol/mcp-relay";
import { REMOTE_TICKET_AUDIENCE, REMOTE_TICKET_PROTOCOL_VERSION } from "@openbot/contracts/signal-protocol/ticket";
import { WEBHOOK_EVENTS_PATH, WEBHOOK_ROUTE_AUDIENCE } from "@openbot/contracts/signal-protocol/webhook-route";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect } from "effect";
import { exportJWK, type JWTPayload, SignJWT } from "jose";
import WebSocket from "ws";
import { OpenBotMcpServer } from "../src/main/openbot-mcp-server";
import { RemoteWorkflowError } from "../src/main/remote-service-effects";
import { SignalIngress } from "../src/main/signal-ingress";
import { WebhookRelay } from "../src/main/webhook-relay";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".openbot-build/openbot-mcp-public-address");
const ENTRY_HOST = "signal.entry.test";
const HOST_ID = "host-mcp-public";
const SLOW_REPLY_MS = 32_000;
const SLOW_HOST_ID = "host-slow-link";
const SLOW_ROUTE = "mcp-slow-link";
const SLOW_ID = "slow-reply";
const logger = createOpenBotLogger("openbot-mcp-public-address-e2e");
const SESSION_SECRET = randomBytes(32).toString("base64url");
const AUTH_WEBHOOK_SECRET = randomBytes(32).toString("base64url");

const checks: { name: string; passed: boolean; evidence: string }[] = [];

async function check(name: string, run: () => Promise<string>) {
  const started = Date.now();
  try {
    checks.push({ name, passed: true, evidence: await run() });
    logger.info(`PASS ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    const evidence = error instanceof Error ? error.message : String(error);
    checks.push({ name, passed: false, evidence });
    logger.error(`FAIL ${name}: ${evidence}`);
  }
}

function expect(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function until(predicate: () => boolean | Promise<boolean>, label: string, limit = 20_000) {
  const deadline = Date.now() + limit;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}.`);
    await new Promise((wake) => setTimeout(wake, 50));
  }
}

function freePort(): Promise<number> {
  return new Promise((done, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? done(address.port) : reject(new Error("No port."))));
    });
  });
}

function bindUdp(onMessage: (socket: Socket, message: Buffer, port: number, address: string) => void) {
  const socket = createSocket("udp4");
  socket.on("message", (message, sender) => onMessage(socket, message, sender.port, sender.address));
  return new Promise<Socket>((done) => socket.bind(0, "127.0.0.1", () => done(socket)));
}

const turn = await bindUdp((socket, request, port, address) => {
  if (request.length < 20) return;
  const header = Buffer.alloc(20);
  header.writeUInt16BE(request.readUInt16BE(0) | 0x0100, 0);
  request.copy(header, 4, 4, 20);
  socket.send(header, port, address);
});
const dns = await bindUdp((socket, query, port, address) => {
  let offset = 12;
  while (offset < query.length && query[offset] !== 0) offset += 1 + (query[offset] ?? 0);
  const end = offset + 5;
  if (end > query.length) return;
  const isA = query.readUInt16BE(offset + 1) === 1;
  const header = Buffer.alloc(12);
  query.copy(header, 0, 0, 2);
  header.writeUInt16BE(0x8180, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(isA ? 1 : 0, 6);
  const answer = Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 0, 0, 4, 192, 0, 2, 1]);
  socket.send(Buffer.concat([header, query.subarray(12, end), ...(isA ? [answer] : [])]), port, address);
});

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const publicJwk = { ...(await exportJWK(publicKey)), kid: "mcp-1", alg: "ES256", use: "sig" };

function sign(claims: JWTPayload, audience: string) {
  const now = Math.floor(Date.now() / 1_000);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "mcp-1" })
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(privateKey);
}

const hostTicket = (hostId: string) =>
  sign(
    {
      jti: randomUUID(),
      sessionId: `session-${randomUUID()}`,
      hostId,
      userId: "owner",
      membershipId: `${hostId}:host`,
      role: "host",
      authEpoch: 1,
      protocolMinimum: REMOTE_TICKET_PROTOCOL_VERSION,
      protocolMaximum: REMOTE_TICKET_PROTOCOL_VERSION,
      sessionExpiresAt: Math.floor(Date.now() / 1_000) + 86_400,
    },
    REMOTE_TICKET_AUDIENCE,
  );

const linkedRoutes = new Map<string, number>();
const wakes: string[] = [];
const [aPort, aHealth, bPort, bHealth] = await Promise.all([freePort(), freePort(), freePort(), freePort()]);
const homeA = { id: "a", url: `http://127.0.0.1:${aPort}` };

const plane = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const payload = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    const answer = (status: number, value: unknown) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (request.url === "/v2/remote/webhook-route/validate")
      return answer(200, { routes: payload.routes.map((route: { id: string }) => route.id) });
    if (request.url === "/v2/remote/route-wake") {
      if (payload.wake === true) wakes.push(String(payload.route?.routeId));
      return answer(200, { hostId: HOST_ID, state: "starting", home: homeA });
    }
    return answer(200, { valid: true });
  });
});
await new Promise<void>((done) => plane.listen(0, "127.0.0.1", done));
const planeAddress = plane.address();
if (!planeAddress || typeof planeAddress === "string") throw new Error("No control plane port.");

const output: string[] = [];
function spawnHome(id: string, port: number, health: number, ipv4: string): ChildProcess {
  const child = spawn("bun", [resolve(ROOT, "remote/api/src/index.ts")], {
    cwd: resolve(ROOT, "remote/api"),
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      REMOTE_SIGNAL_HOST: "127.0.0.1",
      REMOTE_SIGNAL_PORT: String(port),
      REMOTE_HEALTH_HOST: "127.0.0.1",
      REMOTE_HEALTH_PORT: String(health),
      REMOTE_TLS_DISABLED: "true",
      REMOTE_TICKET_PUBLIC_KEYS: JSON.stringify({ keys: [publicJwk] }),
      REMOTE_CONTROL_PLANE_URL: `http://127.0.0.1:${typeof planeAddress === "object" ? planeAddress?.port : 0}`,
      REMOTE_SESSION_SECRET: SESSION_SECRET,
      REMOTE_AUTH_WEBHOOK_SECRET: AUTH_WEBHOOK_SECRET,
      TURN_SHARED_SECRET: randomBytes(32).toString("base64url"),
      TURN_HOST: "127.0.0.1",
      TURN_PORT: String(turn.address().port),
      REMOTE_METRICS_TOKEN: randomBytes(32).toString("base64url"),
      SIGNAL_ID: id,
      SIGNAL_ENTRY_HOST: ENTRY_HOST,
      SIGNAL_PUBLIC_IPV4: ipv4,
      SIGNAL_ENTRY_TEST_DNS_SERVER: `127.0.0.1:${dns.address().port}`,
      SIGNAL_ENTRY_TEST_CHECK_SECONDS: "1",
      SIGNAL_INGRESS_FORWARD_TEST_LOOPBACK: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk: Buffer) => output.push(`[${id}] ${chunk.toString()}`));
  child.stderr?.on("data", (chunk: Buffer) => output.push(`[${id}] ${chunk.toString()}`));
  return child;
}

const homes = [spawnHome("a", aPort, aHealth, "192.0.2.1"), spawnHome("b", bPort, bHealth, "192.0.2.2")];
const root = await mkdtemp(join(tmpdir(), "openbot-mcp-public-"));

let descriptionBytes = 20;
let replyDelayMs = 0;
let hosted = true;
let activeRequests = 0;
const agent = (index: number) => ({
  id: `agent-${index}`,
  name: `Agent ${index}`,
  title: "Tester",
  description: "é".repeat(descriptionBytes / 2),
  skills: [],
  hiddenAt: null,
  status: "idle",
});

const stub = <Methods extends object>(methods: Methods) => Object.assign(Object.create(null), methods);

function startHost() {
  const ingress = new SignalIngress({
    hostId: () => HOST_ID,
    signedIn: () => true,
    issueTicket: () =>
      Effect.promise(async () => ({
        ticket: await hostTicket(HOST_ID),
        signalUrl: `ws://127.0.0.1:${aPort}/v1/signal`,
      })),
    issueWebhookRoute: () =>
      Effect.promise(() =>
        sign(
          { hid: HOST_ID, routes: [...linkedRoutes].map(([id, linkedAt]) => ({ id, linkedAt })) },
          WEBHOOK_ROUTE_AUDIENCE,
        ),
      ),
    issueSlackRoute: () => Effect.fail(new RemoteWorkflowError({ cause: new Error("unused") })),
    issueDiscordRoute: () => Effect.fail(new RemoteWorkflowError({ cause: new Error("unused") })),
    issueGitHubRoute: () => Effect.fail(new RemoteWorkflowError({ cause: new Error("unused") })),
  });
  const relay = new WebhookRelay({
    account: {
      registerWebhookRoute: (_hostId, routeId) =>
        Effect.sync(() => {
          if (!linkedRoutes.has(routeId)) linkedRoutes.set(routeId, Date.now());
        }),
      revokeWebhookRoute: (_hostId, routeId) =>
        Effect.sync(() => {
          linkedRoutes.delete(routeId);
        }),
      issueRemoteHostTicket: () => Effect.succeed({ signalUrl: `ws://127.0.0.1:${aPort}/v1/signal` }),
    },
    ingress,
    hostId: () => HOST_ID,
    ensureHost: () => Effect.succeed("unchanged"),
    connectAgain: () => Effect.void,
    domain: () => null,
  });
  const server = new OpenBotMcpServer(root, {
    agents: stub({
      listAgents: () => Array.from({ length: 60 }, (_, index) => agent(index)),
      taskWaitsForPerson: () => false,
      listQueue: () => ({ deliveries: [] }),
    }),
    mailbox: stub({ deliveriesForMember: () => [], getDelivery: () => null }),
    turnAnswer: () => null,
    hostId: () => HOST_ID,
    savePeer: () => Effect.succeed([]),
    removeServer: () => Effect.succeed([]),
    listServers: () => [],
    checkLink: () => Effect.succeed(null),
    linkRequest: () => Effect.succeed({ status: 502, body: "" }),
    publicAddress: {
      available: () => hosted,
      register: (routeId) => relay.registerMcpRoute(routeId),
      revoke: (routeId) => relay.revokeRoute(routeId),
      acquire: () => ingress.acquireWebhooks(),
      reconnect: () => ingress.reconnect(),
      ready: () => ingress.mcpReady(),
    },
  });
  ingress.handleMcp((delivery) =>
    Effect.gen(function* () {
      activeRequests += 1;
      const delay = delivery.body.includes(SLOW_ID) ? SLOW_REPLY_MS : replyDelayMs;
      if (delay > 0) yield* Effect.sleep(delay);
      return yield* server.handlePublicRequest(delivery);
    }).pipe(Effect.ensuring(Effect.sync(() => (activeRequests -= 1)))),
  );
  return {
    server,
    ingress,
    relay,
    manage: async (input: McpManagementInput) =>
      decodeMcpManagementState(await Effect.runPromise(server.manage(input))),
    stop: async () => {
      await Effect.runPromise(server.stop());
      await Effect.runPromise(ingress.dispose());
    },
  };
}

async function openSlowHost() {
  const socket = new WebSocket(`ws://127.0.0.1:${aPort}/v1/signal`);
  const closed = new Promise<string>((done) => socket.on("close", (code) => done(`closed ${code}`)));
  await new Promise((done) => socket.once("open", done));
  const ready = new Promise<void>((done) => {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === "webhook-ready") done();
      if (message.type !== "mcp-delivery") return;
      const answer = { type: "mcp-delivery-result", version: 1, requestId: message.requestId, status: 200 };
      socket.send(JSON.stringify({ ...answer, bodyBase64: Buffer.from("{}").toString("base64") }));
    });
  });
  socket.send(
    JSON.stringify({
      type: "hello",
      version: 1,
      peer: "ingress",
      token: await hostTicket(SLOW_HOST_ID),
      webhookRoute: await sign(
        { hid: SLOW_HOST_ID, routes: [{ id: SLOW_ROUTE, linkedAt: Date.now() }] },
        WEBHOOK_ROUTE_AUDIENCE,
      ),
      webhookFormats: ["url-token"],
      largeWebhookBodies: true,
      mcpRelay: true,
    }),
  );
  await ready;
  return {
    closed,
    pause: () => socket.pause(),
    resume: () => socket.resume(),
    close: () => socket.close(),
  };
}

const rpc = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
const post = (url: string, headers: Record<string, string>, body: string = rpc) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  });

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

async function callListAgents(url: string, apiKey: string) {
  const client = new Client({ name: "public-address-e2e", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
  });
  await client.connect(asTransport(transport));
  const { tools } = await client.listTools();
  const result = await client.callTool({ name: "list_agents", arguments: {} });
  await client.close();
  return { tools: tools.map((tool) => tool.name), result };
}

const grant = (name: string): Extract<McpManagementInput, { action: "create" }> => ({
  action: "create",
  name,
  agentIds: Array.from({ length: 60 }, (_, index) => `agent-${index}`),
  actions: ["tasks"],
  resourceIds: [],
  runsPerHour: 30,
});

let host = startHost();
try {
  for (const port of [aHealth, bHealth])
    await until(
      () =>
        fetch(`http://127.0.0.1:${port}/health/ready`).then(
          (response) => response.ok,
          () => false,
        ),
      "Signal is ready",
      30_000,
    );
  await until(() => output.join("").includes("OpenBot Signal is the entry."), "home a is the entry");
  await host.manage({ ...grant("local") });

  await check("The option shows only on a Cloud server", async () => {
    hosted = false;
    const local = await host.manage({ action: "list" });
    const refused = await host.manage({ ...grant("refused"), remoteKey: true }).then(
      () => false,
      () => true,
    );
    hosted = true;
    const cloud = await host.manage({ action: "list" });
    expect(local.publicRelay === undefined && refused, "A local server offers the public address.");
    expect(cloud.publicRelay === true && cloud.publicOrigin === undefined, "A Cloud server hides the public address.");
    expect(linkedRoutes.size === 0, "A route was linked before a key asked for it.");
    return "publicRelay is absent and creation is refused off Cloud; present on Cloud; no route is linked before use";
  });

  const created = await host.manage({ ...grant("muse"), remoteKey: true });
  const connection = created.connection;
  if (!connection) throw new Error("No connection was created.");
  const { url, apiKey } = connection;
  const viaB = url.replace(`:${aPort}`, `:${bPort}`);
  const auth = { Authorization: `Bearer ${apiKey}` };
  const routeId = url.split("/").at(-1) ?? "";
  const listed = (await host.manage({ action: "list" })).grants;

  await check("A new key works at once with the official MCP client", async () => {
    const { tools, result } = await callListAgents(url, apiKey);
    expect(tools.includes("start_task") && !result.isError, JSON.stringify(result).slice(0, 200));
    expect(listed.find((item) => item.name === "muse")?.url === url, "The list does not show the public address.");
    return `initialize, tools/list (${tools.length} tools) and list_agents through ${MCP_RELAY_PATH}`;
  });

  await check("A request to another Signal home reaches the server", async () => {
    const { result } = await callListAgents(viaB, apiKey);
    expect(!result.isError, JSON.stringify(result).slice(0, 200));
    return "home b forwarded each request to home a";
  });

  await check("A webhook routine added after a public key gets its events", async () => {
    const delivered: string[] = [];
    host.ingress.handleWebhooks((delivery) =>
      Effect.sync(() => {
        delivered.push(delivery.routeId);
        return { status: 202 as const };
      }),
    );
    const webhook = await Effect.runPromise(host.relay.registerRoute("first-routine"));
    host.relay.refresh();
    host.relay.setEnabled(true);
    const eventUrl = `${webhook}/${randomBytes(32).toString("base64url")}`;
    await until(async () => (await post(eventUrl, {}, "{}")).status === 200, "the first webhook event", 5_000);
    expect(delivered.includes("first-routine"), "The host got no event.");
    await until(async () => (await post(url, auth)).status === 200, "the key after the reconnect", 5_000);
    host.relay.setEnabled(false);
    await Effect.runPromise(host.relay.revokeRoute("first-routine"));
    host.ingress.handleWebhooks(null);
    return "the event reached the host, and the public key still works";
  });

  const slowBody = JSON.stringify({ jsonrpc: "2.0", id: SLOW_ID, method: "tools/list", params: {} });
  const slowReplies = Promise.all(
    [url, viaB].map((address) =>
      post(address, auth, slowBody).then(
        async (response) => `${response.status} ${(await response.text()).includes(SLOW_ID)}`,
        (error) => String(error),
      ),
    ),
  );
  await until(() => activeRequests === 2, "the slow requests reached the server");

  await check("Wrong keys and requests are refused", async () => {
    const localKey = (await readFile(join(root, "clients", "local"), "utf8")).trim();
    const statuses = {
      none: (await post(url, {})).status,
      wrong: (await post(url, { Authorization: `Bearer ${randomBytes(32).toString("base64url")}` })).status,
      local: (await post(url, { Authorization: `Bearer ${localKey}` })).status,
      browser: (await post(url, { ...auth, Origin: "https://example.org" })).status,
      notJson: (await post(url, { ...auth, "Content-Type": "text/plain" })).status,
      malformed: (await post(url, auth, "[")).status,
      large: (await post(url, auth, `"${"x".repeat(513 * 1024)}"`)).status,
      get: (await fetch(url, { headers: auth })).status,
      webhook: (await post(url.replace(MCP_RELAY_PATH, WEBHOOK_EVENTS_PATH), auth)).status,
    };
    const expected = {
      none: 401,
      wrong: 401,
      local: 401,
      browser: 403,
      notJson: 415,
      malformed: 400,
      large: 413,
      get: 405,
    };
    const actual = new Map(Object.entries(statuses));
    for (const [name, status] of Object.entries(expected))
      expect(actual.get(name) === status, `${name}: ${JSON.stringify(statuses)}`);
    expect(statuses.webhook >= 400, `webhook: ${statuses.webhook}`);
    return JSON.stringify(statuses);
  });

  await check("Large requests to a slow server do not close its socket", async () => {
    const slowHost = await openSlowHost();
    const slowUrl = `http://127.0.0.1:${aPort}${MCP_RELAY_PATH}/${SLOW_ROUTE}`;
    const large = JSON.stringify({ padding: "x".repeat(500 * 1024) });
    slowHost.pause();
    const requests = Array.from({ length: 16 }, () => post(slowUrl, auth, large).then((response) => response.status));
    const refused = await Promise.race([...requests.map((request) => request.then(String)), slowHost.closed]);
    const event = `http://127.0.0.1:${aPort}${WEBHOOK_EVENTS_PATH}/${SLOW_ROUTE}/${randomBytes(32).toString("base64url")}`;
    const webhookStatus = (await post(event, {}, large)).status;
    slowHost.resume();
    const statuses = await Promise.all(requests);
    const after = (await post(slowUrl, auth)).status;
    slowHost.close();
    expect(refused === "429", `first outcome: ${refused}`);
    expect(webhookStatus === 503 || webhookStatus === 504, `webhook while the socket is full: ${webhookStatus}`);
    expect(statuses.every((status) => status === 200 || status === 429) && statuses.includes(200), statuses.join());
    expect(after === 200, `after: ${after}`);
    return `${statuses.filter((status) => status === 200).length} of 16 large requests answered, the others got 429; a large webhook got ${webhookStatus}; the socket stayed open`;
  });

  await check("A linked server still gets answers, and has no public key", async () => {
    await host.manage({ action: "link", peerHostId: "peer-host", peerName: "Peer" });
    const linked = await Effect.runPromise(host.server.handleLink("peer-host", rpc));
    await host.manage({ action: "unlink", peerHostId: "peer-host" });
    const unlinked = await Effect.runPromise(host.server.handleLink("peer-host", rpc));
    expect(linked.status === 200 && linked.body.includes("start_task"), `linked: ${linked.status}`);
    expect(unlinked.status === 401, `unlinked: ${unlinked.status}`);
    return "linked 200 with tools; unlinked 401";
  });

  await check("The public key does not work at the local address", async () => {
    const port = (await readFile(join(root, "port"), "utf8")).trim();
    const status = (await post(`http://127.0.0.1:${port}/mcp`, auth)).status;
    expect(status === 401, `status ${status}`);
    return "401";
  });

  await check("A large reply arrives whole, and one over the limit is refused", async () => {
    descriptionBytes = 8_000;
    const { result } = await callListAgents(viaB, apiKey);
    const bytes = Buffer.byteLength(JSON.stringify(result));
    descriptionBytes = 20_000;
    const over = await post(
      url,
      auth,
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_agents", arguments: {} } }),
    );
    descriptionBytes = 20;
    expect(bytes > 500_000 && !JSON.stringify(result).includes("\uFFFD"), `${bytes} bytes`);
    expect(over.status === 502, `over the limit: ${over.status}`);
    return `${bytes} bytes through two homes with no damaged characters; over the limit 502`;
  });

  await check("Too many open requests get 429", async () => {
    replyDelayMs = 1_000;
    const open = Array.from({ length: 14 }, () => post(url, auth));
    await until(() => activeRequests === 16, "16 open requests");
    const extra = (await post(url, auth)).status;
    const statuses = (await Promise.all(open)).map((response) => response.status);
    replyDelayMs = 0;
    expect(extra === 429, `request 17: ${extra}`);
    expect(
      statuses.every((status) => status === 200),
      statuses.join(),
    );
    return "16 open requests; request 17 got 429; the others got 200";
  });

  await check("A client that leaves does not break the socket", async () => {
    replyDelayMs = 500;
    const abort = new AbortController();
    const left = fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: rpc,
      signal: abort.signal,
    }).catch(() => null);
    await until(() => activeRequests === 3, "the request reached the server");
    abort.abort();
    await left;
    await until(() => activeRequests === 2, "the server answered");
    replyDelayMs = 0;
    const status = (await post(url, auth)).status;
    expect(status === 200 && host.ingress.mcpReady(), `status ${status}`);
    return "the late reply was ignored and the next request got 200";
  });

  await check("A slow reply arrives on both homes", async () => {
    const replies = await slowReplies;
    expect(
      replies.every((reply) => reply === "200 true"),
      replies.join(" | "),
    );
    return `whole replies after ${SLOW_REPLY_MS} ms, directly and through home b`;
  });

  await check("The same address and key work after a restart", async () => {
    await host.stop();
    await until(async () => (await post(url, auth)).status === 503, "503 while the server is off");
    const offline = await post(url, auth);
    expect(offline.headers.get("retry-after") !== null, "No Retry-After.");
    await until(() => wakes.length > 0, "a wake request");
    host = startHost();
    await Effect.runPromise(host.server.start());
    await Effect.runPromise(host.server.resumePublicAddress());
    await until(async () => (await post(url, auth)).status === 200, "the key after the restart");
    return "503 with Retry-After and a wake request while off; 200 after the restart";
  });

  await check("Revoking a key stops it, and the last one removes the address", async () => {
    const second = await host.manage({ ...grant("second"), remoteKey: true });
    expect(second.connection?.url === url, "The second key has another address.");
    const secondAuth = { Authorization: `Bearer ${second.connection.apiKey}` };
    await host.manage({ action: "revoke", name: "muse" });
    const revoked = (await post(url, auth)).status;
    const kept = (await post(url, secondAuth)).status;
    await host.manage({ action: "revoke", name: "second" });
    expect(revoked === 401 && kept === 200, `revoked ${revoked}, other key ${kept}`);
    expect(linkedRoutes.size === 0 && !host.ingress.mcpReady(), "The address is still open.");
    await until(async () => (await post(url, secondAuth)).status === 503, "the closed address");
    return "revoked key 401, other key 200; after the last key the route is unlinked and the socket is closed";
  });

  const leaked = output.join("").includes(apiKey) || output.join("").includes(routeId);
  checks.push({
    name: "Signal does not log the key or the address",
    passed: !leaked,
    evidence: leaked ? "found" : "none",
  });
} catch (error) {
  checks.push({ name: "scenario", passed: false, evidence: error instanceof Error ? error.message : String(error) });
} finally {
  await host.stop().catch(() => undefined);
  for (const child of homes) child.kill("SIGTERM");
  plane.close();
  turn.close();
  dns.close();
  await rm(root, { recursive: true, force: true });
}

const passed = checks.length > 0 && checks.every((entry) => entry.passed);
mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, "report.json"),
  `${JSON.stringify({ passed, checks, output: passed ? [] : output.slice(-60) }, null, 2)}\n`,
);
logger.info(`${checks.filter((entry) => entry.passed).length}/${checks.length} checks passed.`);
process.exit(passed ? 0 : 1);
