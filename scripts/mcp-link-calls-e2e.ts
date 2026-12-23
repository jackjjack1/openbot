import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { decodeMcpLinkResult } from "@openbot/contracts/openbot-mcp";
import { OPENBOT_MCP_LINK_ROUTE } from "@openbot/contracts/team-protocol/openbot-mcp-v1";
import { sourceText } from "@openbot/i18n/source";
import { plugin } from "bun";
import { Effect } from "effect";
import { z } from "zod";
import type { OpenBotMcpOptions } from "../src/main/openbot-mcp-tools";

const OUT = resolve(import.meta.dirname, "../.openbot-build/mcp-link-calls-e2e");
const HOUR_MS = 3_600_000;
const RENEWAL_IN_3_SECONDS_MS = 33_000;
const CLIENT_FINGERPRINTS = { localFingerprint: "client", remoteFingerprint: "host" };
const HOST_FINGERPRINTS = { localFingerprint: "host", remoteFingerprint: "client" };

delete process.env.ELECTRON_RENDERER_URL;

plugin({
  name: "mcp-link-calls-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: { getPath: () => tmpdir(), getVersion: () => "0.0.0", isPackaged: false, on: () => undefined },
        BrowserWindow: class extends Inert {
          static getAllWindows() {
            return [];
          }
        },
        MessageChannelMain: class extends Inert {},
        Notification: class extends Inert {},
        clipboard: {},
        desktopCapturer: {},
        dialog: {},
        ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
        nativeImage: {},
        net: {},
        powerMonitor: { on: () => undefined },
        safeStorage: { isEncryptionAvailable: () => false },
        screen: {},
        session: {},
        shell: {},
        systemPreferences: {},
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { CentralAuthOperationError } = await import("../src/main/central-auth-effects");
const { OpenBotMcpServer } = await import("../src/main/openbot-mcp-server");
const { RemoteWorkflowError } = await import("../src/main/remote-service-effects");
const { TeamStore } = await import("../src/main/team-store");
const { TeamWebRtcBridge } = await import("../src/main/team-webrtc-bridge");
const { TeamWebRtcClientTransport } = await import("../src/main/team-webrtc-client-transport");
const { TeamWebRtcHostPeer } = await import("../src/main/team-webrtc-host-peer");

type Channel = "rpc" | "events" | "files" | "desktop";
type HostPeer = InstanceType<typeof TeamWebRtcHostPeer>;

interface LinkTicket {
  sessionId: string;
  hostId: string;
  userId: string;
  membershipId: string;
  authEpoch: number;
  sessionExpiresAt: number;
  role: "peer";
  clientPublicKey: string;
  peerHostId: string;
}

const channelClosed = () =>
  Effect.fail(new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.channelNotOpen")) }));

class EndedSession extends Error {
  readonly status = 404;
}

class LinkWire {
  readonly tickets = new Map<string, LinkTicket>();
  readonly client = new ClientBridge(this);
  readonly host = new HostBridge(this);
  dials = 0;
  refusedDials = 0;
  #peer: { id: string; host: HostPeer } | null = null;

  constructor(
    readonly hostId: string,
    readonly makePeer: (wire: LinkWire, peerId: string) => HostPeer,
  ) {}

  async dial(token: string): Promise<void> {
    this.dials += 1;
    if (this.refusedDials > 0) {
      this.refusedDials -= 1;
      this.client.emit("error", this.hostId, "ice_failed", "The connection failed.", true);
      return;
    }
    const ticket = this.tickets.get(token);
    assert.ok(ticket);
    this.close();
    const id = `peer-${this.dials}`;
    const host = this.makePeer(this, id);
    this.#peer = { id, host };
    await Effect.runPromise(host.incoming({ connectionId: randomUUID(), ...ticket }));
    this.host.emit("connected", id, HOST_FINGERPRINTS);
    this.client.emit("connected", this.hostId, CLIENT_FINGERPRINTS);
  }

  close(): void {
    const peer = this.#peer;
    this.#peer = null;
    if (!peer) return;
    this.host.emit("disconnected", peer.id);
    void Effect.runPromise(peer.host.drop()).catch(() => undefined);
  }

  cut(): void {
    this.close();
    this.client.emit("disconnected", this.hostId);
  }

  toHost(channel: Channel, data: string | ArrayBuffer) {
    const id = this.#peer?.id;
    if (!id) return channelClosed();
    return Effect.sync(() => queueMicrotask(() => this.host.emit("data", id, channel, data)));
  }

  toClient(peerId: string, channel: Channel, data: string | ArrayBuffer) {
    if (peerId !== this.#peer?.id) return channelClosed();
    return Effect.sync(() => queueMicrotask(() => this.client.emit("data", this.hostId, channel, data)));
  }
}

class ClientBridge extends TeamWebRtcBridge {
  constructor(readonly wire: LinkWire) {
    super();
  }
  override readonly start = () => Effect.void;
  override readonly prepareSignal = () => Effect.void;
  override readonly connect = ({ token }: { token: string }) =>
    Effect.sync(() => queueMicrotask(() => void this.wire.dial(token)));
  override readonly disconnect = () => Effect.sync(() => this.wire.close());
  override readonly send = (_hostId: string, channel: Channel, data: string | ArrayBuffer) =>
    this.wire.toHost(channel, data);
}

class HostBridge extends TeamWebRtcBridge {
  constructor(readonly wire: LinkWire) {
    super();
  }
  override readonly disconnectPeer = () => Effect.sync(() => this.wire.cut());
  override readonly send = (peerId: string, channel: Channel, data: string | ArrayBuffer) =>
    this.wire.toClient(peerId, channel, data);
}

function unexpected(): never {
  throw new Error("This check must not call this operation.");
}
const unused = () => Effect.die(new Error("Not used by this check."));

function mcpServer(root: string, own: string, extra: Partial<OpenBotMcpOptions> = {}) {
  const servers: McpServerConfig[] = [];
  const server = new OpenBotMcpServer(root, {
    agents: {
      listAgents: () => [],
      listQueue: unexpected,
      startTask: unexpected,
      sendMessage: unexpected,
      stopTask: unexpected,
      closeTask: unexpected,
      reopenTask: unexpected,
      taskWaitsForPerson: unexpected,
      on: unexpected,
      off: unexpected,
    },
    mailbox: {
      getDelivery: unexpected,
      deliveryForKey: unexpected,
      taskIdForDelivery: unexpected,
      senderMember: unexpected,
      deliveriesForMember: () => [],
      prepareImportedAttachments: unexpected,
      discardDraft: unexpected,
      resolveAttachment: unexpected,
    },
    turnAnswer: unexpected,
    hostId: () => own,
    checkLink: () => Effect.succeed(null),
    linkRequest: unused,
    listServers: () => servers,
    savePeer: ({ config }) =>
      Effect.sync(() => {
        servers.push({ ...config, id: "saved" });
        return servers;
      }),
    removeServer: () =>
      Effect.sync(() => {
        servers.pop();
        return servers;
      }),
    ...extra,
  });
  return { server, servers };
}

const answerSchema = z.object({
  id: z.string(),
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })) }),
});

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const root = await mkdtemp(join(tmpdir(), "openbot-mcp-link-calls-"));
const compatibility = createServer((_request, response) => {
  response.writeHead(404, { "content-type": "application/json" });
  response.end("{}");
});
compatibility.listen(0, "127.0.0.1");
await once(compatibility, "listening");
const address = compatibility.address();
assert.ok(address && typeof address === "object");
const localApiPort = address.port;

