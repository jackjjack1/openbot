import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { INSTANCE_TRANSFER_CHUNKS_ROUTES } from "@openbot/contracts/team-protocol/instance-transfer-chunks-v1";
import { decodeTeamProtocolV2FileControlFrame, encodeTeamProtocolV2Frame } from "@openbot/contracts/team-protocol/v2";
import { plugin } from "bun";
import { Effect } from "effect";
import type { TeamWebRtcBridge as Bridge } from "../src/main/team-webrtc-bridge";

const FILE_BYTES = 8 * 1024 * 1024;
const DROP_AFTER_BYTES = 3 * 1024 * 1024;
const DROP_LIMIT = 12;
const STEP_LIMIT_MS = 20_000;
const POLL_MS = 10;
const CLIENT_FINGERPRINTS = { localFingerprint: "client-fingerprint", remoteFingerprint: "host-fingerprint" };
const HOST_FINGERPRINTS = { localFingerprint: "host-fingerprint", remoteFingerprint: "client-fingerprint" };

type Channel = "rpc" | "events" | "files" | "desktop";
type BridgeEvents = Bridge extends EventEmitter<infer Events> ? Events : never;

plugin({
  name: "transfer-part-reconnect-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: {},
        BrowserWindow: Inert,
        MessageChannelMain: Inert,
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { RemoteWorkflowError } = await import("../src/main/remote-service-effects");
const { TeamStore } = await import("../src/main/team-store");
const { TeamWebRtcBridge } = await import("../src/main/team-webrtc-bridge");
const { TeamWebRtcClientTransport } = await import("../src/main/team-webrtc-client-transport");
const { TeamWebRtcFileTransfer } = await import("../src/main/team-webrtc-file-transfer");
const { TeamWebRtcHeldUploads } = await import("../src/main/team-webrtc-held-uploads");
const { TeamWebRtcHostGateway } = await import("../src/main/team-webrtc-host-gateway");

const unused = () => Effect.die(new Error("Not used by this test."));

async function until(predicate: () => boolean | Promise<boolean>, label: string): Promise<void> {
  const deadline = Date.now() + STEP_LIMIT_MS;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error(`${label} did not happen in ${STEP_LIMIT_MS / 1000} s.`);
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

async function entries(directory: string): Promise<string[]> {
  return (await readdir(directory, { recursive: true }).catch(() => [])).toSorted();
}

interface Upload {
  outcome: string;
  arrivedIntact: boolean;
  fileBytesOnWire: number;
  drops: number;
  sessions: number;
  resumePoints: number[];
  leftOnHost: string[];
}

async function connectedHost(root: string) {
  await mkdir(root, { recursive: true });
  const store = new TeamStore(join(root, "team.json"));
  await runCauseEffect(store.initialize());
  await runCauseEffect(store.configure("Test Host", "owner-user", "owner-password-123"));
  const identity = store.getIdentity();
  const ownerId = store.getOwnerMemberId();
  if (!identity || !ownerId) throw new Error("The host has no owner.");
  const hostId = identity.serverId;
  const transfers = join(root, "transfers");
  const tickets = new Map<string, { sessionId: string; clientPublicKey: string }>();
  const sessionExpiresAt = Math.floor(Date.now() / 1_000) + 3_600;
  const bodies: Buffer[] = [];
  const api = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      if (new URL(request.url).pathname !== INSTANCE_TRANSFER_CHUNKS_ROUTES.uploadChunk)
        return Response.json({ error: "Not found" }, { status: 404 });
      bodies.push(Buffer.from(await request.arrayBuffer()));
      return Response.json({ receivedBytes: FILE_BYTES });
    },
  });
  const resumePoints: number[] = [];
  const wire = {
    peerId: "",
    fileBytes: 0,
    sessions: 0,
    resumePoints,
    opened: false,
    atDropPoint: () => {},
  };

  class HostBridge extends TeamWebRtcBridge {
    override readonly start = () => Effect.void;
    override readonly setPrivateNetwork = () => Effect.void;
    override readonly disconnect = () => Effect.void;
    override readonly disconnectPeer = () => Effect.void;
    override readonly connect = (input: { peerId: string }) =>
      Effect.sync(() => queueMicrotask(() => this.emit("signalReady", input.peerId)));
    override readonly send = (target: string, channel: Channel, data: string | ArrayBuffer) =>
      Effect.suspend(() => {
        if (target !== wire.peerId)
          return Effect.fail(new RemoteWorkflowError({ cause: new Error("The connection is closed.") }));
        if (channel === "files" && typeof data === "string") {
          const frame = decodeTeamProtocolV2FileControlFrame(data);
          if (frame.type === "file-ack") {
            if (wire.opened) {
              wire.resumePoints.push(frame.receivedThrough);
              wire.opened = false;
            } else if (
              frame.receivedThrough < FILE_BYTES &&
              frame.receivedThrough - (resumePoints.at(-1) ?? 0) >= DROP_AFTER_BYTES
            )
              wire.atDropPoint();
          }
        }
        setImmediate(() => {
          if (target === wire.peerId) clientBridge.emit("data", hostId, channel, data);
        });
        return Effect.void;
      });
  }
  class ClientBridge extends TeamWebRtcBridge {
    override readonly start = () => Effect.void;
    override readonly prepareSignal = () => Effect.void;
    override readonly disconnect = () => Effect.void;
    override readonly connect = (input: { token: string }) =>
      Effect.sync(() => queueMicrotask(() => dial(input.token)));
    override readonly send = (_hostId: string, channel: Channel, data: string | ArrayBuffer) =>
      Effect.gen(function* () {
        const target = wire.peerId;
        if (typeof data !== "string") yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
        if (!target || target !== wire.peerId)
          return yield* new RemoteWorkflowError({ cause: new Error("The connection is closed.") });
        if (typeof data !== "string") {
          wire.fileBytes += data.byteLength;
        } else if (channel === "files" && decodeTeamProtocolV2FileControlFrame(data).type === "file-open") {
          wire.opened = true;
        }
        setImmediate(() => {
          if (target === wire.peerId) hostBridge.emit("data", target, channel, data);
        });
      });
  }
  const hostBridge = new HostBridge();
  const clientBridge = new ClientBridge();
  const gateway = new TeamWebRtcHostGateway({
    bridge: hostBridge,
    store,
    appVersion: "0.0.0-e2e",
    transferDirectory: transfers,
    verifyClientTicket: (ticket) => {
      const claims = tickets.get(ticket);
      if (!claims) return Effect.fail(new RemoteWorkflowError({ cause: new Error("Unknown ticket.") }));
      return Effect.succeed({
        ...claims,
        hostId,
        userId: "account-owner",
        membershipId: ownerId,
        authEpoch: 1,
        sessionExpiresAt,
        role: "owner" as const,
      });
    },
  });
  const dial = (token: string) => {
    const claims = tickets.get(token);
    if (!claims) return;
    const peerId = `peer-${randomUUID()}`;
    hostBridge.emit("incoming", peerId, {
      hostId,
      connectionId: randomUUID(),
      sessionId: claims.sessionId,
      userId: "account-owner",
      membershipId: ownerId,
      role: "owner",
      sessionExpiresAt,
    });
    setImmediate(() => {
      wire.peerId = peerId;
      hostBridge.emit("connected", peerId, HOST_FINGERPRINTS);
      clientBridge.emit("connected", hostId, CLIENT_FINGERPRINTS);
    });
  };
  const transport = new TeamWebRtcClientTransport({
    bridge: clientBridge,
    listHosts: () =>
      Effect.succeed([
        {
          hostId,
          name: identity.serverName,
          logoKey: null,
          devicePublicKey: identity.publicKey,
          keyHandovers: [],
          authEpoch: 1,
          membershipId: ownerId,
          role: "owner" as const,
        },
      ]),
    startSession: () =>
      Effect.sync(() => {
        wire.sessions += 1;
        return { sessionId: randomUUID(), hostId, expiresAt: Date.now() + 3_600_000 };
      }),
    issueTicket: (sessionId, clientPublicKey) =>
      Effect.sync(() => {
        const ticket = `ticket-${randomUUID()}`;
        tickets.set(ticket, { sessionId, clientPublicKey });
        return { ticket, expiresAt: Date.now() + 60_000, signalUrl: "wss://signal.invalid/v1/connect" };
      }),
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
    getPrincipalId: () => "account-owner",
    controlPlaneUrl: "https://account.invalid/",
    downloadHostLogo: unused,
    transferDirectory: join(root, "client-transfers"),
  });
  transport.pinHostKey(hostId, identity.publicKey);
  await runCauseEffect(
    gateway.start({ hostId, signalUrl: "wss://signal.invalid", ticket: "e2e.e30.0", localApiPort: Number(api.port) }),
  );
  const connect = () =>
    Effect.runPromise(Effect.ignore(transport.requestResponse(hostId, TEAM_API_ROUTES.compatibility)));
  await connect();
  return {
    wire,
    transfers,
    bodies,
    gateway,
    sessionIds: () => [...new Set([...tickets.values()].map((claims) => claims.sessionId))],
    connect,
    drop: () => {
      const peerId = wire.peerId;
      wire.peerId = "";
      clientBridge.emit("disconnected", hostId);
      hostBridge.emit("disconnected", peerId);
    },
    upload: (bytes: Uint8Array) =>
      Effect.runPromise(
        transport.requestResponse(
          hostId,
          `${INSTANCE_TRANSFER_CHUNKS_ROUTES.uploadChunk}?uploadId=upload&index=0&sha256=${"0".repeat(64)}`,
          { method: "POST", body: bytes, contentType: "application/octet-stream" },
        ),
      ).then(
        (answer) => `status ${answer.status}`,
        (error: unknown) => `error ${String(error)}`,
      ),
    close: async () => {
      await Effect.runPromise(transport.stop());
      await Effect.runPromise(gateway.dispose());
      await api.stop(true);
    },
  };
}

