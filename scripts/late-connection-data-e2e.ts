import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  decodeTeamProtocolV2AuthFrame,
  decodeTeamProtocolV2RpcFrame,
  encodeTeamProtocolV2Frame,
  teamProtocolV2AuthenticationTranscript,
} from "@openbot/contracts/team-protocol/webrtc-framing";
import { plugin } from "bun";
import { Effect, Result } from "effect";

const OUT = resolve(import.meta.dirname, "../.openbot-build/late-connection-data");
const APP_VERSION = "0.0.0-e2e";
const STEP_LIMIT_MS = 10_000;
const PROBE_LIMIT_MS = 100;
const FINGERPRINTS = { localFingerprint: "client-fingerprint", remoteFingerprint: "host-fingerprint" };

delete process.env.ELECTRON_RENDERER_URL;

plugin({
  name: "late-connection-data-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: { getPath: () => tmpdir(), getVersion: () => APP_VERSION, isPackaged: false, on: () => undefined },
        BrowserWindow: class extends Inert {
          static getAllWindows() {
            return [];
          }
        },
        MessageChannelMain: class extends Inert {},
        Notification: class extends Inert {
          static isSupported() {
            return false;
          }
        },
        clipboard: {},
        desktopCapturer: {},
        dialog: {},
        ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
        nativeImage: {},
        net: {},
        powerMonitor: { on: () => undefined },
        safeStorage: { isEncryptionAvailable: () => false },
        screen: { getAllDisplays: () => [] },
        session: {},
        shell: { openExternal: async () => undefined },
        systemPreferences: {},
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { TeamWebRtcBridge } = await import("../src/main/team-webrtc-bridge");
const { TeamWebRtcClientTransport } = await import("../src/main/team-webrtc-client-transport");

type Channel = "rpc" | "events" | "files" | "desktop";

interface IssuedTicket {
  sessionId: string;
  clientPublicKey: string;
}

function gate() {
  const { promise, resolve: open } = Promise.withResolvers<void>();
  return { promise, open };
}

const LATE_EVENT = encodeTeamProtocolV2Frame({ version: 2, type: "event-reset", nextSequence: 1 });
const LATE_ANSWER = encodeTeamProtocolV2Frame({
  version: 2,
  type: "response",
  requestId: randomUUID(),
  result: {},
});

class HostBridge extends TeamWebRtcBridge {
  answers = true;
  sendsBeforeAuthentication = false;
  connects = 0;
  closing = gate();
  closeAllowed: Promise<void> = Promise.resolve();
  readonly #tickets: Map<string, IssuedTicket>;
  readonly #privateKey: string;

  constructor(tickets: Map<string, IssuedTicket>, privateKey: string) {
    super();
    this.#tickets = tickets;
    this.#privateKey = privateKey;
  }

  override readonly start = () => Effect.void;

  override readonly prepareSignal = () => Effect.void;

  override readonly connect = (input: { peerId: string }) =>
    Effect.sync(() => {
      this.connects += 1;
      queueMicrotask(() => {
        this.emit("signalReady", input.peerId);
        this.emit("connected", input.peerId, FINGERPRINTS);
      });
    });

  override readonly disconnect = () =>
    Effect.promise(async () => {
      this.closing.open();
      await this.closeAllowed;
    });

  override readonly send = (hostId: string, channel: Channel, data: string | ArrayBuffer) =>
    Effect.sync(() => {
      if (typeof data === "string" && channel === "rpc") this.#hostReceives(hostId, data);
    });

  sendsLate(hostId: string): void {
    this.emit("data", hostId, "rpc", LATE_ANSWER);
    this.emit("data", hostId, "events", LATE_EVENT);
  }

  #reply(hostId: string, frame: Parameters<typeof encodeTeamProtocolV2Frame>[0]): void {
    const data = encodeTeamProtocolV2Frame(frame);
    queueMicrotask(() => this.emit("data", hostId, "rpc", data));
  }

  #hostReceives(hostId: string, data: string): void {
    if (!data.includes('"type":"auth-')) {
      const request = decodeTeamProtocolV2RpcFrame(data);
      if (request.type !== "request" || !this.answers) return;
      this.#reply(hostId, {
        version: 2,
        type: "response",
        requestId: request.requestId,
        error: { code: "not_found", message: "The check host has no routes.", retryable: false, status: 404 },
      });
      return;
    }
    const frame = decodeTeamProtocolV2AuthFrame(data);
    if (frame.type === "auth-init") {
      if (this.sendsBeforeAuthentication) {
        queueMicrotask(() => this.emit("data", hostId, "events", LATE_EVENT));
        return;
      }
      const issued = this.#tickets.get(frame.ticket);
      assert.ok(issued, "The client used an unknown ticket.");
      const hostNonce = randomBytes(32).toString("base64url");
      const transcript = teamProtocolV2AuthenticationTranscript({
        hostId,
        sessionId: issued.sessionId,
        ticket: frame.ticket,
        clientPublicKey: frame.clientPublicKey,
        clientNonce: frame.clientNonce,
        hostNonce,
        clientFingerprint: FINGERPRINTS.localFingerprint,
        hostFingerprint: FINGERPRINTS.remoteFingerprint,
      });
      this.#reply(hostId, {
        version: 2,
        type: "auth-ready",
        clientNonce: frame.clientNonce,
        hostNonce,
        signature: sign(null, Buffer.from(transcript), this.#privateKey).toString("base64url"),
      });
    } else if (frame.type === "auth-complete")
      this.#reply(hostId, {
        version: 2,
        type: "auth-confirmed",
        clientNonce: frame.clientNonce,
        hostNonce: frame.hostNonce,
      });
  }
}

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { passed: boolean; unverified: string[]; steps: Step[] } = {
  passed: false,
  unverified: [
    "RTCPeerConnection, ICE, DTLS and the hidden renderer (team-webrtc.ts). The bridge in this check delivers the late data, and its host does the real end-to-end authentication frames.",
  ],
  steps: [],
};