async function linkedServers() {
  const dir = await mkdtemp(join(root, "pair-"));
  const own = randomUUID();
  const team = new TeamStore(join(dir, "team.json"));
  await Effect.runPromise(team.initialize());
  await Effect.runPromise(team.configure("Linked server", "owner-user", "owner-password-123"));
  const identity = team.getIdentity();
  assert.ok(identity);
  const target = identity.serverId;
  const state = { sessionMs: HOUR_MS, workMs: 0, ran: 0, tooLarge: false, started: Promise.withResolvers<void>() };
  const linked = mcpServer(join(dir, "linked"), target);
  const wire = new LinkWire(target, (owner, peerId) => {
    return new TeamWebRtcHostPeer(
      {
        bridge: owner.host,
        store: team,
        appVersion: "0.0.0",
        transferDirectory: join(dir, "host-transfers"),
        verifyClientTicket: (token) => {
          const ticket = owner.tickets.get(token);
          return ticket ? Effect.succeed(ticket) : unused();
        },
        link: {
          allowed: (peerHostId) => linked.server.linkAllowed(peerHostId),
          handle: (peerHostId, body) =>
            Effect.gen(function* () {
              if (!body.includes("tools/call")) return yield* linked.server.handleLink(peerHostId, body);
              const workMs = state.workMs;
              state.started.resolve();
              yield* Effect.sleep(workMs);
              const answer = yield* linked.server.handleLink(peerHostId, body);
              state.ran += 1;
              return state.tooLarge ? { status: 502, body: "" } : answer;
            }),
        },
      },
      { peerId, hostId: target, localApiPort },
    );
  });
  const transport = new TeamWebRtcClientTransport({
    bridge: wire.client,
    listHosts: () => Effect.succeed([]),
    startSession: (hostId, clientPublicKey) =>
      Effect.sync(() => {
        const ticket = randomUUID();
        const sessionId = randomUUID();
        const expiresAt = Date.now() + state.sessionMs;
        wire.tickets.set(ticket, {
          sessionId,
          hostId,
          userId: "owner",
          membershipId: `${own}:peer`,
          authEpoch: 1,
          sessionExpiresAt: Math.floor(expiresAt / 1_000),
          role: "peer",
          clientPublicKey,
          peerHostId: own,
        });
        const signalUrl = "wss://signal.invalid/v1/connect";
        return { sessionId, hostId, expiresAt, ticket: { ticket, expiresAt: Date.now() + 60_000, signalUrl } };
      }),
    issueTicket: () => Effect.fail(new CentralAuthOperationError({ cause: new EndedSession() })),
    endSession: () => Effect.void,
    createInvite: unused,
    listInvites: unused,
    previewInvite: unused,
    acceptInvite: unused,
    revokeInvite: unused,
    listMembers: unused,
    updateMember: unused,
    removeMember: unused,
    removeOwnedHost: unused,
    setHostHidden: unused,
    getPrincipalId: () => own,
    controlPlaneUrl: "https://account.invalid/",
    downloadHostLogo: unused,
    transferDirectory: join(dir, "client-transfers"),
    finishRequestsBeforeExpiry: true,
  });
  transport.on("error", () => undefined);
  transport.pinHostKey(target, identity.publicKey);
  const calling = mcpServer(join(dir, "calling"), own, {
    linkConnect: (hostId, joinExpiringSession) => transport.connect(hostId, false, joinExpiringSession),
    linkRequest: (hostId, body, joinExpiringSession) =>
      transport
        .request(hostId, OPENBOT_MCP_LINK_ROUTE, {
          method: "POST",
          body: { body },
          timeoutMs: 60_000,
          joinExpiringSession,
        })
        .pipe(Effect.flatMap((result) => Effect.try(() => decodeMcpLinkResult(result)))),
  });
  await Effect.runPromise(linked.server.manage({ action: "link", peerHostId: own, peerName: "Calling" }));
  await Effect.runPromise(calling.server.manage({ action: "link", peerHostId: target, peerName: "Linked" }));
  const config = calling.servers[0];
  const authorization = config?.headers[0]?.value;
  assert.ok(config && authorization);
  const post = (method: string, params: { name?: string; arguments?: Record<string, never> }) =>
    fetch(config.url, {
      method: "POST",
      headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "call", method, params }),
    });
  const call = async () => {
    const response = await post("tools/call", { name: "list_agents", arguments: {} });
    assert.equal(response.status, 200);
    const answer = answerSchema.parse(await response.json());
    assert.equal(answer.id, "call");
    return answer.result.isError ? answer.result.content[0]?.text : "ok";
  };
  const startCall = async (workMs: number) => {
    state.workMs = workMs;
    state.started = Promise.withResolvers<void>();
    const answer = call();
    await state.started.promise;
    state.workMs = 0;
    return { answer };
  };
  const unlink = () => Effect.runPromise(linked.server.manage({ action: "unlink", peerHostId: own }));
  return { state, wire, post, call, startCall, unlink };
}

