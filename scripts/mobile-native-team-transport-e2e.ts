import { mock } from "bun:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID, webcrypto } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TextDecoder as NodeTextDecoder } from "node:util";
import type { AgentEvent, ClientAgentSummary } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { SIGNAL_PROTOCOL_VERSION, SIGNAL_TEAM_RELAY_CAPABILITY } from "@openbot/contracts/signal-protocol/messages";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { AGENT_TASKS_ROUTES } from "@openbot/contracts/team-protocol/agent-tasks-v1";
import { readTeamHostCompatibility, TEAM_WEB_CLIENT_PROTOCOL } from "@openbot/contracts/team-protocol/current";
import {
  decodeTeamProtocolV2RpcFrame,
  TEAM_PROTOCOL_V2_CHANNELS,
} from "@openbot/contracts/team-protocol/webrtc-framing";
import {
  listAgentTasks,
  listAgentThreadBranches,
  type TeamApiRequest,
  uploadAttachmentDraft,
} from "@openbot/team-client/team-api-requests";
import { TeamWebRtcPayloadDecoder } from "@openbot/team-client/webrtc-framing";
import { plugin, type ServerWebSocket } from "bun";
import { Effect } from "effect";
import {
  RTCPeerConnection as LibDataChannelPeerConnection,
  RTCPeerConnectionIceEvent,
  RTCSessionDescription,
} from "node-datachannel/polyfill";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import type { TeamApiBrowser } from "../src/main/team-api/dependencies";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "mobile-native-team-transport-e2e");
const MOBILE = join(ROOT, "apps", "mobile", "src");
const APP_VERSION = "0.0.0-e2e";
const STEP_DEADLINE_MS = 30_000;
const OWNER = { username: "owner-user", password: "owner-password-123" };
const REPLY_CHUNKS = 60;
const STUN_PLACEHOLDER = [{ urls: "stun:127.0.0.1:9" }];
const LOCAL_ICE = { bindAddress: "127.0.0.1" };

delete process.env.ELECTRON_RENDERER_URL;

plugin({
  name: "mobile-native-team-transport-electron-boundary",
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

const NATIVE_QUEUE_LIMIT_BYTES = 16 * 1024 * 1024;
const NATIVE_REPORT_BYTES = 100 * 1024;
const NATIVE_BYTES_PER_MS = 8 * 1024;
const NATIVE_BURST_BYTES = 256 * 1024;
const LARGE_FILE_BYTES = 32 * 1024 * 1024;
const FULL_QUEUE_BYTES = 3 * 1024 * 1024;
const DRAIN_LIMIT_MS = 60_000;

const nativeEvents = new EventEmitter();
nativeEvents.setMaxListeners(0);
const nativeChannels = new Map<string, NativeChannel>();
const nativeQueue = { peakFileBytes: 0, holdFiles: false };

class NativeChannel {
  readonly tag = randomUUID();
  private readonly messages: { data: string | ArrayBuffer; bytes: number }[] = [];
  private waiting = 0;
  private reported = 0;
  private budget = NATIVE_BURST_BYTES;
  private filledAt = performance.now();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly channel: RTCDataChannel) {
    nativeChannels.set(this.tag, this);
    channel.binaryType = "arraybuffer";
    channel.onopen = () => this.state("open");
    channel.onclose = () => this.state("closed");
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const binary = event.data instanceof ArrayBuffer;
      nativeEvents.emit("dataChannelReceiveMessage", {
        reactTag: this.tag,
        type: binary ? "binary" : "text",
        data: event.data instanceof ArrayBuffer ? Buffer.from(event.data).toString("base64") : event.data,
      });
    };
  }

  private state(state: string) {
    if (state === "closed") clearTimeout(this.timer);
    nativeEvents.emit("dataChannelStateChanged", { reactTag: this.tag, id: 1, state });
  }

  send(data: string | ArrayBuffer) {
    if (this.channel.readyState !== "open") return;
    const bytes = Buffer.byteLength(data);
    if (this.waiting + bytes > NATIVE_QUEUE_LIMIT_BYTES) {
      this.channel.close();
      return;
    }
    this.messages.push({ data, bytes });
    this.waiting += bytes;
    this.reported += bytes;
    if (this.isFiles && this.waiting > nativeQueue.peakFileBytes) {
      nativeQueue.peakFileBytes = this.waiting;
      changed();
    }
    this.drain();
  }

  private get isFiles() {
    return this.channel.label === TEAM_PROTOCOL_V2_CHANNELS.files;
  }

  private drain() {
    clearTimeout(this.timer);
    if (this.channel.readyState !== "open") return;
    const now = performance.now();
    this.budget = Math.min(NATIVE_BURST_BYTES, this.budget + (now - this.filledAt) * NATIVE_BYTES_PER_MS);
    this.filledAt = now;
    while (!(this.isFiles && nativeQueue.holdFiles) && this.budget > 0) {
      const message = this.messages.shift();
      if (!message) break;
      if (isString(message.data)) this.channel.send(message.data);
      else this.channel.send(message.data);
      this.waiting -= message.bytes;
      this.budget -= message.bytes;
    }
    const sentBytes = this.reported - this.waiting;
    if (sentBytes > NATIVE_REPORT_BYTES || (sentBytes > 0 && this.waiting === 0)) {
      this.reported = this.waiting;
      const event = { reactTag: this.tag, bufferedAmount: sentBytes };
      setTimeout(() => nativeEvents.emit("dataChannelDidChangeBufferedAmount", event), 0);
    }
    if (this.messages.length > 0) this.timer = setTimeout(() => this.drain(), 2);
  }
}

class PhoneFile {
  static readonly contents = new Map<string, Uint8Array>();
  private readonly bytes: Uint8Array;

  constructor(readonly uri: string) {
    const bytes = PhoneFile.contents.get(uri);
    if (!bytes) throw new Error(`This check has no file ${uri}.`);
    this.bytes = bytes;
  }

  async digest() {
    return createHash("sha256").update(this.bytes).digest("hex");
  }

  open() {
    const { bytes } = this;
    return {
      offset: 0,
      async readBytes(length: number) {
        return bytes.subarray(this.offset, this.offset + length);
      },
      close: () => undefined,
    };
  }
}

const secureStore = new Map<string, string>();
const nativeWebRtc = { registerGlobalsCalls: 0 };
let phoneConnection: PhoneConnection | undefined;
let candidateBeforeAnswer = false;
let relayMode: "silent" | "disabled" | "refused" = "silent";
let nextOffer: { reject: boolean; inspected: boolean; released: boolean } | null = null;

class PhoneConnection extends LibDataChannelPeerConnection {
  readonly heldOffer = nextOffer;

  constructor(configuration: RTCConfiguration) {
    super({ ...configuration, ...LOCAL_ICE });
    nextOffer = null;
    counts.phonePeers++;
  }

  override createDataChannel(
    label: string,
    options?: RTCDataChannelInit,
  ): ReturnType<LibDataChannelPeerConnection["createDataChannel"]> {
    const native = new NativeChannel(super.createDataChannel(label, options));
    return new LibraryDataChannel({
      peerConnectionId: 1,
      reactTag: native.tag,
      label,
      id: -1,
      readyState: "connecting",
    });
  }