async function uploadOverDrops(root: string, beforeReconnect?: "revoke"): Promise<Upload> {
  const host = await connectedHost(root);
  try {
    const bytes = new Uint8Array(randomBytes(FILE_BYTES));
    let outcome: string | null = null;
    const nextDrop = () =>
      new Promise<void>((done) => {
        host.wire.atDropPoint = () => {
          host.wire.atDropPoint = () => {};
          host.drop();
          done();
        };
      });
    let drops = 0;
    let dropped = nextDrop();
    const upload = host.upload(bytes).then((text) => {
      outcome = text;
    });
    while (drops < (beforeReconnect ? 1 : DROP_LIMIT)) {
      await Promise.race([dropped, upload]);
      if (outcome !== null) break;
      drops += 1;
      if (beforeReconnect) {
        for (const sessionId of host.sessionIds()) await Effect.runPromise(host.gateway.revokeSession(sessionId));
        await until(async () => (await entries(host.transfers)).length === 0, "The removal of the partial file");
      } else dropped = nextDrop();
      await host.connect();
    }
    if (beforeReconnect) await upload;
    if (outcome === null) throw new Error(`The part was not complete after ${drops} replaced connections.`);
    await until(async () => !(await entries(host.transfers)).some((name) => name.endsWith(".part")), "The clean-up");
    host.drop();
    await until(async () => (await entries(host.transfers)).length === 0, "The removal of the empty folders");
    return {
      outcome,
      arrivedIntact: host.bodies.length === 1 && Buffer.from(bytes).equals(host.bodies[0] ?? Buffer.alloc(0)),
      fileBytesOnWire: host.wire.fileBytes,
      drops,
      sessions: host.wire.sessions,
      resumePoints: host.wire.resumePoints,
      leftOnHost: await entries(host.transfers),
    };
  } finally {
    await host.close();
  }
}