const unused = () => Effect.die(new Error("Not used by this check."));
const root = await mkdtemp(join(tmpdir(), "openbot-late-connection-data-"));
const stops: (() => Promise<void>)[] = [];

async function makeClient() {
  const hostId = randomUUID();
  const keys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const tickets = new Map<string, IssuedTicket>();
  const bridge = new HostBridge(tickets, keys.privateKey);
  const hold: { ticket: Promise<void> } = { ticket: Promise.resolve() };
  const transport = new TeamWebRtcClientTransport({
    bridge,
    listHosts: unused,
    startSession: (target) =>
      Effect.sync(() => ({ sessionId: randomUUID(), hostId: target, expiresAt: Date.now() + 86_400_000 })),
    issueTicket: (sessionId, clientPublicKey) =>
      Effect.promise(async () => {
        await hold.ticket;
        const ticket = `ticket-${randomUUID()}`;
        tickets.set(ticket, { sessionId, clientPublicKey });
        return { ticket, expiresAt: Date.now() + 180_000, signalUrl: "wss://signal.invalid/v1/connect" };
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
    getPrincipalId: () => "account",
    controlPlaneUrl: "https://account.invalid/",
    downloadHostLogo: unused,
    transferDirectory: join(root, hostId),
  });
  const errors: string[] = [];
  let acceptedEvents = 0;
  transport.on("error", (_host, code, message) => errors.push(`${code}: ${message}`));
  transport.on("eventReset", () => {
    acceptedEvents += 1;
  });
  stops.push(() => Effect.runPromise(transport.stop().pipe(Effect.ignore)));
  transport.pinHostKey(hostId, keys.publicKey);
  return { hostId, bridge, transport, errors, hold, acceptedEvents: () => acceptedEvents };
}

async function withLimit<T>(work: Promise<T>): Promise<T> {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => late.reject(new Error("The step took too long.")), STEP_LIMIT_MS);
  return Promise.race([work, late.promise]).finally(() => clearTimeout(timer));
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const own = error.message || error.name;
  return error.cause === undefined ? own : `${own}: ${describe(error.cause)}`;
}

async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    report.steps.push({ name, passed: true, detail: await withLimit(run()) });
  } catch (error) {
    report.steps.push({ name, passed: false, error: describe(error) });
  }
  process.stdout.write(`${report.steps.at(-1)?.passed ? "pass" : "FAIL"} ${name}\n`);
}

await step("late data after an unanswered wake check does not end the server connection", async () => {
  const { hostId, bridge, transport, errors, acceptedEvents } = await makeClient();
  await Effect.runPromise(transport.retry(hostId));
  assert.equal(transport.isConnected(hostId), true);
  bridge.answers = false;
  const release = gate();
  bridge.closeAllowed = release.promise;
  const retry = Effect.runPromise(Effect.result(transport.retry(hostId, PROBE_LIMIT_MS)));
  await bridge.closing.promise;
  bridge.sendsLate(hostId);
  release.open();
  const result = await retry;
  assert.deepEqual(errors, []);
  assert.ok(Result.isSuccess(result), "The client did not connect again.");
  assert.equal(transport.isConnected(hostId), true);
  assert.equal(acceptedEvents(), 0, "The client accepted data of the old connection.");
  return { connects: bridge.connects };
});

await step("late data of a closed connection does not end the next connection", async () => {
  const { hostId, bridge, transport, errors, hold, acceptedEvents } = await makeClient();
  await Effect.runPromise(transport.retry(hostId));
  const closed = gate();
  const ticket = gate();
  bridge.closeAllowed = closed.promise;
  hold.ticket = ticket.promise;
  const close = Effect.runPromise(transport.disconnect(hostId));
  await bridge.closing.promise;
  const next = Effect.runPromise(Effect.result(transport.retry(hostId)));
  bridge.sendsLate(hostId);
  closed.open();
  await close;
  ticket.open();
  const result = await next;
  assert.deepEqual(errors, []);
  assert.ok(Result.isSuccess(result), "The next connection failed.");
  assert.equal(transport.isConnected(hostId), true);
  assert.equal(acceptedEvents(), 0, "The client accepted data of the old connection.");
  return { connects: bridge.connects };
});

await step("data before authentication on the current connection still ends it", async () => {
  const { hostId, bridge, transport, errors, acceptedEvents } = await makeClient();
  bridge.sendsBeforeAuthentication = true;
  const result = await Effect.runPromise(Effect.result(transport.retry(hostId)));
  assert.ok(Result.isFailure(result), "The client accepted a host that did not authenticate.");
  const reason = describe(result.failure);
  assert.equal(transport.isConnected(hostId), false);
  assert.equal(errors.length, 1, reason);
  assert.ok(errors[0]?.startsWith("protocol_error"));
  assert.equal(acceptedEvents(), 0, "The client accepted data before authentication.");
  return { errors };
});

report.passed = report.steps.every(({ passed }) => passed);
for (const { name, error } of report.steps) if (error) process.stderr.write(`${name}\n${error}\n`);
await withLimit(Promise.all(stops.map((stop) => stop()))).catch(() => undefined);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
await rm(root, { recursive: true, force: true });
process.stdout.write(`${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}\n`);
process.exit(report.passed ? 0 : 1);