  failed = false;
  stats: "live" | "missing" | "stalled" = "live";
  readonly firstCandidate = new Promise<void>((resolveCandidate) => {
    this.addEventListener("icecandidate", () => resolveCandidate(), { once: true });
  });

  override get connectionState() {
    return this.failed ? "failed" : super.connectionState;
  }

  override get localDescription() {
    if (this.heldOffer && !this.heldOffer.released) {
      this.heldOffer.inspected = true;
      changed();
      return new RTCSessionDescription({ type: "offer", sdp: "" });
    }
    return super.localDescription;
  }

  override close() {
    counts.phoneCloses++;
    super.close();
  }

  override async getStats() {
    if (this.stats === "missing") return new Map();
    if (this.stats === "stalled")
      return new Map([
        ["pair", { type: "candidate-pair", state: "succeeded", nominated: true, bytesSent: 0, bytesReceived: 0 }],
      ]);
    return super.getStats();
  }

  override async createOffer(): Promise<RTCSessionDescriptionInit> {
    const offer = await super.createOffer();
    const held = this.heldOffer;
    if (held) {
      await until(() => held.released);
      if (held.reject) throw new Error("The prepared offer failed.");
    }
    return offer;
  }

  override async setLocalDescription(description: RTCSessionDescriptionInit) {
    phoneConnection = this;
    await super.setLocalDescription(description);
    await this.firstCandidate;
  }
}

mock.module("expo-secure-store", () => ({
  getItem: (key: string) => secureStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    secureStore.set(key, value);
  },
  setItemAsync: async (key: string, value: string) => {
    secureStore.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    secureStore.delete(key);
  },
}));
mock.module("react-native", () => ({
  NativeModules: {
    WebRTCModule: {
      dataChannelSend: (_peer: number, tag: string, data: string, type: string) =>
        nativeChannels.get(tag)?.send(type === "binary" ? new Uint8Array(Buffer.from(data, "base64")).buffer : data),
      dataChannelClose: (_peer: number, tag: string) => nativeChannels.get(tag)?.channel.close(),
      dataChannelDispose: (_peer: number, tag: string) => nativeChannels.delete(tag),
    },
  },
  NativeEventEmitter: class {
    addListener(name: string, listener: (event: unknown) => void) {
      nativeEvents.on(name, listener);
    }
  },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  Platform: { OS: "ios", select: (options: { ios?: unknown; default?: unknown }) => options.ios ?? options.default },
}));
mock.module("react-native/Libraries/vendor/emitter/EventEmitter", () => ({
  default: class {
    private readonly events = new EventEmitter().setMaxListeners(0);

    addListener(name: string, listener: (event: unknown) => void) {
      this.events.on(name, listener);
      return { remove: () => this.events.off(name, listener) };
    }

    emit(name: string, event: unknown) {
      this.events.emit(name, event);
    }
  },
}));
const library = join(ROOT, "node_modules", "react-native-webrtc", "src");
const LibraryDataChannel = (await import(join(library, "RTCDataChannel.ts"))).default;
(await import(join(library, "EventEmitter.ts"))).setupNativeEvents();
mock.module("react-native-webrtc", () => ({
  RTCPeerConnection: PhoneConnection,
  registerGlobals: () => {
    nativeWebRtc.registerGlobalsCalls += 1;
    Object.defineProperty(globalThis, "RTCPeerConnection", {
      configurable: true,
      writable: true,
      value: PhoneConnection,
    });
  },
}));
mock.module("expo-crypto", () => ({
  getRandomValues: <T extends Uint8Array>(array: T) => webcrypto.getRandomValues(array),
  randomUUID: () => randomUUID(),
}));
mock.module("expo-file-system", () => ({
  File: PhoneFile,
  FileMode: { ReadOnly: "r" },
}));
mock.module("expo-network", () => ({
  NetworkStateType: { NONE: "NONE", WIFI: "WIFI" },
  addNetworkStateListener: () => ({ remove: () => undefined }),
}));
mock.module(join(MOBILE, "shared", "lib", "text.ts"), () => ({
  currentText: () => ({ t: (key: string) => key }),
}));

const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");
const { TeamWebRtcBridge } = await import("../src/main/team-webrtc-bridge");
const { TeamWebRtcHostPeer } = await import("../src/main/team-webrtc-host-peer");
const { RemoteWorkflowError } = await import("../src/main/remote-service-effects");

type HostPeer = InstanceType<typeof TeamWebRtcHostPeer>;
type Channel = "rpc" | "events" | "files" | "desktop";

interface Step {
  name: string;
  passed: boolean;
  ms?: number;
  detail?: unknown;
  error?: string;
}

const report: {
  passed: boolean;
  transport: string;
  unverified: string[];
  steps: Step[];
  counts?: unknown;
} = {
  passed: false,
  transport:
    "apps/mobile native-team-transport.ts (the phone transport in the React Native runtime) with the RTCDataChannel class of react-native-webrtc over libdatachannel WebRTC",
  unverified: [
    "The native code of react-native-webrtc and Hermes. A model gives its send queue: it closes a channel over 16 MiB and reports the bytes that it sent. libdatachannel (node-datachannel) gives the real ICE, DTLS and SCTP data channels here; the phone build and its native WebRTC module are checked on a device.",
    "The account service and the production Signal. A local Signal stand-in relays hello, ready, offer, answer and ICE candidates as the Signal protocol defines; the ticket check is the host's own verifyClientTicket.",
    "File download, the browser view and the remote desktop streams over the native transport.",
    "ServerConnection, the webViewTeamTransport flag, the saved flag value and the automatic switch to the web view. They are React state in the app.",
  ],
  steps: [],
};