class RawBridge extends EventEmitter<BridgeEvents> {
  readonly acknowledged: number[] = [];
  readonly send: Bridge["send"] = (_peerId, _channel, data) =>
    Effect.sync(() => {
      if (typeof data !== "string") return;
      const frame = decodeTeamProtocolV2FileControlFrame(data);
      if (frame.type === "file-ack") this.acknowledged.push(frame.receivedThrough);
    });
  readonly disconnectPeer: Bridge["disconnectPeer"] = () => Effect.void;
}

async function answerToOpen(root: string, change: { sessionId?: string; sha256?: string }): Promise<number> {
  const bridge = new RawBridge();
  const held = new TeamWebRtcHeldUploads(root);
  const identity = { sessionId: "session-a", transferId: randomUUID(), size: FILE_BYTES, sha256: "a".repeat(64) };
  const path = join(root, `${randomUUID()}.part`);
  await writeFile(path, randomBytes(DROP_AFTER_BYTES));
  held.hold(identity, Effect.succeed({ path, received: DROP_AFTER_BYTES }));
  const opened = { ...identity, ...change };
  const files = new TeamWebRtcFileTransfer(bridge, join(root, "peer"), undefined, undefined, {
    held,
    sessionId: () => opened.sessionId,
  });
  files.setPeerAuthenticated("peer", true);
  const { transferId, size, sha256 } = opened;
  bridge.emit(
    "data",
    "peer",
    "files",
    encodeTeamProtocolV2Frame({
      version: 2,
      type: "file-open",
      transferId,
      name: "upload",
      mimeType: "application/octet-stream",
      size,
      sha256,
    }),
  );
  await until(() => bridge.acknowledged.length > 0, "The answer to the file-open");
  await Effect.runPromise(files.stop());
  await Effect.runPromise(held.dropAll());
  assert.deepEqual(await entries(root), [], "No partial file may stay on the host.");
  return bridge.acknowledged[0] ?? -1;
}