type LinkedServers = Awaited<ReturnType<typeof linkedServers>>;

const cases: Record<string, (servers: LinkedServers) => Promise<unknown>> = {
  "a lost connection says that the action can be complete": async ({ state, wire, call, startCall }) => {
    const running = await startCall(500);
    wire.cut();
    assert.equal(await running.answer, sourceText("error.mcp.linkCallUnconfirmed"));
    await sleep(700);
    assert.equal(state.ran, 1, "The linked server finished the action.");
    assert.equal(await call(), "ok");
    return { ran: state.ran };
  },
  "a failed connection says that the call did not run": async ({ state, wire, post, call }) => {
    assert.equal(await call(), "ok");
    wire.cut();
    wire.refusedDials = 1;
    assert.equal(await call(), sourceText("error.mcp.linkCallNotSent"));
    assert.equal(state.ran, 1);
    assert.equal((await post("tools/list", {})).status, 502);
    await sleep(1_500);
    assert.equal(await call(), "ok");
    return { ran: state.ran, dials: wire.dials };
  },
  "a removed link says that the servers are not linked": async ({ state, call, unlink }) => {
    assert.equal(await call(), "ok");
    await unlink();
    assert.equal(await call(), sourceText("error.mcp.linkCallUnlinked"));
    assert.equal(state.ran, 1);
    return { ran: state.ran };
  },
  "a session renewal lets running and new calls finish": async ({ state, wire, post, call, startCall }) => {
    state.sessionMs = RENEWAL_IN_3_SECONDS_MS;
    const running = await startCall(6_000);
    state.sessionMs = HOUR_MS;
    await sleep(4_000);
    assert.equal(wire.dials, 1);
    const listedAt = Date.now();
    assert.equal((await post("tools/list", {})).status, 200);
    const listMs = Date.now() - listedAt;
    assert.ok(listMs < 1_500, `The tool list waited ${listMs} ms for the renewal.`);
    assert.equal(wire.dials, 1);
    assert.deepEqual(await Promise.all([running.answer, call(), call()]), ["ok", "ok", "ok"]);
    assert.equal(wire.dials, 2, "New calls share one new session.");
    assert.equal(state.ran, 3);
    return { ran: state.ran, dials: wire.dials, listMs };
  },
  "a too large answer says so": async ({ state, call }) => {
    state.tooLarge = true;
    assert.equal(await call(), sourceText("error.mcp.linkDataTooLarge"));
    return { ran: state.ran };
  },
  "a too large request says so": async ({ state, post }) => {
    const response = await post("tools/call", { name: "x".repeat(600_000) });
    assert.equal(response.status, 413);
    assert.equal(await response.text(), sourceText("error.mcp.linkDataTooLarge"));
    assert.equal(state.ran, 0);
    return { ran: state.ran };
  },
  "an idle session renews without an error": async ({ state, wire, call }) => {
    state.sessionMs = RENEWAL_IN_3_SECONDS_MS;
    assert.equal(await call(), "ok");
    state.sessionMs = HOUR_MS;
    await sleep(4_000);
    assert.equal(await call(), "ok");
    assert.equal(wire.dials, 2);
    return { dials: wire.dials };
  },
  "a call that outlasts its session ends before the session does": async ({ state, wire, call, startCall }) => {
    state.sessionMs = RENEWAL_IN_3_SECONDS_MS;
    const startedAt = Date.now();
    const running = await startCall(40_000);
    state.sessionMs = HOUR_MS;
    assert.equal(await running.answer, sourceText("error.mcp.linkCallUnconfirmed"));
    const seconds = (Date.now() - startedAt) / 1_000;
    assert.ok(seconds > 28 && seconds < 33, `The call ended after ${seconds} seconds.`);
    assert.equal(await call(), "ok");
    assert.equal(wire.dials, 2);
    return { seconds };
  },
};

const prepared: { name: string; run: () => Promise<unknown> }[] = [];
for (const [name, run] of Object.entries(cases)) {
  const servers = await linkedServers();
  prepared.push({ name, run: () => run(servers) });
}
const steps = await Promise.all(
  prepared.map(async ({ name, run }) => {
    try {
      return { name, passed: true, detail: await run() };
    } catch (error) {
      return { name, passed: false, error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
    }
  }),
);
const passed = steps.every((step) => step.passed);
const unverified = [
  "The WebRTC connection and Signal. An in-memory bridge carries the frames of the production peers.",
];
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, unverified, steps }, null, 2)}\n`);
await rm(root, { recursive: true, force: true });
process.stdout.write(`${JSON.stringify(steps, null, 2)}\n${passed ? "passed" : "failed"}\n`);
process.exit(passed ? 0 : 1);