async function step<T>(name: string, run: () => Promise<T>, describe: (value: T) => unknown = (value) => value) {
  process.stdout.write(`- ${name}\n`);
  const started = performance.now();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error(`No result within ${STEP_DEADLINE_MS} ms.`)), STEP_DEADLINE_MS);
      }),
    ]);
    report.steps.push({ name, passed: true, ms: Math.round(performance.now() - started), detail: describe(value) });
    return value;
  } catch (error) {
    report.steps.push({
      name,
      passed: false,
      ms: Math.round(performance.now() - started),
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
    throw error;
  } finally {
    clearTimeout(deadline);
  }
}

interface Waiter {
  test: () => boolean;
  resolve: () => void;
}
const waiters = new Set<Waiter>();
function changed(): void {
  for (const waiter of [...waiters])
    if (waiter.test()) {
      waiters.delete(waiter);
      waiter.resolve();
    }
}
function until(test: () => boolean): Promise<void> {
  if (test()) return Promise.resolve();
  return new Promise((resolveWait) => waiters.add({ test, resolve: resolveWait }));
}

interface TicketClaims {
  sessionId: string;
  hostId: string;
  userId: string;
  membershipId: string;
  authEpoch: number;
  sessionExpiresAt: number;
  role: "owner";
  clientPublicKey: string;
}

const counts = {
  tickets: 0,
  signalSockets: 0,
  phonePeers: 0,
  phoneCloses: 0,
  hostPeers: 0,
  hostDisconnects: 0,
  offers: 0,
  earlyCandidates: 0,
  earlyHostCandidates: 0,
  candidates: 0,
  duplicateCandidates: 0,
  relayRequests: 0,
  sessionEnds: 0,
};

function channelKind(label: string): Channel | null {
  if (label === TEAM_PROTOCOL_V2_CHANNELS.rpc) return "rpc";
  if (label === TEAM_PROTOCOL_V2_CHANNELS.events) return "events";
  if (label === TEAM_PROTOCOL_V2_CHANNELS.files) return "files";
  if (label === "openbot.remote-desktop.signal.v1") return "desktop";
  return null;
}

function sdpFingerprint(sdp: string | undefined): string {
  const fingerprint = sdp
    ?.match(/^a=fingerprint:sha-256\s+([^\r\n]+)$/imu)?.[1]
    ?.trim()
    .toUpperCase();
  if (!fingerprint) throw new Error("The SDP has no DTLS fingerprint.");
  return fingerprint;
}

interface SocketData {
  link: HostLink | null;
}

const links = new Map<string, HostLink>();
const resumeLinks = new Map<string, HostLink>();
const tickets = new Map<string, TicketClaims>();

class HostBridge extends TeamWebRtcBridge {
  override readonly send = (peerId: string, channel: Channel, data: string | ArrayBuffer) => {
    const link = links.get(peerId);
    if (link?.open) return Effect.sync(() => link.send(channel, data));
    return Effect.fail(new RemoteWorkflowError({ cause: new Error("The data channel is closed.") }));
  };

  override readonly disconnectPeer = (peerId: string) => Effect.sync(() => links.get(peerId)?.close());
}

const hostBridge = new HostBridge();
let makeHostPeer: (peerId: string) => HostPeer = () => {
  throw new Error("The host is not ready.");
};

class HostLink {
  readonly peerId = `host-peer-${counts.hostPeers + 1}`;
  readonly connection = new LibDataChannelPeerConnection({ iceServers: [], ...LOCAL_ICE });
  readonly channels = new Map<Channel, RTCDataChannel>();
  readonly queued: { channel: Channel; data: string | ArrayBuffer }[] = [];
  socket: ServerWebSocket<SocketData>;
  hostPeer: HostPeer | null = null;
  ready = false;
  open = false;
  closed = false;
  sentCandidates = 0;
  answered = false;
  acceptedCandidates = 0;
  holdPath: string | null = null;
  held: string[] = [];

  constructor(
    socket: ServerWebSocket<SocketData>,
    readonly claims: TicketClaims,
    readonly connectionId: string,
  ) {
    this.socket = socket;
    counts.hostPeers += 1;
    links.set(this.peerId, this);
    this.connection.onicecandidate = (event) => {
      const candidate = event.candidate;
      if (!candidate?.candidate || this.closed) return;
      this.sentCandidates++;
      if (!this.answered) counts.earlyHostCandidates++;
      this.signal({
        type: "ice-candidate",
        version: SIGNAL_PROTOCOL_VERSION,
        connectionId,
        channel: "team",
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex: candidate.sdpMLineIndex ?? null,
      });
      changed();
    };
    this.connection.ondatachannel = (event) => {
      const channel = event.channel;
      const kind = channelKind(channel.label);
      if (!kind) return;
      channel.binaryType = "arraybuffer";
      this.channels.set(kind, channel);
      const decoder = new TeamWebRtcPayloadDecoder();
      channel.onmessage = (message) => {
        const data = decoder.push(message.data);
        if (data !== undefined) this.receive(kind, data);
      };
      channel.onclose = () => this.lost();
      channel.onopen = () => void this.opened();
      if (channel.readyState === "open") void this.opened();
    };
    this.connection.onconnectionstatechange = () => {
      const state = this.connection.connectionState;
      if (state === "failed" || state === "closed" || state === "disconnected") this.lost();
    };
  }

  signal(message: unknown): void {
    if (this.socket.readyState === 1) this.socket.send(JSON.stringify(message));
  }

  receivedOffer = false;
  private readonly phoneCandidates = new Set<string>();
  private signalChain = Promise.resolve();

  receiveSignal(message: SignalStandInMessage): void {
    this.signalChain = this.signalChain
      .then(async () => {
        if (this.closed) return;
        if (message.type === "offer" && message.sdp) await this.offer(message.sdp);
        else if (message.type === "ice-candidate" && message.candidate)
          await this.candidate(message.candidate, message.sdpMid, message.sdpMLineIndex);
      })
      .catch(() => this.close());
  }

  async offer(sdp: string): Promise<void> {
    this.receivedOffer = true;
    counts.offers += 1;
    for (const line of sdp.split(/\r?\n/u)) {
      if (line.startsWith("a=candidate:")) this.phoneCandidates.add(line.slice(2).trim());
    }
    await this.connection.setRemoteDescription({ type: "offer", sdp });
    const answer = await this.connection.createAnswer();
    await this.connection.setLocalDescription(answer);
    if (candidateBeforeAnswer) await until(() => this.sentCandidates > 0 || this.closed);
    if (this.closed) return;
    this.answered = true;
    this.signal({
      type: "answer",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId: this.connectionId,
      channel: "team",
      sdp: answer.sdp,
    });
  }

  async candidate(candidate: string, sdpMid: string | null, sdpMLineIndex: number | null): Promise<void> {
    counts.candidates += 1;
    const line = candidate.trim().replace(/^a=/u, "");
    if (this.phoneCandidates.has(line)) counts.duplicateCandidates++;
    this.phoneCandidates.add(line);
    if (!this.receivedOffer) counts.earlyCandidates += 1;
    await this.connection.addIceCandidate({ candidate, sdpMid, sdpMLineIndex });
    this.acceptedCandidates++;
  }

  async opened(): Promise<void> {
    const kinds: Channel[] = ["rpc", "events", "files", "desktop"];
    if (this.open || !kinds.every((kind) => this.channels.get(kind)?.readyState === "open")) return;
    this.open = true;
    const hostPeer = makeHostPeer(this.peerId);
    this.hostPeer = hostPeer;
    await Effect.runPromise(
      hostPeer.incoming({
        hostId: this.claims.hostId,
        connectionId: this.connectionId,
        sessionId: this.claims.sessionId,
        userId: this.claims.userId,
        membershipId: this.claims.membershipId,
        role: this.claims.role,
        sessionExpiresAt: this.claims.sessionExpiresAt,
      }),
    );
    hostBridge.emit("connected", this.peerId, {
      localFingerprint: sdpFingerprint(this.connection.localDescription?.sdp),
      remoteFingerprint: sdpFingerprint(this.connection.remoteDescription?.sdp),
    });
    this.ready = true;
    for (const { channel, data } of this.queued.splice(0)) hostBridge.emit("data", this.peerId, channel, data);
  }

  receive(channel: Channel, data: unknown): void {
    if (!isString(data) && !(data instanceof ArrayBuffer)) return;
    if (channel === "rpc" && this.holdPath && isString(data)) {
      const frame = decodeTeamProtocolV2RpcFrame(data);
      if (frame.type === "request" && isDynamicRecord(frame.payload) && frame.payload.path === this.holdPath) {
        this.held.push(data);
        changed();
        return;
      }
    }
    if (!this.ready) this.queued.push({ channel, data });
    else hostBridge.emit("data", this.peerId, channel, data);
  }

  release() {
    this.holdPath = null;
    for (const data of this.held.splice(0)) this.receive("rpc", data);
  }

  send(channel: Channel, data: string | ArrayBuffer): void {
    const target = this.channels.get(channel);
    if (target?.readyState !== "open") return;
    if (isString(data)) target.send(data);
    else target.send(data);
  }

  lost(): void {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    counts.hostDisconnects += 1;
    links.delete(this.peerId);
    changed();
    hostBridge.emit("disconnected", this.peerId);
    const hostPeer = this.hostPeer;
    this.hostPeer = null;
    if (hostPeer) void Effect.runPromise(hostPeer.dispose()).catch(() => undefined);
    try {
      this.connection.close();
    } catch {}
  }

  close(): void {
    this.lost();
    try {
      this.socket.close();
    } catch {}
  }
}

interface SignalStandInMessage {
  type: string;
  token: string | null;
  sdp: string | null;
  candidate: string | null;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

function signalMessage(raw: string | Buffer): SignalStandInMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(String(raw));
  } catch {
    return null;
  }
  if (!isDynamicRecord(value) || !isString(value.type)) return null;
  const text = (field: unknown) => (isString(field) ? field : null);
  return {
    type: value.type,
    token: text(value.token),
    sdp: text(value.sdp),
    candidate: text(value.candidate),
    sdpMid: text(value.sdpMid),
    sdpMLineIndex: typeof value.sdpMLineIndex === "number" ? value.sdpMLineIndex : null,
  };
}