interface ReconnectReport {
  status: "failed" | "passed";
  fileBytes: number;
  resumed?: Upload;
  revoked?: Upload;
  sameUpload?: number;
  otherSession?: number;
  otherContent?: number;
  error?: string;
}

const report: ReconnectReport = { status: "failed", fileBytes: FILE_BYTES };
const directory = await mkdtemp(join(tmpdir(), "openbot-transfer-part-reconnect-"));
try {
  const resumed = await uploadOverDrops(join(directory, "resumed"));
  report.resumed = resumed;
  assert.equal(resumed.outcome, "status 200", "The upload must end after the connection was replaced.");
  assert.ok(resumed.drops >= 2, "No connection may last long enough for the whole part.");
  assert.equal(resumed.sessions, 1, "Each new connection must use the same session.");
  assert.ok(resumed.arrivedIntact, "The host must get the same bytes, one time.");
  assert.ok(
    resumed.resumePoints.every((point, index) => index === 0 || point > (resumed.resumePoints[index - 1] ?? 0)),
    "Each new connection must continue after the bytes that the host has.",
  );
  assert.deepEqual(resumed.leftOnHost, [], "No file and no empty folder may stay on the host.");

  const revoked = await uploadOverDrops(join(directory, "revoked"), "revoke");
  report.revoked = revoked;
  assert.equal(revoked.resumePoints[1], 0, "The host must forget the partial file of a revoked session.");
  assert.deepEqual(revoked.leftOnHost, []);

  const raw = join(directory, "raw");
  await mkdir(raw);
  report.sameUpload = await answerToOpen(raw, {});
  report.otherSession = await answerToOpen(raw, { sessionId: "session-b" });
  report.otherContent = await answerToOpen(raw, { sha256: "b".repeat(64) });
  assert.equal(report.sameUpload, DROP_AFTER_BYTES);
  assert.equal(report.otherSession, 0, "Another session must not get the partial file.");
  assert.equal(report.otherContent, 0, "Another file must not continue the partial file.");
  report.status = "passed";
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${report.error}\n`);
  process.exitCode = 1;
} finally {
  await rm(directory, { recursive: true, force: true });
  const artifactDirectory = new URL("../.openbot-build/", import.meta.url);
  await mkdir(artifactDirectory, { recursive: true });
  await writeFile(
    new URL("transfer-part-reconnect-e2e.json", artifactDirectory),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}
process.stdout.write(`${JSON.stringify(report)}\n`);
process.exit();