const signal = Bun.serve<SocketData>({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request, server) {
    counts.signalSockets += 1;
    if (server.upgrade(request, { data: { link: null } })) return undefined;
    return new Response("upgrade required", { status: 426 });
  },
  websocket: {
    close(socket) {
      const link = socket.data.link;
      if (link?.socket === socket && !link.receivedOffer) link.lost();
    },
    message(socket, raw) {
      const message = signalMessage(raw);
      if (!message) return;
      if (message.type === "hello" && message.token) {
        const resumed = resumeLinks.get(message.token);
        if (resumed && !resumed.closed) {
          resumed.socket = socket;
          socket.data.link = resumed;
          socket.send(
            JSON.stringify({
              type: "ready",
              version: SIGNAL_PROTOCOL_VERSION,
              connectionId: resumed.connectionId,
              resumeToken: message.token,
              iceServers: STUN_PLACEHOLDER,
            }),
          );
          return;
        }
        const claims = tickets.get(message.token);
        if (!claims) {
          socket.send(
            JSON.stringify({
              type: "error",
              version: SIGNAL_PROTOCOL_VERSION,
              code: "authentication_required",
              message: "Unknown ticket.",
            }),
          );
          return;
        }
        const link = new HostLink(socket, claims, randomUUID());
        const resumeToken = `resume-${randomUUID()}`;
        resumeLinks.set(resumeToken, link);
        socket.data.link = link;
        socket.send(
          JSON.stringify({
            type: "ready",
            version: SIGNAL_PROTOCOL_VERSION,
            connectionId: link.connectionId,
            resumeToken,
            iceServers: STUN_PLACEHOLDER,
            ...(relayMode === "disabled" ? {} : { capabilities: [SIGNAL_TEAM_RELAY_CAPABILITY] }),
          }),
        );
        return;
      }
      const link = socket.data.link;
      if (!link || link.closed) return;
      if (message.type === "disconnect") link.close();
      else if (message.type === "team-relay-request") {
        counts.relayRequests++;
        if (relayMode === "refused")
          socket.send(
            JSON.stringify({
              type: "team-relay-unavailable",
              version: SIGNAL_PROTOCOL_VERSION,
              connectionId: link.connectionId,
            }),
          );
        changed();
      } else link.receiveSignal(message);
    },
  },
});
const signalUrl = `ws://127.0.0.1:${signal.port}/v1/connect`;

interface ConnectionUpdate {
  hostId: string;
  state: string;
  message: string | null;
}

interface PhoneClient {
  connect(hostId: string, hostPublicKey: string): Promise<{ kept: boolean }>;
  newPage(): void;
  request: TeamApiRequest;
}

interface PhoneTransport {
  client: PhoneClient;
  setActive(active: boolean): void;
  close(): void;
}

interface PhoneHandlers {
  onTeamEvent(hostId: string, event: unknown): void;
  onSyncEvent(hostId: string, value: unknown): void;
  onConnectionUpdate(update: ConnectionUpdate): void;
  onDiagnostic(step: string, detail: string | undefined): void;
  onPhase(phase: string): void;
  onMembershipChanged(): Promise<void>;
  onAccountProfileChanged(): Promise<void>;
  onNetworkRestored(): void;
  onNewPage(): void;
}

type CreatePhoneTransport = (
  hostId: string,
  directory: unknown,
  handlers: { current: PhoneHandlers },
  options: { endsSession: boolean },
) => PhoneTransport | null;

function isNativeTransportModule(value: unknown): value is {
  createNativeTeamTransport: CreatePhoneTransport;
  nativeTeamTransportAvailable: boolean;
} {
  return (
    isDynamicRecord(value) &&
    typeof value.createNativeTeamTransport === "function" &&
    typeof value.nativeTeamTransportAvailable === "boolean"
  );
}

function isDecoderModule(value: unknown): value is {
  StrictUtf8Decoder: new (label?: string, options?: { fatal?: boolean }) => { decode(input?: Uint8Array): string };
} {
  return isDynamicRecord(value) && typeof value.StrictUtf8Decoder === "function";
}

function isAgentList(value: unknown): value is ClientAgentSummary[] {
  return Array.isArray(value) && value.every((agent) => isDynamicRecord(agent) && isString(agent.id));
}

function agentsOf(body: unknown): ClientAgentSummary[] {
  if (isAgentList(body)) return body;
  if (isDynamicRecord(body) && isAgentList(body.agents)) return body.agents;
  throw new Error("The host did not answer with an agent list.");
}

function decoderCorpus(): Uint8Array[] {
  const encoder = new TextEncoder();
  return [
    encoder.encode(""),
    encoder.encode("plain ascii"),
    encoder.encode("Zażółć gęślą jaźń 🙂 日本語 ✓"),
    encoder.encode("\u{10FFFF}\u{1F600}ࠀ߿"),
    new Uint8Array([0xef, 0xbb, 0xbf, 0x41]),
    new Uint8Array([0xc0, 0x80]),
    new Uint8Array([0xe0, 0x80, 0x80]),
    new Uint8Array([0xed, 0xa0, 0x80]),
    new Uint8Array([0xf4, 0x90, 0x80, 0x80]),
    new Uint8Array([0xf0, 0x9f, 0x98]),
    new Uint8Array([0x80]),
    new Uint8Array([0xff, 0x41]),
  ];
}

function decodeOutcome(decode: () => string): string {
  try {
    return `ok:${decode()}`;
  } catch {
    return "error";
  }
}

const root = await mkdtemp(join(tmpdir(), "openbot-mobile-native-transport-"));
const userData = join(root, "user-data");
const unused = () => Effect.die(new Error("Not used by this check."));
const agentBrowser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};
const teamBrowser: TeamApiBrowser = {
  listTabs: () => [],
  getControlState: () => ({ sessions: [] }),
  open: unused,
  activate: unused,
  navigate: unused,
  reload: unused,
  stop: unused,
  answerPermission: unused,
  takeUserControl: unused,
  startTeach: unused,
  stopTeach: () => [],
  releaseUserControl: () => {},
  releaseUserControlHeldBy: () => {},
  releaseUserControlRefused: () => {},
  close: unused,
  capturePreview: unused,
  setVisible: unused,
  getDisplayState: () => ({ tabs: [], activeTabId: null }),
  loadUrl: unused,
  isPrivate: () => false,
  startView: unused,
  dispatchViewInput: unused,
  copyViewSelection: unused,
  answerViewDialog: unused,
  importSignIn: unused,
  answerHttpSignIn: unused,
  changeElementNotes: unused,
  takeElementNotes: unused,
};

const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const database = new OpenBotDatabase(userData);
const agentStore = new AgentStore(userData, join(root, "home"), database);
const mailbox = new MailboxStore(userData, agentStore.sharedRoot, agentStore.database);
const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
let server: InstanceType<typeof TeamApiServer> | undefined;
const opened: { phone: PhoneTransport | null } = { phone: null };

interface PhoneLog {
  updates: ConnectionUpdate[];
  deltas: { messageId: string; delta: string; revision: number }[];
  diagnostics: string[];
  phases: string[];
  newPages: number;
}

const phoneLog: PhoneLog = { updates: [], deltas: [], diagnostics: [], phases: [], newPages: 0 };
const handlers: PhoneHandlers = {
  onTeamEvent: (_hostId, event) => {
    const agentEvent = isDynamicRecord(event) && event.type === "agent-event" ? event.event : event;
    if (
      isDynamicRecord(agentEvent) &&
      agentEvent.type === "conversation-delta" &&
      isString(agentEvent.messageId) &&
      isString(agentEvent.delta) &&
      typeof agentEvent.revision === "number"
    )
      phoneLog.deltas.push({ messageId: agentEvent.messageId, delta: agentEvent.delta, revision: agentEvent.revision });
    changed();
  },
  onSyncEvent: () => undefined,
  onConnectionUpdate: (update) => {
    phoneLog.updates.push({ hostId: update.hostId, state: update.state, message: update.message });
    changed();
  },
  onDiagnostic: (diagnostic) => {
    phoneLog.diagnostics.push(diagnostic);
  },
  onPhase: (phase) => {
    phoneLog.phases.push(phase);
  },
  onMembershipChanged: async () => undefined,
  onAccountProfileChanged: async () => undefined,
  onNetworkRestored: () => undefined,
  onNewPage: () => {
    phoneLog.newPages += 1;
  },
};
const lastState = () => phoneLog.updates.at(-1)?.state ?? null;

try {
  const decoderModule = await import(join(MOBILE, "features", "workspace", "model", "strict-utf8-decoder.ts"));
  if (!isDecoderModule(decoderModule)) throw new Error("strict-utf8-decoder.ts has no StrictUtf8Decoder.");
  const { StrictUtf8Decoder } = decoderModule;

  await step("The strict UTF-8 decoder of the phone runtime decodes as TextDecoder does", async () => {
    const different = decoderCorpus().flatMap((bytes, index) => {
      const expected = decodeOutcome(() => new NodeTextDecoder("utf-8", { fatal: true }).decode(bytes));
      const actual = decodeOutcome(() => new StrictUtf8Decoder("utf-8", { fatal: true }).decode(bytes));
      const expectedLoose = decodeOutcome(() => new NodeTextDecoder("utf-8").decode(bytes));
      const actualLoose = decodeOutcome(() => new StrictUtf8Decoder("utf-8").decode(bytes));
      return expected === actual && expectedLoose === actualLoose
        ? []
        : [{ index, expected, actual, expectedLoose, actualLoose }];
    });
    assert.deepEqual(different, []);
    return { cases: decoderCorpus().length };
  });

  Reflect.deleteProperty(globalThis, "TextDecoder");
  Reflect.deleteProperty(globalThis, "RTCPeerConnection");

  const setup = await step(
    "Start a host and connect the phone over the native transport",
    async () => {
      await runCauseEffect(sidebar.initialize());
      await runCauseEffect(agentStore.initialize());
      await runCauseEffect(mailbox.initialize());
      await runCauseEffect(team.initialize());
      const agent = await runCauseEffect(
        agentStore.createAgent({
          name: "Native transport fixture",
          description: "Synthetic agent for the native transport check",
          avatarSeed: "mobile-native-transport",
          avatarHue: null,
        }),
      );
      const service = new AgentService({ store: agentStore, mailbox, browser: agentBrowser, sidebarLayout: sidebar });
      await runCauseEffect(team.configure("E2E Native Transport Host", OWNER.username, OWNER.password));
      const ownerId = team.getOwnerMemberId();
      const identity = team.getIdentity();
      assert.ok(ownerId && identity, "The host has no owner or identity.");
      server = new TeamApiServer({
        store: team,
        agents: service,
        agentTasks: service,
        mailbox,
        browser: teamBrowser,
        sidebarLayout: sidebar,
        appVersion: APP_VERSION,
        channels: service.channels,
        agentCount: () => 1,
      });
      const hostPort = await Effect.runPromise(server.start());
      const serverId = identity.serverId;
      makeHostPeer = (peerId) =>
        new TeamWebRtcHostPeer(
          {
            bridge: hostBridge,
            store: team,
            appVersion: APP_VERSION,
            transferDirectory: join(root, "host-transfers"),
            verifyClientTicket: (ticket) => {
              const claims = tickets.get(ticket);
              return claims
                ? Effect.succeed(claims)
                : Effect.fail(new RemoteWorkflowError({ cause: new Error("Unknown ticket.") }));
            },
          },
          { peerId, hostId: serverId, localApiPort: hostPort },
        );
      const directory = {
        createBootstrap: (hostId: string, clientPublicKey: string, existingSessionId: string | null) =>
          Effect.sync(() => {
            const sessionId = existingSessionId ?? randomUUID();
            const ticket = `ticket-${randomUUID()}`;
            counts.tickets += 1;
            tickets.set(ticket, {
              sessionId,
              hostId,
              userId: `account-${ownerId}`,
              membershipId: ownerId,
              authEpoch: 1,
              sessionExpiresAt: Math.floor(Date.now() / 1_000) + 3_600,
              role: "owner",
              clientPublicKey,
            });
            return { sessionId, signalUrl, ticket };
          }),
        startSession: () => Effect.succeed(randomUUID()),
        endSession: () =>
          Effect.sync(() => {
            counts.sessionEnds += 1;
            changed();
          }),
      };
      const transportModule = await import(
        join(MOBILE, "features", "workspace", "components", "native-team-transport.ts")
      );
      if (!isNativeTransportModule(transportModule)) throw new Error("native-team-transport.ts changed its exports.");
      assert.equal(transportModule.nativeTeamTransportAvailable, true, "The native WebRTC module is not seen.");
      const transport = transportModule.createNativeTeamTransport(
        serverId,
        directory,
        { current: handlers },
        { endsSession: true },
      );
      assert.ok(transport, "The native transport did not start.");
      opened.phone = transport;
      transport.setActive(true);
      const connected = await transport.client.connect(serverId, identity.publicKey);
      await until(() => lastState() === "online");
      assert.equal(nativeWebRtc.registerGlobalsCalls, 1, "react-native-webrtc globals were not registered once.");
      assert.equal(
        globalThis.TextDecoder,
        StrictUtf8Decoder,
        "The runtime without TextDecoder did not get the decoder.",
      );
      return { service, transport, serverId, hostPublicKey: identity.publicKey, agentId: agent.id, connected };
    },
    ({ connected }) => ({
      kept: connected.kept,
      registerGlobalsCalls: nativeWebRtc.registerGlobalsCalls,
      phases: [...phoneLog.phases],
    }),
  );
  const { service, transport, serverId, hostPublicKey, agentId } = setup;

  const loadAgents = async () => {
    const agents = await transport.client.request("GET", TEAM_API_ROUTES.agents.all, agentsOf);
    assert.ok(
      agents.some((agent) => agent.id === agentId),
      "The agent list from the host does not have the fixture agent.",
    );
    return agents.length;
  };

  await step("Load the agents of the host", loadAgents, (agentCount) => ({ agentCount }));

  const uploadLargeFile = async () => {
    const bytes = new Uint8Array(randomBytes(LARGE_FILE_BYTES));
    const ref = `file:///${randomUUID()}.bin`;
    PhoneFile.contents.set(ref, bytes);
    try {
      return await Effect.runPromise(
        uploadAttachmentDraft(transport.client.request, {
          name: "large.bin",
          mimeType: "application/octet-stream",
          base64: "",
          maxBytes: bytes.length,
          file: { ref, size: bytes.length },
        }).pipe(Effect.mapError(({ cause }) => cause)),
      );
    } finally {
      PhoneFile.contents.delete(ref);
    }
  };

  await step("Upload a file larger than the native send queue on one connection", async () => {
    const updates = phoneLog.updates.length;
    nativeQueue.peakFileBytes = 0;
    const attachment = await uploadLargeFile();
    assert.equal(attachment.size, LARGE_FILE_BYTES);
    assert.ok(nativeQueue.peakFileBytes > FULL_QUEUE_BYTES, "The queue never filled, so the check proves nothing.");
    assert.ok(nativeQueue.peakFileBytes < NATIVE_QUEUE_LIMIT_BYTES / 2);
    assert.equal(phoneLog.updates.length, updates, "The connection changed during the upload.");
    return { fileBytes: attachment.size, peakQueuedBytes: nativeQueue.peakFileBytes };
  });

  await step("Continue an upload that waited for the queue while the app was in the background", async () => {
    const tickets = counts.tickets;
    const { setTimeout: realSetTimeout, clearTimeout: realClearTimeout } = globalThis;
    const limits = new Map<unknown, { check: () => void; stop: () => void }>();
    const takeLimit = () => {
      const [limit] = limits.values();
      assert.ok(limit && limits.size === 1, "The upload does not wait for the queue.");
      limits.clear();
      limit.stop();
      return limit.check;
    };
    Reflect.set(globalThis, "setTimeout", (handler: () => void, delay?: number, ...rest: unknown[]) => {
      const timer = realSetTimeout(handler, delay, ...rest);
      if (delay === DRAIN_LIMIT_MS) {
        limits.set(timer, { check: handler, stop: () => realClearTimeout(timer) });
        changed();
      }
      return timer;
    });
    Reflect.set(globalThis, "clearTimeout", (timer: Parameters<typeof realClearTimeout>[0]) => {
      limits.delete(timer);
      realClearTimeout(timer);
    });
    try {
      nativeQueue.peakFileBytes = 0;
      const upload = uploadLargeFile();
      upload.catch(() => undefined);
      await until(() => nativeQueue.peakFileBytes > FULL_QUEUE_BYTES);
      nativeQueue.holdFiles = true;
      await until(() => limits.size === 2);
      transport.setActive(false);
      takeLimit()();
      const nextLimit = takeLimit();
      transport.setActive(true);
      nextLimit();
      nativeQueue.holdFiles = false;
      const attachment = await upload;
      assert.equal(attachment.size, LARGE_FILE_BYTES);
      assert.equal(counts.tickets, tickets);
      return { fileBytes: attachment.size };
    } finally {
      nativeQueue.holdFiles = false;
      Object.assign(globalThis, { setTimeout: realSetTimeout, clearTimeout: realClearTimeout });
    }
  });

  await step("Keep both ICE sockets on the test interface", async () => {
    const host = [...links.values()].find((link) => link.open);
    assert.ok(host && phoneConnection);
    for (const connection of [phoneConnection, host.connection]) {
      const pair = connection.selectedCandidatePair();
      assert.ok(pair && pair.local.address === LOCAL_ICE.bindAddress && pair.remote.address === LOCAL_ICE.bindAddress);
      assert.ok(connection.ext_localCandidates.every((candidate) => candidate.address === LOCAL_ICE.bindAddress));
    }
    return { connectedPeers: 2 };
  });

  const streamReply = async (label: string, chunks: number) => {
    const messageId = `message-${label}`;
    const start = phoneLog.deltas.length;
    const sent: string[] = [];
    for (let index = 0; index < chunks; index += 1) {
      const delta = `${index} Zażółć 🙂 ${"x".repeat(index % 7)} `;
      sent.push(delta);
      const event: AgentEvent = {
        type: "conversation-delta",
        agentId,
        threadId: "thread-native-transport",
        turnId: `turn-${label}`,
        messageId,
        delta,
        createdAt: new Date().toISOString(),
        revision: index + 1,
      };
      service.emit("event", event);
    }
    await until(() => phoneLog.deltas.slice(start).filter((delta) => delta.messageId === messageId).length >= chunks);
    const received = phoneLog.deltas.slice(start).filter((delta) => delta.messageId === messageId);
    assert.deepEqual(
      received.map((delta) => delta.revision),
      sent.map((_, index) => index + 1),
      "The reply chunks arrived out of order.",
    );
    assert.equal(received.map((delta) => delta.delta).join(""), sent.join(""), "The reply text changed on the way.");
    return { chunks: received.length, characters: sent.join("").length };
  };

  await step("Stream a reply from the host to the phone", () => streamReply("first", REPLY_CHUNKS));

  await step("Keep a healthy connection on return to the phone app", async () => {
    const before = counts.tickets;
    transport.setActive(false);
    transport.setActive(true);
    const result = await transport.client.connect(serverId, hostPublicKey);
    assert.equal(result.kept, true);
    assert.equal(counts.tickets, before);
    return { agentCount: await loadAgents() };
  });

  await step("Replace a failed connection on return and keep the session", async () => {
    const previous = phoneConnection;
    assert.ok(previous);
    const before = counts.tickets;
    const session = [...tickets.values()].at(-1)?.sessionId;
    assert.ok(session);
    transport.setActive(false);
    previous.failed = true;
    transport.setActive(true);
    const result = await transport.client.connect(serverId, hostPublicKey);
    assert.equal(result.kept, false);
    assert.notEqual(phoneConnection, previous);
    assert.equal(counts.tickets, before + 1);
    assert.equal([...tickets.values()].at(-1)?.sessionId, session);
    return { agentCount: await loadAgents(), reply: await streamReply("after-resume", 12) };
  });

  await step("Send the offer before candidates that arrive during local setup", async () => {
    assert.ok(counts.candidates > 0);
    assert.equal(counts.earlyCandidates, 0);
    return { candidates: counts.candidates };
  });

  for (const reject of [false, true]) {
    const name = reject ? "Replace a rejected offer once" : "Finish the pending offer when Signal is ready first";
    await step(name, async () => {
      const previous = phoneConnection;
      assert.ok(previous);
      const session = [...tickets.values()].at(-1)?.sessionId;
      assert.ok(session);
      const before = { ...counts };
      const held = { reject, inspected: false, released: false };
      nextOffer = held;
      transport.setActive(false);
      previous.failed = true;
      transport.setActive(true);
      const connecting = transport.client.connect(serverId, hostPublicKey);
      await until(() => held.inspected);
      assert.equal(counts.offers, before.offers);
      held.released = true;
      changed();
      assert.equal((await connecting).kept, false);
      assert.ok(phoneConnection && phoneConnection !== previous);
      const candidate = phoneConnection.ext_localCandidates[0];
      assert.ok(candidate);
      phoneConnection.dispatchEvent(new RTCPeerConnectionIceEvent(candidate));
      const agentCount = await loadAgents();
      const peers = counts.phonePeers - before.phonePeers;
      assert.equal(peers, reject ? 2 : 1);
      assert.equal(counts.phoneCloses - before.phoneCloses, peers);
      assert.equal(counts.tickets, before.tickets + 1);
      assert.equal([...tickets.values()].at(-1)?.sessionId, session);
      assert.equal(counts.offers, before.offers + 1);
      assert.equal(counts.duplicateCandidates, 0);
      return { peers, agentCount, offers: counts.offers - before.offers, duplicates: counts.duplicateCandidates };
    });
  }

  for (const relay of ["disabled", "refused", "silent"] as const) {
    await step(`Replace a stalled offer once when the relay is ${relay}`, async () => {
      const previous = phoneConnection;
      assert.ok(previous);
      const before = { ...counts };
      const held = { reject: false, inspected: false, released: false };
      nextOffer = held;
      relayMode = relay;
      try {
        transport.setActive(false);
        previous.failed = true;
        transport.setActive(true);
        assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, false);
        assert.ok(held.inspected);
      } finally {
        held.released = true;
        changed();
        relayMode = "silent";
      }
      const agentCount = await loadAgents();
      assert.equal(counts.offers, before.offers + 1);
      assert.equal(counts.phonePeers, before.phonePeers + 2);
      assert.equal(counts.phoneCloses, before.phoneCloses + 2);
      assert.equal(counts.tickets, before.tickets + 1);
      assert.equal(counts.relayRequests, before.relayRequests + Number(relay !== "disabled"));
      return { agentCount, relayRequests: counts.relayRequests - before.relayRequests };
    });
  }

  await step("Request the relay during a stalled offer and cancel the offer in the background", async () => {
    const previous = phoneConnection;
    assert.ok(previous);
    const before = { ...counts };
    const held = { reject: false, inspected: false, released: false };
    nextOffer = held;
    transport.setActive(false);
    previous.failed = true;
    transport.setActive(true);
    const canceled = assert.rejects(transport.client.connect(serverId, hostPublicKey));
    await until(() => counts.relayRequests > before.relayRequests);
    assert.ok(held.inspected);
    transport.setActive(false);
    await canceled;
    await until(() => links.size === 0);
    held.released = true;
    changed();
    transport.setActive(true);
    assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, false);
    const agentCount = await loadAgents();
    assert.equal(counts.offers, before.offers + 1);
    assert.equal(counts.phonePeers, before.phonePeers + 2);
    assert.equal(counts.phoneCloses, before.phoneCloses + 2);
    assert.equal(counts.relayRequests, before.relayRequests + 1);
    return { agentCount, relayRequests: counts.relayRequests - before.relayRequests };
  });

  await step("Connect again after the connection drops", async () => {
    const offlineAt = phoneLog.updates.length;
    for (const link of [...links.values()]) link.close();
    await until(() => phoneLog.updates.slice(offlineAt).some((update) => update.state === "offline"));
    const ticketsBefore = counts.tickets;
    const onlineAt = phoneLog.updates.length;
    await transport.client.connect(serverId, hostPublicKey);
    await until(() => phoneLog.updates.slice(onlineAt).some((update) => update.state === "online"));
    const agentCount = await loadAgents();
    const reply = await streamReply("after-drop", 12);
    return { newTickets: counts.tickets - ticketsBefore, agentCount, reply };
  });

  await step("Make a new peer on refresh and connect with it", async () => {
    const peersBefore = counts.hostPeers;
    transport.client.newPage();
    assert.equal(phoneLog.newPages, 1, "The refresh did not tell the connection about the new page.");
    const onlineAt = phoneLog.updates.length;
    await transport.client.connect(serverId, hostPublicKey);
    await until(() => phoneLog.updates.slice(onlineAt).some((update) => update.state === "online"));
    const agentCount = await loadAgents();
    const reply = await streamReply("after-refresh", 12);
    return { newHostPeers: counts.hostPeers - peersBefore, agentCount, reply };
  });

  const compatibility = () =>
    readTeamHostCompatibility(
      () => transport.client.request("GET", TEAM_API_ROUTES.compatibility, (value) => value),
      TEAM_WEB_CLIENT_PROTOCOL,
    );
  const verified = await compatibility();
  assert.equal(verified.support.appVersion, APP_VERSION);

  await step("Connect directly when a host candidate arrives before the answer", async () => {
    const before = counts.tickets;
    const early = counts.earlyHostCandidates;
    candidateBeforeAnswer = true;
    try {
      transport.client.newPage();
      assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, false);
      assert.ok(counts.earlyHostCandidates > early);
      assert.equal(phoneConnection?.ext_remoteCandidates.length, counts.earlyHostCandidates - early);
      assert.equal(counts.tickets, before + 1);
      assert.deepEqual(await compatibility(), verified);
      return { agentCount: await loadAgents(), earlyCandidates: counts.earlyHostCandidates - early };
    } finally {
      candidateBeforeAnswer = false;
    }
  });

  const loadTasks = async () => {
    const snapshot = await Effect.runPromise(listAgentTasks(transport.client.request, agentId));
    assert.equal(snapshot.agentId, agentId);
    const branches = await Effect.runPromise(listAgentThreadBranches(transport.client.request, agentId));
    assert.deepEqual(branches, []);
  };

  await step("Check the connection while two task reads are in flight and one waits", async () => {
    const link = [...links.values()].findLast((item) => item.open);
    assert.ok(link);
    link.holdPath = AGENT_TASKS_ROUTES.list;
    const reads = Promise.allSettled([loadTasks(), loadTasks(), loadTasks()]);
    try {
      await until(() => link.held.length === 2);
      assert.deepEqual(await compatibility(), verified);
      assert.equal(link.held.length, 2);
    } finally {
      link.release();
    }
    const results = await reads;
    for (const result of results) if (result.status === "rejected") throw result.reason;
    return { taskLists: results.length, branchLists: results.length };
  });

  await step("Time ten new connections, returns and replacements through the first read", async () => {
    const samples: { connectMs: number[]; resumeMs: number[]; reconnectMs: number[] } = {
      connectMs: [],
      resumeMs: [],
      reconnectMs: [],
    };
    const measure = async (kept: boolean) => {
      const started = performance.now();
      const ticketsBefore = counts.tickets;
      assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, kept);
      assert.deepEqual(await compatibility(), verified);
      await loadAgents();
      assert.equal(counts.tickets - ticketsBefore, kept ? 0 : 1);
      return Math.round((performance.now() - started) * 10) / 10;
    };
    for (let index = 0; index < 10; index++) {
      transport.client.newPage();
      samples.connectMs.push(await measure(false));
      transport.setActive(false);
      transport.setActive(true);
      samples.resumeMs.push(await measure(true));
      assert.ok(phoneConnection);
      transport.setActive(false);
      phoneConnection.failed = true;
      transport.setActive(true);
      samples.reconnectMs.push(await measure(false));
    }
    return samples;
  });

  const holdCheck = async (stats: PhoneConnection["stats"]) => {
    const link = [...links.values()].findLast((item) => item.open);
    assert.ok(link && phoneConnection);
    phoneConnection.stats = stats;
    link.holdPath = TEAM_API_ROUTES.compatibility;
    const check = compatibility();
    await until(() => link.held.length > 0);
    return { link, check };
  };

  for (const stats of ["live", "missing"] as const) {
    await step(
      `Keep the same peer when other reads succeed during a delayed return check with ${stats} stats`,
      async () => {
        const before = counts.tickets;
        const updates = phoneLog.updates.length;
        transport.setActive(false);
        transport.setActive(true);
        assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, true);
        const { link, check } = await holdCheck(stats);
        const read = stats === "live" ? loadAgents : loadTasks;
        const replies: Promise<boolean>[] = [];
        const send = () =>
          replies.push(
            read().then(
              () => true,
              () => false,
            ),
          );
        const traffic = setInterval(send, 750);
        try {
          send();
          assert.deepEqual(await check, verified);
        } finally {
          clearInterval(traffic);
          link.release();
        }
        const results = await Promise.all(replies);
        assert.ok(results.length > 1 && results.every(Boolean));
        assert.equal(counts.tickets, before);
        assert.ok(!phoneLog.updates.slice(updates).some((update) => update.state === "offline"));
        assert.deepEqual(await compatibility(), verified);
        return {
          reads: stats === "live" ? "agents" : "tasks and branches",
          answered: results.length,
          newTickets: counts.tickets - before,
          agentCount: await loadAgents(),
        };
      },
    );
  }

  await step("Cancel a return check when the app goes back to the background", async () => {
    const { link, check } = await holdCheck("live");
    const cancelled = assert.rejects(check);
    transport.setActive(false);
    await cancelled;
    link.release();
    transport.setActive(true);
    await transport.client.connect(serverId, hostPublicKey);
    assert.deepEqual(await compatibility(), verified);
    return { agentCount: await loadAgents() };
  });

  for (const scenario of ["missing", "stalled", "live", "stale"] as const) {
    const stats = scenario === "stale" ? "live" : scenario;
    const name =
      scenario === "stale"
        ? "Detect a lost path after a single early reply and reconnect"
        : `Detect a lost path with ${stats} stats and reconnect`;
    await step(name, async () => {
      const before = counts.tickets;
      const updates = phoneLog.updates.length;
      await loadAgents();
      const started = performance.now();
      const { check } = await holdCheck(stats);
      const failed = assert.rejects(check);
      if (stats === "stalled" || scenario === "stale") await loadAgents();
      await failed;
      await until(() => phoneLog.updates.slice(updates).some((update) => update.state === "offline"));
      const detectionMs = Math.round(performance.now() - started);
      assert.ok(detectionMs <= (stats === "stalled" ? 3_000 : stats === "missing" ? 5_000 : 16_000));
      const reconnectAt = performance.now();
      assert.equal((await transport.client.connect(serverId, hostPublicKey)).kept, false);
      assert.deepEqual(await compatibility(), verified);
      const agentCount = await loadAgents();
      assert.equal(counts.tickets, before + 1);
      return { detectionMs, reconnectMs: Math.round(performance.now() - reconnectAt), agentCount };
    });
  }

  await step("A closed transport refuses requests and the host sees the phone leave", async () => {
    const sessionEndsBefore = counts.sessionEnds;
    transport.close();
    opened.phone = null;
    const refused = await transport.client.request("GET", TEAM_API_ROUTES.agents.all, agentsOf).then(
      () => false,
      () => true,
    );
    assert.ok(refused, "The closed transport still sent a request.");
    await until(() => counts.sessionEnds > sessionEndsBefore);
    await until(() => links.size === 0);
    assert.equal(counts.hostDisconnects, counts.hostPeers);
    assert.equal(counts.phoneCloses, counts.phonePeers);
    assert.equal(counts.duplicateCandidates, 0);
    return { openHostLinks: links.size, sessionEndsOnClose: counts.sessionEnds - sessionEndsBefore };
  });

  report.passed = report.steps.every((entry) => entry.passed);
} catch (error) {
  if (!report.steps.some((entry) => !entry.passed))
    report.steps.push({ name: "setup", passed: false, error: error instanceof Error ? error.message : String(error) });
} finally {
  report.counts = {
    ...counts,
    connectionUpdates: phoneLog.updates.map((update) => update.state),
    diagnostics: phoneLog.diagnostics.slice(-24),
    phone: phoneConnection?.connectionState,
    phoneIce: phoneConnection?.iceConnectionState,
    hosts: [...links.values()].map((link) => ({
      state: link.connection.connectionState,
      ice: link.connection.iceConnectionState,
      sentCandidates: link.sentCandidates,
      acceptedCandidates: link.acceptedCandidates,
      ready: link.ready,
    })),
  };
  opened.phone?.close();
  for (const link of [...links.values()]) link.close();
  if (server) await Effect.runPromise(server.stop()).catch(() => undefined);
  signal.stop(true);
  await rm(root, { recursive: true, force: true }).catch(() => undefined);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}\n`);
  process.exit(report.passed ? 0 : 1);
}
