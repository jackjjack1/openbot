import { generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { EventEmitter } from "node:events";
import type { AgentEvent, TeamRealtimeEvent } from "@openbot/contracts/ipc";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import { SIGNAL_GO_AWAY_WITHIN_MS_LIMIT } from "@openbot/contracts/signal-protocol/messages";
import { addAttachmentDimensions } from "@openbot/contracts/team-protocol/attachment-dimensions-v1";
import {
  CAPABILITY_SESSION_CAPABILITY,
  isCapabilityListRefusalCode,
  teamCapabilityListKey,
} from "@openbot/contracts/team-protocol/capability-session-v1";
import {
  decodeTeamProtocolSupportExpanded,
  teamCapabilitiesForProtocol,
  teamCapabilityLists,
} from "@openbot/contracts/team-protocol/current";
import { FRAME_DEFLATE_CAPABILITY } from "@openbot/contracts/team-protocol/frame-deflate-v1";
import { readInlineFileBody } from "@openbot/contracts/team-protocol/inline-file-bodies-v1";
import { optionalTeamEvent, optionalTeamEventToCurrent } from "@openbot/contracts/team-protocol/optional-events";
import { addPromptCloseReasons } from "@openbot/contracts/team-protocol/prompt-close-reason-v1";
import { addPromptQuestionDetails } from "@openbot/contracts/team-protocol/prompt-detail-v1";
import { supportsQueueWelcome, withQueueEventWelcome } from "@openbot/contracts/team-protocol/queue-welcome-v1";
import { addReplySteps } from "@openbot/contracts/team-protocol/reply-steps-v1";
import { teamSideRouteCodec } from "@openbot/contracts/team-protocol/side-routes";
import { addSkillSuggestionNames } from "@openbot/contracts/team-protocol/skill-learning-v1";
import {
  decodeSyncServerMessage,
  type SyncClientMessage,
  type SyncServerMessage,
} from "@openbot/contracts/team-protocol/sync-v1";
import { addUiBlockAdminActions } from "@openbot/contracts/team-protocol/ui-block-admin-actions-v1";
import {
  type TeamProtocolV1CurrentEventControl,
  toWireTeamProtocolV1ClientEvent,
} from "@openbot/contracts/team-protocol/v1-adapter";
import {
  decodeTeamProtocolV2AuthFrame,
  decodeTeamProtocolV2EventFrame,
  decodeTeamProtocolV2RpcFrame,
  encodeTeamProtocolV2Frame,
  type TeamProtocolV2AuthFrame,
  type TeamProtocolV2Json,
  type TeamProtocolV2RpcFrame,
  teamProtocolV2AuthenticationTranscript,
} from "@openbot/contracts/team-protocol/v2";
import { decodeTeamProtocolV8CurrentEvent } from "@openbot/contracts/team-protocol/v8-webrtc-adapter";
import { TEAM_PROTOCOL_V9 } from "@openbot/contracts/team-protocol/v9";
import { hasTeamProtocolV10Lists, TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import {
  decodeTeamProtocolV10WebRtcHttpResponse,
  encodeTeamProtocolV10WebRtcHttpRequest,
} from "@openbot/contracts/team-protocol/v10-webrtc-adapter";
import { addVoiceRecordings } from "@openbot/contracts/team-protocol/voice-message-audio-v1";
import {
  FILE_REQUEST_ID_CAPABILITY,
  TEAM_PROTOCOL_V2_INITIAL_SYNC_LIMIT,
} from "@openbot/contracts/team-protocol/webrtc-framing";
import { WORKFLOW_SPOT_CONTROL, type WorkflowSpotControl } from "@openbot/contracts/team-protocol/workflow-presence-v1";
import { sourceText } from "@openbot/i18n/source";
import {
  type ConditionalReadCache,
  conditionalReadCacheFor,
  conditionalWire,
  startConditionalRead,
} from "@openbot/team-client/conditional-read";
import { remoteWorkspaceReadTimeout, startRemoteRequestDeadline } from "@openbot/team-client/remote-recovery";
import { type RemoteRequestProfile, startRemoteRequest } from "@openbot/team-client/sync-profile";
import { Context, Deferred, Effect, Exit, Fiber, Layer, Result, Schema } from "effect";
import type { CentralAuthOperationError } from "./central-auth-effects";
import type { RemoteConnectionBootstrap } from "./central-auth-manager";
import type {
  RemoteHostSummary,
  RemoteInvitePreview,
  RemoteInviteRecord,
  RemoteMemberRecord,
} from "./central-auth-records";
import type { TransportConnectTrace } from "./remote-connect-trace";
import { LOCAL_TEAM_PROTOCOL, transportFailure } from "./remote-server-connection-status";
import {
  type RemoteFileProgress,
  RemoteWorkflowError,
  remoteDecode,
  toRemoteWorkflowError,
} from "./remote-service-effects";
import type { CachedRemoteSession, RemoteSessionCache } from "./remote-session-cache";
import type { TeamWebRtcBridge } from "./team-webrtc-bridge";
import { TeamWebRtcFileTransfer } from "./team-webrtc-file-transfer";

export const TEAM_WEBRTC_REMOTE_REQUEST_TIMEOUT_MILLISECONDS = 10 * 60_000 + 30_000;

const MAXIMUM_TIMER_DELAY_MILLISECONDS = 2_147_483_647;

const CONNECT_RETRY_START_MILLISECONDS = 500;
const CONNECT_RETRY_LIMIT_MILLISECONDS = 30_000;

function connectRetryDelayMs(failures: number): number {
  const base = Math.min(
    CONNECT_RETRY_LIMIT_MILLISECONDS,
    CONNECT_RETRY_START_MILLISECONDS * 2 ** Math.max(0, failures - 1),
  );
  return Math.round(base * (0.5 + Math.random() * 0.5));
}

const CONNECT_LIMIT_MILLISECONDS = 30_000;
const SESSION_RENEWAL_MILLISECONDS = 30_000;
const SESSION_CLOSE_MARGIN_MILLISECONDS = 2_000;
const HOST_WAIT_LIMIT_MILLISECONDS = 60_000;
const HOST_WAIT_TICKET_MILLISECONDS = 60 * 60_000;
const HOST_WAIT_TICKET_SPREAD = 0.3;
const HOST_WAIT_RETRY_CHECK_MILLISECONDS = 30_000;
const HOST_ARRIVAL_TICKET_MARGIN_MILLISECONDS = 60_000;
const TYPING_REFRESH_MILLISECONDS = 2_000;
const SIGNAL_HOLD_LIMIT_MILLISECONDS = 70_000;
const EARLY_EVENT_FRAME_LIMIT = 1_024;
const EARLY_EVENT_CHARACTER_LIMIT = 8 * 1024 * 1024;

interface TeamWebRtcClientTransportEvents {
  connected: [hostId: string, initialSyncAccepted?: boolean];
  disconnected: [hostId: string];
  event: [hostId: string, event: AgentEvent | TeamRealtimeEvent];
  sync: [hostId: string, message: SyncServerMessage];
  eventReset: [hostId: string];
  path: [hostId: string, path: "p2p" | "relay"];
  error: [hostId: string, code: string, message: string];
  connectFailed: [hostId: string, failure: unknown];
  hostWaiting: [hostId: string];
  hostWaitFailed: [hostId: string];
  hostKeyRejected: [hostId: string];
  desktopData: [hostId: string, data: string | ArrayBuffer];
}

interface TeamWebRtcClientTransportOptions {
  bridge: TeamWebRtcBridge;
  listHosts: () => Effect.Effect<RemoteHostSummary[], CentralAuthOperationError>;
  startSession: (
    hostId: string,
    clientPublicKey: string,
  ) => Effect.Effect<
    { sessionId: string; hostId: string; expiresAt: number; ticket?: RemoteConnectionBootstrap | null },
    CentralAuthOperationError
  >;
  issueTicket: (
    sessionId: string,
    clientPublicKey: string,
  ) => Effect.Effect<RemoteConnectionBootstrap, CentralAuthOperationError>;
  endSession: (sessionId: string) => Effect.Effect<void, CentralAuthOperationError>;
  createInvite: (
    hostId: string,
    input: { role: "admin" | "member"; email?: string; permanent?: boolean },
  ) => Effect.Effect<
    { inviteId: string; token: string; expiresAt: number; permanent: boolean; useCount: number },
    CentralAuthOperationError
  >;
  listInvites: (hostId: string) => Effect.Effect<RemoteInviteRecord[], CentralAuthOperationError>;
  previewInvite: (token: string) => Effect.Effect<RemoteInvitePreview, CentralAuthOperationError>;
  acceptInvite: (
    token: string,
  ) => Effect.Effect<{ hostId: string; membershipId: string; role: "admin" | "member" }, CentralAuthOperationError>;
  revokeInvite: (inviteId: string) => Effect.Effect<void, CentralAuthOperationError>;
  listMembers: (hostId: string) => Effect.Effect<RemoteMemberRecord[], CentralAuthOperationError>;
  updateMember: (
    hostId: string,
    membershipId: string,
    role: "admin" | "member",
    reactivate?: boolean,
  ) => Effect.Effect<void, CentralAuthOperationError>;
  removeMember: (hostId: string, membershipId: string) => Effect.Effect<void, CentralAuthOperationError>;
  removeOwnedHost: (hostId: string) => Effect.Effect<void, CentralAuthOperationError>;
  setHostHidden: (hostId: string, hidden: boolean) => Effect.Effect<void, CentralAuthOperationError>;
  getPrincipalId: () => string;
  controlPlaneUrl: string;
  downloadHostLogo: (
    hostId: string,
    version: string,
  ) => Effect.Effect<{ bytes: Uint8Array; mimeType: string }, CentralAuthOperationError>;
  transferDirectory: string;
  finishRequestsBeforeExpiry?: boolean;
  connectTrace?: TransportConnectTrace;
  sessionCache?: Pick<RemoteSessionCache, "load" | "canPersist" | "get" | "set" | "delete" | "clear" | "signalUrl">;
  developmentRoundTripMs?: number;
  developmentDownlinkKbps?: number;
}

type DataListener = (
  hostId: string,
  channel: "rpc" | "events" | "files" | "desktop",
  data: string | ArrayBuffer,
) => void;

function developmentLink(listener: DataListener, halfRoundTripMs: number, downlinkKbps: number): DataListener {
  if (halfRoundTripMs <= 0 && downlinkKbps <= 0) return listener;
  let linkFreeAt = 0;
  const queue: { dueAt: number; deliver: () => void }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drain = () => {
    timer = undefined;
    const now = performance.now();
    try {
      while (queue[0] && queue[0].dueAt <= now) queue.shift()?.deliver();
    } finally {
      if (queue[0]) timer = setTimeout(drain, Math.max(0, queue[0].dueAt - now));
    }
  };
  return (hostId, channel, data) => {
    const now = performance.now();
    const bytes = typeof data === "string" ? Buffer.byteLength(data) : data.byteLength;
    linkFreeAt = Math.max(now, linkFreeAt) + (downlinkKbps > 0 ? (bytes * 8) / downlinkKbps : 0);
    queue.push({ dueAt: linkFreeAt + halfRoundTripMs, deliver: () => listener(hostId, channel, data) });
    if (!timer) timer = setTimeout(drain, linkFreeAt + halfRoundTripMs - now);
  };
}

interface ActiveHost {
  sessionId: string;
  expiresAt: number;
  principalId: string;
  connected: boolean;
  connecting: Deferred.Deferred<void, RemoteWorkflowError> | null;
  cancelled: boolean;
  onClose: "keep" | "end";
  cancelConnectionWait: ((cause?: Error) => void) | null;
  expirationTimer: ReturnType<typeof setTimeout> | null;
  retiring: Deferred.Deferred<void> | null;
  protocolProbe: Deferred.Deferred<void> | null;
  capabilityListAcknowledged: string | null;
  hostWait: HostWait | null;
  ticketRefresh: Deferred.Deferred<void> | null;
  authentication: {
    ticket: string;
    ticketExpiresAt: number;
    clientPublicKey: string;
    clientPrivateKey: string;
    clientNonce: string;
    hostPublicKey: string;
    binding: { localFingerprint: string; remoteFingerprint: string } | null;
    started: boolean;
    completed: boolean;
    hostNonce: string | null;
    inline: boolean;
    earlyEvents: string[];
    earlyEventCharacters: number;
  } | null;
}

interface HostWait {
  hostPresent: boolean;
  signalUrl: string;
  following: boolean;
  retryCheckedAt: number;
  ticketTimer: ReturnType<typeof setTimeout> | null;
  goAwayTimer: ReturnType<typeof setTimeout> | null;
}

interface TeamWebRtcRequestInit {
  readonly method?: string | undefined;
  readonly body?: unknown;
  readonly contentType?: string | undefined;
  readonly preserveSemanticTags?: boolean | undefined;
  readonly agentCreateModel?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fileProgress?: RemoteFileProgress | undefined;
  readonly uploadProgress?: ((sent: number, total: number) => void) | undefined;
  readonly uploadIdleMs?: number | undefined;
  readonly joinExpiringSession?: boolean | undefined;
}

interface TeamWebRtcResponse {
  readonly status: number;
  readonly body: TeamProtocolV2Json;
  readonly file?: { bytes: Uint8Array; name: string; mimeType: string };
}

interface RetainedSession extends CachedRemoteSession {
  principalId: string;
  connected: false;
  connecting: null;
}

class TeamClientBridge extends Context.Service<
  TeamClientBridge,
  Pick<TeamWebRtcBridge, "start" | "prepareSignal"> & {
    send(...args: Parameters<TeamWebRtcBridge["send"]>): Effect.Effect<void, RemoteWorkflowError>;
    connect(...args: Parameters<TeamWebRtcBridge["connect"]>): Effect.Effect<void, RemoteWorkflowError>;
    moveSignal(...args: Parameters<TeamWebRtcBridge["moveSignal"]>): Effect.Effect<void, RemoteWorkflowError>;
    disconnect(hostId: string): Effect.Effect<void, RemoteWorkflowError>;
  }
>()("openbot/main/TeamClientBridge") {}

export class TeamWebRtcClientTransport extends EventEmitter<TeamWebRtcClientTransportEvents> {
  readonly #options: TeamWebRtcClientTransportOptions;
  readonly #platform: Layer.Layer<TeamClientBridge>;
  #stopped = false;
  readonly #operations = new Set<Deferred.Deferred<void>>();
  #stopping: Deferred.Deferred<void, RemoteWorkflowError> | null = null;
  readonly #hostSupport = new Map<
    string,
    { protocol: number; queueWelcome?: boolean; sessionCapabilities?: boolean; deflate?: boolean }
  >();
  readonly #knownHostProtocol = new Map<string, number>();
  readonly #conditionalReads = new Map<string, ConditionalReadCache>();
  readonly #inlineCompatibility = new Map<string, TeamProtocolV2Json>();
  #initialSync: ((hostId: string) => SyncClientMessage[]) | null = null;
  readonly #active = new Map<string, ActiveHost>();
  readonly #retainedSessions = new Map<string, RetainedSession>();
  readonly #connectRetries = new Map<string, { failure: RemoteWorkflowError; failures: number; retryAt: number }>();
  readonly #sessionsDroppedForRefusedTicket = new Set<string>();
  readonly #closes = new Map<string, number>();
  readonly #files: TeamWebRtcFileTransfer;
  readonly #pending = new Map<
    string,
    {
      hostId: string;
      result: Deferred.Deferred<TeamProtocolV2Json, RemoteWorkflowError>;
      resolve: (value: TeamProtocolV2Json) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      profile: RemoteRequestProfile | null;
    }
  >();
  readonly #lastAnswerAt = new Map<string, number>();
  readonly #lastProgressAt = new Map<string, number>();
  readonly #lastEventSequence = new Map<string, number>();
  readonly #eventAckTimers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #lastTyping = new Map<string, { agentId: string | null; typing: boolean; sentAt: number }>();
  readonly #typingInFlight = new Map<string, { agentId: string | null; typing: boolean }>();
  readonly #keys = new Map<string, string>();
  #keyRefresh: Deferred.Deferred<void> | undefined;
  #previousSignal: string | undefined;
  readonly #waitForHost = new Set<string>();

  constructor(options: TeamWebRtcClientTransportOptions) {
    super();
    const roundTrip = options.developmentRoundTripMs ?? 0;
    const half = roundTrip / 2;
    this.#options =
      roundTrip > 0
        ? {
            ...options,
            listHosts: () => Effect.delay(options.listHosts(), roundTrip),
            startSession: (hostId, key) => Effect.delay(options.startSession(hostId, key), roundTrip),
            issueTicket: (sessionId, key) => Effect.delay(options.issueTicket(sessionId, key), roundTrip),
          }
        : options;
    this.#platform = Layer.succeed(
      TeamClientBridge,
      TeamClientBridge.of({
        start: options.bridge.start.bind(options.bridge),
        prepareSignal: options.bridge.prepareSignal.bind(options.bridge),
        send: (...args) => (half > 0 ? Effect.delay(options.bridge.send(...args), half) : options.bridge.send(...args)),
        connect: (...args) => options.bridge.connect(...args),
        moveSignal: (...args) => options.bridge.moveSignal(...args),
        disconnect: (hostId) => options.bridge.disconnect(hostId),
      }),
    );
    this.#files = new TeamWebRtcFileTransfer(
      options.bridge,
      options.transferDirectory,
      undefined,
      (peerId) => this.#active.get(peerId)?.connected === true,
    );
    options.bridge.on("connected", this.#onConnected);
    options.bridge.on("disconnected", this.#onDisconnected);
    options.bridge.on("data", developmentLink(this.#onData, half, options.developmentDownlinkKbps ?? 0));
    options.bridge.on("progress", this.#onProgress);
    options.bridge.on("path", this.#onPath);
    options.bridge.on("error", this.#onError);
    for (const [event, listener] of this.#signalMilestones) options.bridge.on(event, listener);
    options.bridge.on("signalGoAway", this.#onSignalGoAway);
  }

  readonly listHosts = Effect.fn("TeamWebRtcClient.listHosts")(function* (
    this: TeamWebRtcClientTransport,
  ): Effect.fn.Return<RemoteHostSummary[], RemoteWorkflowError> {
    return yield* this.#owned(this.#options.listHosts().pipe(toRemoteWorkflowError));
  }).bind(this);

  setWaitForHost(hostId: string, wait: boolean): void {
    if (wait) this.#waitForHost.add(hostId);
    else this.#waitForHost.delete(hostId);
  }

  pinHostKey(hostId: string, publicKey: string): void {
    this.#keys.set(hostId, publicKey);
  }

  warmBridge(): Effect.Effect<void> {
    return this.#options.bridge.start().pipe(Effect.ignore);
  }

  beginHostKeySync(): void {
    if (!this.#keyRefresh) this.#keyRefresh = Deferred.makeUnsafe<void>();
  }

  endHostKeySync(): void {
    if (!this.#keyRefresh) return;
    const waiters = this.#keyRefresh;
    this.#keyRefresh = undefined;
    Deferred.doneUnsafe(waiters, Effect.void);
  }

  readonly #pinnedKey = Effect.fn("TeamWebRtcClient.pinnedKey")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    active: ActiveHost,
  ) {
    const known = this.#keys.get(hostId);
    if (known) return known;
    if (this.#keyRefresh) {
      yield* Deferred.await(this.#keyRefresh);
      if (this.#active.get(hostId) !== active || active.cancelled)
        return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.connectionCancelled")) });
      const updated = this.#keys.get(hostId);
      if (updated) return updated;
    }
    const cause = new TeamWebRtcConnectError("host_key_missing", sourceText("error.remote.hostKeyMissing"));
    return yield* new RemoteWorkflowError({ cause });
  });

  get controlPlaneUrl(): string {
    return this.#options.controlPlaneUrl;
  }

  downloadHostLogo(hostId: string, version: string) {
    return this.#owned(this.#options.downloadHostLogo(hostId, version).pipe(toRemoteWorkflowError));
  }

  createInvite(hostId: string, input: { role: "admin" | "member"; email?: string }) {
    return this.#owned(this.#options.createInvite(hostId, input).pipe(toRemoteWorkflowError));
  }

  listInvites(hostId: string) {
    return this.#owned(this.#options.listInvites(hostId).pipe(toRemoteWorkflowError));
  }

  previewInvite(token: string) {
    return this.#owned(this.#options.previewInvite(token).pipe(toRemoteWorkflowError));
  }

  acceptInvite(token: string) {
    return this.#owned(this.#options.acceptInvite(token).pipe(toRemoteWorkflowError));
  }

  revokeInvite(inviteId: string) {
    return this.#owned(this.#options.revokeInvite(inviteId).pipe(toRemoteWorkflowError));
  }

  listMembers(hostId: string) {
    return this.#owned(this.#options.listMembers(hostId).pipe(toRemoteWorkflowError));
  }

  updateMember(hostId: string, membershipId: string, role: "admin" | "member", reactivate = false) {
    return this.#owned(this.#options.updateMember(hostId, membershipId, role, reactivate).pipe(toRemoteWorkflowError));
  }

  removeMember(hostId: string, membershipId: string) {
    return this.#owned(this.#options.removeMember(hostId, membershipId).pipe(toRemoteWorkflowError));
  }

  readonly leaveHost = Effect.fn("TeamWebRtcClient.leaveHost")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(
      Effect.gen({ self: this }, function* () {
        const host = (yield* this.#options.listHosts().pipe(toRemoteWorkflowError)).find(
          (candidate) => candidate.hostId === hostId,
        );
        if (!host) return;
        if (host.role === "owner")
          return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.ownerCannotLeave")) });
        yield* this.#options.removeMember(hostId, host.membershipId).pipe(toRemoteWorkflowError);
      }),
    );
  }).bind(this);

  readonly removeOwnedHost = Effect.fn("TeamWebRtcClient.removeOwnedHost")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(
      Effect.gen({ self: this }, function* () {
        const host = (yield* this.#options.listHosts().pipe(toRemoteWorkflowError)).find(
          (candidate) => candidate.hostId === hostId,
        );
        if (!host) return;
        if (host.role !== "owner")
          return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.ownerOnlyRemove")) });
        yield* this.#options.removeOwnedHost(hostId).pipe(toRemoteWorkflowError);
      }),
    );
  }).bind(this);

  readonly setHostHidden = Effect.fn("TeamWebRtcClient.setHostHidden")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    hidden: boolean,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(this.#options.setHostHidden(hostId, hidden).pipe(toRemoteWorkflowError));
  }).bind(this);

  readonly sendDesktop = Effect.fn("TeamWebRtcClient.sendDesktop")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    data: string | ArrayBuffer,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(
      Effect.gen({ self: this }, function* () {
        yield* this.#ensureConnected(hostId);
        yield* TeamClientBridge.use((bridge) => bridge.send(hostId, "desktop", data));
      }),
    );
  }).bind(this);

  readonly requestRuntimeSnapshot = Effect.fn("TeamWebRtcClient.requestRuntimeSnapshot")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(this.#sendEventControlEffect(hostId, { type: "runtime-snapshot-request" }));
  }).bind(this);

  readonly sendSync = Effect.fn("TeamWebRtcClient.sendSync")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    message: SyncClientMessage,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    if (!this.isConnected(hostId))
      return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.hostConnectionOffline")) });
    const frame = yield* remoteDecode(() =>
      encodeTeamProtocolV2Frame({ version: 2, type: "event-control", control: message }),
    );
    return yield* this.#owned(TeamClientBridge.use((bridge) => bridge.send(hostId, "events", frame)));
  }).bind(this);

  readonly setTyping = Effect.fn("TeamWebRtcClient.setTyping")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    agentId: string | null,
    typing: boolean,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    const pending = this.#typingInFlight.get(hostId);
    const previous = this.#lastTyping.get(hostId);
    const duplicate = pending
      ? pending.agentId === agentId && pending.typing === typing
      : previous?.agentId === agentId &&
        previous.typing === typing &&
        (!typing || Date.now() - previous.sentAt < TYPING_REFRESH_MILLISECONDS);
    if (duplicate) return;
    const inFlight = { agentId, typing };
    this.#typingInFlight.set(hostId, inFlight);
    yield* this.#owned(this.#sendEventControlEffect(hostId, { type: "team-typing", agentId, typing })).pipe(
      Effect.onExit((exit) =>
        Effect.sync(() => {
          if (this.#typingInFlight.get(hostId) !== inFlight) return;
          this.#typingInFlight.delete(hostId);
          if (Exit.isSuccess(exit)) this.#lastTyping.set(hostId, { agentId, typing, sentAt: Date.now() });
          else this.#lastTyping.delete(hostId);
        }),
      ),
    );
  }).bind(this);

  readonly setDirectTyping = Effect.fn("TeamWebRtcClient.setDirectTyping")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    recipientMemberId: string,
    typing: boolean,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(
      this.#sendEventControlEffect(hostId, { type: "team-direct-typing", recipientMemberId, typing }),
    );
  }).bind(this);

  readonly setWorkflowSpot = Effect.fn("TeamWebRtcClient.setWorkflowSpot")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    control: WorkflowSpotControl,
  ): Effect.fn.Return<void, RemoteWorkflowError> {
    return yield* this.#owned(this.#sendEventControlEffect(hostId, control));
  }).bind(this);

  connect(hostId: string, retryNow = true, joinExpiringSession = false): Effect.Effect<void, RemoteWorkflowError> {
    return this.#owned(this.#ensureConnected(hostId, retryNow, joinExpiringSession));
  }

  provideInitialSync(provider: (hostId: string) => SyncClientMessage[]): void {
    this.#initialSync = provider;
  }

  retry(hostId: string, probeTimeoutMs?: number): Effect.Effect<void, RemoteWorkflowError> {
    return this.#owned(
      Effect.gen({ self: this }, function* () {
        const checked = this.#active.get(hostId);
        if (checked) this.#checkHostHomeOnRetry(hostId, checked);
        this.#inlineCompatibility.delete(hostId);
        if (checked?.connected && (yield* this.#probeLink(hostId, checked, probeTimeoutMs))) return;
        yield* this.#ensureConnected(hostId, true);
      }),
    );
  }

  checkLink(hostId: string): Effect.Effect<boolean, RemoteWorkflowError> {
    return this.#owned(
      Effect.gen({ self: this }, function* () {
        const checked = this.#active.get(hostId);
        if (!checked?.connected) return false;
        this.#inlineCompatibility.delete(hostId);
        const answered = yield* this.#probeLink(hostId, checked);
        return answered && checked.connected && this.#active.get(hostId) === checked;
      }),
    );
  }

  readonly #probeLink = Effect.fn("TeamWebRtcClient.probeLink")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    checked: ActiveHost,
    timeoutMs?: number,
  ) {
    const answer = yield* this.requestResponse(
      hostId,
      "/v1/compatibility",
      timeoutMs === undefined ? {} : { timeoutMs },
    ).pipe(Effect.result);
    if (Result.isSuccess(answer)) return true;
    const timedOut =
      answer.failure.cause instanceof TeamWebRtcRequestError && answer.failure.cause.code === "remote_timeout";
    if (timedOut && checked.connected && this.#active.get(hostId) === checked) {
      this.#onDisconnected(hostId);
      yield* TeamClientBridge.use((bridge) => bridge.disconnect(hostId)).pipe(Effect.ignore);
    }
    return false;
  });

  isConnected(hostId: string): boolean {
    return this.#active.get(hostId)?.connected === true;
  }

  isWaitingForHost(hostId: string): boolean {
    const active = this.#active.get(hostId);
    return active !== undefined && this.#watchingHost(hostId, active);
  }

  readonly request = Effect.fn("TeamWebRtcClient.request")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    path: string,
    init: {
      method?: string | undefined;
      body?: unknown;
      preserveSemanticTags?: boolean | undefined;
      agentCreateModel?: boolean | undefined;
      timeoutMs?: number | undefined;
      joinExpiringSession?: boolean | undefined;
    } = {},
  ): Effect.fn.Return<TeamProtocolV2Json | undefined, RemoteWorkflowError> {
    return yield* this.#owned(
      this.requestResponse(hostId, path, init).pipe(
        Effect.map((response) => (response.status === 204 ? undefined : response.body)),
      ),
    );
  }).bind(this);

  requestResponse(
    hostId: string,
    path: string,
    init: TeamWebRtcRequestInit = {},
  ): Effect.Effect<TeamWebRtcResponse, RemoteWorkflowError> {
    return Effect.suspend(() => {
      const read = this.#requestResponse(hostId, path, init);
      if (path !== "/v1/compatibility" || this.#hostSupport.has(hostId) || !this.#knownHostProtocol.has(hostId))
        return read;
      return read.pipe(
        Effect.catchIf(
          (error) =>
            error.cause instanceof TeamWebRtcRequestError && (error.cause.status === 400 || error.cause.status === 426),
          () =>
            Effect.suspend(() => {
              this.#knownHostProtocol.delete(hostId);
              return this.#requestResponse(hostId, path, init);
            }),
        ),
      );
    });
  }

  readonly #requestResponse = Effect.fn("TeamWebRtcClient.requestResponse")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    path: string,
    init: TeamWebRtcRequestInit,
  ): Effect.fn.Return<TeamWebRtcResponse, RemoteWorkflowError> {
    let profile: RemoteRequestProfile | null = null;
    return yield* this.#owned(
      Effect.gen({ self: this }, function* () {
        yield* this.#ensureConnected(hostId, false, init.joinExpiringSession);
        const method = (init.method ?? "GET").toUpperCase();
        const timeoutMs = init.timeoutMs ?? remoteWorkspaceReadTimeout(method, path);
        const startedAt = Date.now();
        if (path !== "/v1/compatibility") yield* this.#learnHostProtocol(hostId, timeoutMs);
        const remainingMs = timeoutMs === undefined ? undefined : timeoutMs - (Date.now() - startedAt);
        if (remainingMs !== undefined && remainingMs <= 0) {
          return yield* new RemoteWorkflowError({
            cause: new TeamWebRtcRequestError(504, "remote_timeout", sourceText("error.remote.requestTimeout")),
          });
        }
        const binary = binaryBody(init.body);
        const sideRoute = teamSideRouteCodec(path);
        const capabilityProtocol =
          path === "/v1/compatibility"
            ? this.#compatibilityListProtocol(hostId)
            : this.#hostSupport.get(hostId)?.protocol;
        const bodyTransferId = binary
          ? yield* this.#files.send(hostId, {
              name: "upload",
              mimeType: init.contentType ?? "application/octet-stream",
              bytes: binary,
              onProgress: init.uploadProgress,
              idleMilliseconds: init.uploadIdleMs,
            })
          : null;
        const capabilityLists = teamCapabilityLists(
          capabilityProtocol,
          teamCapabilitiesForProtocol(capabilityProtocol).filter(
            (capability) => capability !== FILE_REQUEST_ID_CAPABILITY,
          ),
        );
        const capabilityListKey = teamCapabilityListKey(capabilityLists.capabilities, capabilityLists.absent);
        const omitCapabilities =
          !bodyTransferId &&
          path !== "/v1/compatibility" &&
          this.#sendsSessionCapabilities(hostId) &&
          this.#active.get(hostId)?.capabilityListAcknowledged === capabilityListKey;
        const requestId = crypto.randomUUID();
        const payloadBody = binary
          ? null
          : yield* remoteDecode(() =>
              sideRoute
                ? sideRoute.request(path, init.body, {
                    channelIsolation: true,
                    channelPicture: true,
                    channelBrowser: true,
                    channelTaskRetry: true,
                    channelParallelLimit: true,
                    providerManyAccounts: true,
                    providerManyAccountsV2: true,
                  })
                : encodeTeamProtocolV10WebRtcHttpRequest(method, path, init.body, {
                    ...(init.preserveSemanticTags === undefined
                      ? {}
                      : { preserveSemanticTags: init.preserveSemanticTags }),
                    ...(init.agentCreateModel === undefined ? {} : { agentCreateModel: init.agentCreateModel }),
                  }),
            );
        const conditional = startConditionalRead(
          conditionalReadCacheFor(this.#conditionalReads, hostId),
          method,
          path,
          JSON.stringify(payloadBody),
        );
        const encodeRequest = (requestId: string, includeCapabilities: boolean) =>
          encodeTeamProtocolV2Frame({
            version: 2,
            type: "request",
            requestId,
            operation: "http.request",
            payload: {
              method,
              path,
              body: payloadBody,
              ...(conditional?.held === undefined ? {} : { ifRevision: conditional.held.revision }),
              ...(includeCapabilities ? capabilityLists : {}),
              ...(bodyTransferId ? { bodyTransferId } : {}),
              ...(init.contentType ? { contentType: init.contentType } : {}),
              client: "desktop",
            },
          });
        const frame = yield* remoteDecode(() => encodeRequest(requestId, !omitCapabilities));
        profile = startRemoteRequest(method, path, frame);
        const refusedBy = this.#active.get(hostId);
        const progress = init.fileProgress;
        const watch = progress ? this.#files.watchIncoming(hostId, progress.size, progress.onProgress) : null;
        const responseMs =
          bodyTransferId && init.uploadIdleMs !== undefined
            ? Math.min(remainingMs ?? init.uploadIdleMs, init.uploadIdleMs)
            : remainingMs;
        const inlineEnvelope =
          method === "GET" && path === "/v1/compatibility" ? this.#takeInlineCompatibility(hostId) : undefined;
        const envelope =
          inlineEnvelope ??
          (yield* this.#exchange(hostId, requestId, frame, profile, responseMs).pipe(
            Effect.catchIf(
              (error) => !bodyTransferId && isClosedChannelError(error.cause),
              () =>
                Effect.gen({ self: this }, function* () {
                  if (refusedBy?.connected && this.#active.get(hostId) === refusedBy) this.#onDisconnected(hostId);
                  yield* this.#ensureConnected(hostId);
                  return yield* this.#exchange(hostId, requestId, frame, profile, timeoutMs);
                }),
            ),
            Effect.catchIf(
              (error) => omitCapabilities && isCapabilitiesRequiredError(error.cause),
              () =>
                Effect.gen({ self: this }, function* () {
                  const active = this.#active.get(hostId);
                  if (active) active.capabilityListAcknowledged = null;
                  const retryId = crypto.randomUUID();
                  const retry = yield* remoteDecode(() => encodeRequest(retryId, true));
                  return yield* this.#exchange(hostId, retryId, retry, profile, timeoutMs);
                }),
            ),
            Effect.tap(() =>
              Effect.sync(() => {
                const active = this.#active.get(hostId);
                if (active?.connected && this.#sendsSessionCapabilities(hostId))
                  active.capabilityListAcknowledged = capabilityListKey;
              }),
            ),
            Effect.onInterrupt(() => watch?.stop ?? Effect.void),
            Effect.onError(() => Effect.sync(() => watch?.end(null))),
          ));
        watch?.end(
          isDynamicRecord(envelope) && isDynamicRecord(envelope.file) && isString(envelope.file.transferId)
            ? envelope.file.transferId
            : null,
        );
        if (!isDynamicRecord(envelope) || !isNumber(envelope.status) || !Object.hasOwn(envelope, "body")) {
          return yield* new RemoteWorkflowError({
            cause: new TeamWebRtcRequestError(502, "protocol_error", "The host returned an invalid response."),
          });
        }
        const wire = conditionalWire(conditional, envelope.status, envelope.body ?? null, envelope.revision);
        if (!wire) {
          return yield* new RemoteWorkflowError({
            cause: new TeamWebRtcRequestError(502, "protocol_error", "The host returned an invalid response."),
          });
        }
        const fileRecord = isDynamicRecord(envelope.file) ? envelope.file : null;
        const transferId = fileRecord && isString(fileRecord.transferId) ? fileRecord.transferId : null;
        const inline = yield* remoteDecode(() => readInlineFileBody(envelope.file)).pipe(
          Effect.mapError(
            () =>
              new RemoteWorkflowError({
                cause: new TeamWebRtcRequestError(502, "protocol_error", "The host returned an invalid file."),
              }),
          ),
        );
        const file = transferId
          ? yield* this.#files.consume(hostId, transferId)
          : inline
            ? {
                bytes: new Uint8Array(Buffer.from(inline.inline, "base64")),
                name: inline.name,
                mimeType: inline.mimeType,
              }
            : undefined;
        const status = wire.status;
        const body = file
          ? null
          : yield* remoteDecode(() =>
              sideRoute
                ? sideRoute.response(path, status, wire.body, {
                    historyExtent: true,
                    channelAttention: true,
                    routineCards: true,
                    agentTaskUiBlocks: true,
                    promptMultiSelect: true,
                    channelIsolation: true,
                    channelPicture: true,
                    channelBrowser: true,
                    channelTaskRetry: true,
                    channelParallelLimit: true,
                    channelSeenSubtasks: true,
                    channelTaskWaits: true,
                    channelTaskWaitsV2: true,
                    channelTaskWaitsV3: true,
                    channelTaskStarts: true,
                    mcpManyServers: true,
                    providerManyAccounts: true,
                    providerManyAccountsV2: true,
                    providerAccountUsage: "receive",
                    routineResultsWhatsApp: true,
                    storageWorkflowFiles: true,
                  })
                : decodeTeamProtocolV10WebRtcHttpResponse(
                    method,
                    path,
                    status,
                    wire.body,
                    this.#hostSupport.get(hostId)?.queueWelcome,
                  ),
            ).pipe(
              Effect.mapError(
                () =>
                  new RemoteWorkflowError({
                    cause: new TeamWebRtcRequestError(
                      502,
                      "protocol_error",
                      "The host returned an invalid response body.",
                    ),
                  }),
              ),
            );
        if (this.#sendsWireExtensions(hostId)) {
          addSkillSuggestionNames(body, wire.body);
          addPromptQuestionDetails(body, wire.body);
          addPromptCloseReasons(body, wire.body);
          addUiBlockAdminActions(body, wire.body);
          addReplySteps(body, wire.body);
        }
        addVoiceRecordings(body, wire.body);
        addAttachmentDimensions(body, wire.body);
        if (method === "GET" && path === "/v1/compatibility" && status === 200)
          yield* remoteDecode(() => this.#learnHostSupport(hostId, body));
        return { status: wire.status, body, ...(file ? { file } : {}) };
      }).pipe(Effect.onExit((exit) => Effect.sync(() => profile?.end(exit)))),
    );
  }).bind(this);

  #learnHostSupport(hostId: string, body: TeamProtocolV2Json): void {
    const support = decodeTeamProtocolSupportExpanded(body);
    const protocol = Math.min(support.protocol.maximum, LOCAL_TEAM_PROTOCOL.maximum);
    this.#knownHostProtocol.set(hostId, protocol);
    this.#hostSupport.set(hostId, {
      protocol,
      ...(protocol < TEAM_PROTOCOL_V10 || hasTeamProtocolV10Lists(body)
        ? { queueWelcome: supportsQueueWelcome(protocol, support.capabilities) }
        : {}),
      ...(protocol >= TEAM_PROTOCOL_V10
        ? {
            sessionCapabilities: support.capabilities.includes(CAPABILITY_SESSION_CAPABILITY),
            deflate: support.capabilities.includes(FRAME_DEFLATE_CAPABILITY),
          }
        : {}),
    });
  }

  #takeInlineCompatibility(hostId: string): TeamProtocolV2Json | undefined {
    const envelope = this.#inlineCompatibility.get(hostId);
    this.#inlineCompatibility.delete(hostId);
    return envelope;
  }

  #compatibilityListProtocol(hostId: string): number | undefined {
    const protocol = this.#hostSupport.get(hostId)?.protocol ?? this.#knownHostProtocol.get(hostId);
    return protocol !== undefined && protocol >= TEAM_PROTOCOL_V10 ? protocol : undefined;
  }

  readonly #learnHostProtocol = Effect.fn("TeamWebRtcClient.learnHostProtocol")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    requestTimeoutMs: number | undefined,
  ): Effect.fn.Return<void> {
    const active = this.#active.get(hostId);
    if (!active || active.retiring || this.#hostSupport.get(hostId)?.queueWelcome !== undefined) return;
    if (active.protocolProbe) return yield* Deferred.await(active.protocolProbe);
    const probe = Deferred.makeUnsafe<void>();
    active.protocolProbe = probe;
    const readTimeoutMs = remoteWorkspaceReadTimeout("GET", "/v1/compatibility");
    const timeoutMs =
      requestTimeoutMs === undefined || readTimeoutMs === undefined
        ? readTimeoutMs
        : Math.min(requestTimeoutMs, readTimeoutMs);
    const read = this.requestResponse(hostId, "/v1/compatibility", timeoutMs === undefined ? {} : { timeoutMs });
    const learn = Effect.gen({ self: this }, function* () {
      if (!this.#hostSupport.has(hostId)) yield* read;
      const support = this.#hostSupport.get(hostId);
      if (support && support.protocol >= TEAM_PROTOCOL_V10 && support.queueWelcome === undefined) yield* read;
    });
    yield* (timeoutMs === undefined ? learn : Effect.timeout(learn, timeoutMs)).pipe(
      Effect.ignore,
      Effect.ensuring(
        Effect.sync(() => {
          active.protocolProbe = null;
          Deferred.doneUnsafe(probe, Effect.void);
        }),
      ),
    );
  }).bind(this);

  readonly #exchange = Effect.fn("TeamWebRtcClient.exchange")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    requestId: string,
    frame: string,
    profile: RemoteRequestProfile | null,
    timeoutMs = TEAM_WEBRTC_REMOTE_REQUEST_TIMEOUT_MILLISECONDS,
  ): Effect.fn.Return<TeamProtocolV2Json, RemoteWorkflowError, TeamClientBridge> {
    const result = Deferred.makeUnsafe<TeamProtocolV2Json, RemoteWorkflowError>();
    {
      const resolve = (value: TeamProtocolV2Json) => {
        Deferred.doneUnsafe(result, Effect.succeed(value));
      };
      const reject = (cause: Error) => {
        Deferred.doneUnsafe(result, Effect.fail(new RemoteWorkflowError({ cause })));
      };
      const entry = {
        hostId,
        result,
        resolve,
        reject,
        profile,
        timer: startRemoteRequestDeadline(
          timeoutMs,
          () => this.#lastAnswerAt.get(hostId) ?? 0,
          () => this.#lastProgressAt.get(hostId) ?? 0,
          () => {
            this.#pending.delete(requestId);
            reject(new TeamWebRtcRequestError(504, "remote_timeout", sourceText("error.remote.requestTimeout")));
          },
          (timer) => {
            entry.timer = timer;
          },
        ),
      };
      this.#pending.set(requestId, entry);
    }
    return yield* Effect.gen({ self: this }, function* () {
      const sending = yield* Effect.forkChild(
        Effect.gen({ self: this }, function* () {
          const deflate = this.#hostSupport.get(hostId)?.deflate === true;
          const sent = yield* TeamClientBridge.use((bridge) => bridge.send(hostId, "rpc", frame, deflate)).pipe(
            Effect.result,
          );
          if (Result.isFailure(sent)) {
            const error = sent.failure.cause;
            const pending = this.#pending.get(requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#pending.delete(requestId);
              pending.reject(error instanceof Error ? error : new Error(sourceText("error.remote.requestFailed")));
            }
          }
        }),
        { startImmediately: true },
      );
      return yield* Deferred.await(result).pipe(Effect.ensuring(Fiber.interrupt(sending)));
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          const pending = this.#pending.get(requestId);
          if (pending) {
            clearTimeout(pending.timer);
            this.#pending.delete(requestId);
            Deferred.doneUnsafe(result, Effect.interrupt);
          }
        }),
      ),
    );
  });

  readonly disconnect = (hostId: string): Effect.Effect<void, RemoteWorkflowError> =>
    this.#owned(this.#close(hostId, "end")).pipe(Effect.withSpan("TeamWebRtcClient.disconnect"));

  forgetStoredSessions(): Effect.Effect<void> {
    const cache = this.#options.sessionCache;
    return cache ? cache.clear() : Effect.void;
  }

  #rejectDisconnected(hostId: string): void {
    for (const [id, request] of this.#pending) {
      if (hostId !== request.hostId) continue;
      this.#pending.delete(id);
      clearTimeout(request.timer);
      const message = sourceText("error.remote.hostDisconnected");
      request.reject(new TeamWebRtcRequestError(503, "remote_disconnected", message));
    }
  }

  #endSession(id: string): Effect.Effect<void> {
    return Effect.ignore(this.#options.endSession(id));
  }

  #detach(hostId: string, disposition: ActiveHost["onClose"]): string | undefined {
    const connection = this.#active.get(hostId);
    const id = connection?.sessionId || this.#retainedSessions.get(hostId)?.sessionId;
    if (connection) {
      connection.onClose = disposition;
      connection.cancelled = true;
      connection.cancelConnectionWait?.();
    }
    this.#rejectDisconnected(hostId);
    if (connection?.expirationTimer) clearTimeout(connection.expirationTimer);
    this.#active.delete(hostId);
    this.#retainedSessions.delete(hostId);
    return id;
  }

  readonly #close = Effect.fn("TeamWebRtcClient.close")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    session: ActiveHost["onClose"],
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    const sessionId = this.#detach(hostId, session);
    this.#connectRetries.delete(hostId);
    this.#sessionsDroppedForRefusedTicket.delete(hostId);
    this.#closes.set(hostId, (this.#closes.get(hostId) ?? 0) + 1);
    this.#hostSupport.delete(hostId);
    this.#inlineCompatibility.delete(hostId);
    if (session === "end") this.#knownHostProtocol.delete(hostId);
    this.#conditionalReads.delete(hostId);
    this.#lastAnswerAt.delete(hostId);
    this.#lastProgressAt.delete(hostId);
    this.#files.setPeerAuthenticated(hostId, false);
    const bridge = yield* TeamClientBridge;
    const result = yield* Effect.result(bridge.disconnect(hostId));
    if (session === "end") {
      const cache = this.#options.sessionCache;
      if (cache) yield* cache.delete(hostId);
      if (sessionId) yield* this.#endSession(sessionId);
    }
    if (Result.isFailure(result) && result.failure.cause) return yield* result.failure;
  });

  #owned<A>(operation: Effect.Effect<A, RemoteWorkflowError, TeamClientBridge>): Effect.Effect<A, RemoteWorkflowError> {
    return Effect.suspend(() => {
      if (this.#stopped)
        return Effect.fail(
          new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.connectionCancelled")) }),
        );
      const done = Deferred.makeUnsafe<void>();
      this.#operations.add(done);
      return operation.pipe(
        Effect.provide(this.#platform),
        Effect.ensuring(
          Effect.sync(() => this.#operations.delete(done)).pipe(Effect.andThen(Deferred.succeed(done, undefined))),
        ),
      );
    });
  }

  readonly stop = Effect.fn("TeamWebRtcClient.stop")(function* (this: TeamWebRtcClientTransport) {
    if (this.#stopping) return yield* Deferred.await(this.#stopping);
    const done = Deferred.makeUnsafe<void, RemoteWorkflowError>();
    this.#stopping = done;
    return yield* Effect.gen({ self: this }, function* () {
      const hostIds = new Set([...this.#active.keys(), ...this.#retainedSessions.keys()]);
      yield* Effect.forEach(
        hostIds,
        (id) => {
          const close = this.#close(id, this.#shutdownDisposition(id));
          return Effect.ignore(this.#owned(close));
        },
        { concurrency: "unbounded", discard: true },
      );
      this.#options.bridge.off("connected", this.#onConnected);
      this.#options.bridge.off("disconnected", this.#onDisconnected);
      this.#options.bridge.off("data", this.#onData);
      this.#options.bridge.off("progress", this.#onProgress);
      this.#options.bridge.off("path", this.#onPath);
      this.#options.bridge.off("error", this.#onError);
      for (const [event, listener] of this.#signalMilestones) this.#options.bridge.off(event, listener);
      this.#options.bridge.off("signalGoAway", this.#onSignalGoAway);
      this.endHostKeySync();
      yield* this.#files.stop();
      while (this.#operations.size)
        yield* Effect.forEach([...this.#operations], Deferred.await, { concurrency: "unbounded" });
      this.#stopped = true;
    }).pipe(Effect.onExit((exit) => Deferred.done(done, exit)));
  }).bind(this);

  hasActiveTransfers(): boolean {
    return this.#files.hasActiveTransfers();
  }

  #inMemorySession(hostId: string): ActiveHost | RetainedSession | undefined {
    const active = this.#active.get(hostId);
    if (active) return active;
    return this.#retainedSessions.get(hostId);
  }

  #sessionCandidate(
    hostId: string,
    principalId: string,
  ): {
    current: ActiveHost | RetainedSession | undefined;
    origin: "stored" | "reused";
  } {
    const current = this.#inMemorySession(hostId);
    if (!current) {
      const session = this.#options.sessionCache?.get(principalId, hostId);
      if (session && session.expiresAt > Date.now() + 30_000) {
        return { current: { ...session, principalId, connecting: null, connected: false }, origin: "stored" };
      }
    }
    return { current, origin: "reused" };
  }

  readonly #ensureConnected = Effect.fn("TeamWebRtcClient.ensureConnected")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    retryNow = false,
    joinExpiringSession = false,
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    const options = this.#options;
    if (options.sessionCache) yield* options.sessionCache.load();
    const expiring = this.#active.get(hostId);
    if (options.finishRequestsBeforeExpiry && expiring && (expiring.retiring || sessionExpires(expiring))) {
      if (joinExpiringSession && expiring.connected && this.#runningRequests(hostId).length > 0) return;
      yield* Deferred.await(this.#retire(hostId, expiring));
    }
    const principalId = options.getPrincipalId();
    const candidate = this.#sessionCandidate(hostId, principalId);
    let current = candidate.current;
    if (current && sessionExpires(current)) {
      yield* this.disconnect(hostId);
      current = undefined;
    }
    if (current && current.principalId !== principalId) {
      yield* this.disconnect(hostId);
      current = undefined;
    }
    if (current?.connected) return;
    const connecting = current?.connecting;
    if (connecting) return yield* Deferred.await(connecting);
    const retry = this.#connectRetries.get(hostId);
    if (retry && !retryNow && Date.now() < retry.retryAt) return yield* retry.failure;
    if (this.#stopping)
      return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.connectionCancelled")) });
    const active: ActiveHost = {
      sessionId: current?.sessionId ?? "",
      expiresAt: current?.expiresAt ?? 0,
      principalId,
      connected: false,
      connecting: null,
      cancelled: false,
      onClose: "end",
      cancelConnectionWait: null,
      expirationTimer: null,
      retiring: null,
      protocolProbe: null,
      capabilityListAcknowledged: null,
      hostWait: null,
      ticketRefresh: null,
      authentication: null,
    };
    const done = Deferred.makeUnsafe<void, RemoteWorkflowError>();
    active.connecting = done;
    this.#retainedSessions.delete(hostId);
    this.#hostSupport.delete(hostId);
    this.#inlineCompatibility.delete(hostId);
    this.#conditionalReads.delete(hostId);
    this.#active.set(hostId, active);
    const closes = this.#closes.get(hostId) ?? 0;
    const attemptId = this.#options.connectTrace?.begin(hostId);
    const prior = current?.sessionId ? { id: current.sessionId, origin: candidate.origin } : null;
    return yield* this.#connect(hostId, active, prior).pipe(
      Effect.tapError((failure) =>
        Effect.sync(() => {
          const newer = this.#active.get(hostId);
          if (
            active.hostWait ||
            active.cancelled ||
            (newer && newer !== active) ||
            (this.#closes.get(hostId) ?? 0) !== closes
          )
            return;
          const failures = (this.#connectRetries.get(hostId)?.failures ?? 0) + 1;
          const delay = connectRetryDelayMs(failures);
          this.#connectRetries.set(hostId, { failure, failures, retryAt: Date.now() + delay });
          this.emit("connectFailed", hostId, failure.cause);
        }),
      ),
      Effect.onExit((exit) => Deferred.done(done, exit)),
      Effect.onError(() =>
        Effect.sync(() => {
          if (this.#watchingHost(hostId, active)) return;
          if (attemptId !== undefined)
            this.#options.connectTrace?.fail(hostId, attemptId, active.cancelled ? "cancelled" : "error");
          if (this.#active.get(hostId) === active) this.#active.delete(hostId);
        }),
      ),
    );
  });

  readonly #preparePeer = Effect.fn("TeamWebRtcClient.preparePeer")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    active: ActiveHost,
  ) {
    const bridge = yield* TeamClientBridge;
    const trace = this.#options.connectTrace;
    const ready = bridge.start().pipe(
      Effect.tap(() => Effect.sync(() => trace?.mark(hostId, "bridge"))),
      Effect.ignore,
    );
    yield* Effect.forkChild(ready, { startImmediately: true });
    const endpoint = this.#options.sessionCache?.signalUrl(active.principalId) ?? this.#previousSignal;
    if (!endpoint) return Effect.void;
    const socket = yield* Effect.forkChild(Effect.ignore(bridge.prepareSignal(hostId, endpoint)), {
      startImmediately: true,
    });
    return Effect.gen({ self: this }, function* () {
      yield* Fiber.interrupt(socket);
      if (this.#active.get(hostId) === active) yield* Effect.ignore(bridge.disconnect(hostId));
    });
  });

  #rememberSession(hostId: string, active: ActiveHost, bootstrap: RemoteConnectionBootstrap): Effect.Effect<void> {
    this.#previousSignal = bootstrap.signalUrl;
    if (active.cancelled || this.#active.get(hostId) !== active) return Effect.void;
    const { connectTrace, sessionCache } = this.#options;
    connectTrace?.signalHome(hostId, bootstrap.ticket);
    if (!sessionCache) return Effect.void;
    const { principalId, sessionId, expiresAt } = active;
    return sessionCache.set(principalId, hostId, { sessionId, expiresAt }, bootstrap.signalUrl);
  }

  readonly #connect = Effect.fn("TeamWebRtcClient.connect")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    active: ActiveHost,
    prior: { id: string; origin: "stored" | "reused" } | null,
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    const hostPublicKey = yield* this.#pinnedKey(hostId, active);
    const cancelPreparation = yield* this.#preparePeer(hostId, active);
    const existingSessionId = prior?.id ?? null;
    const clientKeys = yield* remoteDecode(() =>
      generateKeyPairSync("ed25519", {
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
      }),
    );
    const clientPublicKey = clientKeys.publicKey.trim();
    let sessionId = existingSessionId;
    let startedNewSession = false;
    const bootstrap = yield* Effect.gen({ self: this }, function* () {
      let startedTicket: RemoteConnectionBootstrap | null = null;
      if (!sessionId) {
        const session = yield* this.#options.startSession(hostId, clientPublicKey).pipe(toRemoteWorkflowError);
        sessionId = session.sessionId;
        active.sessionId = sessionId;
        active.expiresAt = session.expiresAt;
        startedNewSession = true;
        startedTicket = session.ticket ?? null;
        yield* this.#assertCurrentEffect(hostId, active, sessionId);
      }
      const trace = this.#options.connectTrace;
      trace?.mark(hostId, "session", prior?.origin ?? "ok");
      const ticketSessionId = sessionId;
      return yield* Effect.gen({ self: this }, function* () {
        const ticket =
          startedTicket ??
          (yield* this.#options.issueTicket(ticketSessionId, clientPublicKey).pipe(toRemoteWorkflowError));
        yield* this.#assertCurrentEffect(hostId, active, ticketSessionId);
        trace?.mark(hostId, "ticket");
        return ticket;
      }).pipe(
        Effect.catch((failure) =>
          Effect.gen({ self: this }, function* () {
            if (!existingSessionId || !isEndedSessionError(failure.cause)) return yield* failure;
            yield* this.#endSession(existingSessionId);
            const session = yield* this.#options.startSession(hostId, clientPublicKey).pipe(toRemoteWorkflowError);
            sessionId = session.sessionId;
            active.sessionId = sessionId;
            active.expiresAt = session.expiresAt;
            startedNewSession = true;
            yield* this.#assertCurrentEffect(hostId, active, session.sessionId);
            const ticket =
              session.ticket ??
              (yield* this.#options.issueTicket(session.sessionId, clientPublicKey).pipe(toRemoteWorkflowError));
            yield* this.#assertCurrentEffect(hostId, active, session.sessionId);
            return ticket;
          }),
        ),
      );
    }).pipe(
      Effect.catch((failure) =>
        Effect.gen({ self: this }, function* () {
          yield* cancelPreparation;
          const failedSessionId = sessionId;
          if (failedSessionId && active.onClose === "end" && !this.#retainSession(hostId, active, failedSessionId)) {
            yield* this.#endSession(failedSessionId);
          }
          return yield* failure;
        }),
      ),
    );
    if (startedNewSession) this.#lastEventSequence.delete(hostId);
    const connectedSessionId = active.sessionId;
    yield* this.#rememberSession(hostId, active, bootstrap);
    let cleanupConnectionWait: () => void = () => undefined;
    const waitForHost = this.#waitForHost.has(hostId);
    const connected = Deferred.makeUnsafe<void, RemoteWorkflowError>();
    const handoff = Deferred.makeUnsafe<void>();
    {
      const bridge = this.#options.bridge;
      const resolve = () => {
        Deferred.doneUnsafe(connected, Effect.void);
      };
      const reject = (cause: Error) => {
        Deferred.doneUnsafe(connected, Effect.fail(new RemoteWorkflowError({ cause })));
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.off("connected", onConnected);
        this.off("error", onError);
        bridge.off("hostWaiting", onHostWaiting);
        bridge.off("signalReady", onSignalReady);
        bridge.off("signalHeld", onSignalHeld);
        bridge.off("remoteCandidates", onRemoteCandidates);
      };
      cleanupConnectionWait = cleanup;
      active.cancelConnectionWait = (cause = new Error(sourceText("error.remote.connectionCancelled"))) => {
        cleanup();
        reject(cause);
      };
      let signalReady = false;
      let hostSentNoCandidates = false;
      let hostSentOnlyPrivateCandidates = false;
      const timeOut = () => {
        cleanup();
        const stage = active.authentication?.started ? "auth" : signalReady ? "ice" : "signal";
        reject(
          new TeamWebRtcConnectError(
            `connect_timeout_${stage}`,
            sourceText(
              stage === "auth" || (stage === "ice" && hostSentNoCandidates)
                ? "error.remote.serverAnswerTimeout"
                : stage === "ice" && hostSentOnlyPrivateCandidates
                  ? "error.remote.hostPrivateNetwork"
                  : stage === "ice"
                    ? "error.remote.iceFailed"
                    : "error.remote.connectionServiceUnreachable",
            ),
          ),
        );
      };
      const onRemoteCandidates = (candidateHostId: string, candidates: number, privateOnly: boolean) => {
        if (candidateHostId !== hostId) return;
        hostSentNoCandidates = candidates === 0;
        hostSentOnlyPrivateCandidates = privateOnly;
      };
      let timer = setTimeout(timeOut, CONNECT_LIMIT_MILLISECONDS);
      let hostWaited = false;
      const onHostWaiting = (waitingHostId: string, homeWatch: boolean) => {
        if (waitingHostId !== hostId) return;
        if (homeWatch) {
          hostWaited = true;
          clearTimeout(timer);
          const firstWait = this.#watchHost(hostId, active, bootstrap.signalUrl);
          Deferred.doneUnsafe(handoff, Effect.void);
          if (firstWait) this.emit("hostWaiting", hostId);
          return;
        }
        if (!waitForHost) {
          this.#onError(hostId, "host_unavailable", sourceText("error.remote.hostOffline"));
          return;
        }
        if (hostWaited) return;
        hostWaited = true;
        clearTimeout(timer);
        timer = setTimeout(
          () => this.#onError(hostId, "host_unavailable", sourceText("error.remote.hostOffline")),
          HOST_WAIT_LIMIT_MILLISECONDS,
        );
      };
      const onSignalHeld = (heldHostId: string, retryInMs: number) => {
        if (heldHostId !== hostId) return;
        hostWaited = false;
        clearTimeout(timer);
        timer = setTimeout(timeOut, Math.min(retryInMs, SIGNAL_HOLD_LIMIT_MILLISECONDS) + CONNECT_LIMIT_MILLISECONDS);
      };
      const onSignalReady = (readyHostId: string) => {
        if (readyHostId !== hostId) return;
        signalReady = true;
        this.#hostArrived(hostId, active);
        if (!hostWaited) return;
        hostWaited = false;
        clearTimeout(timer);
        timer = setTimeout(timeOut, CONNECT_LIMIT_MILLISECONDS);
      };
      const onConnected = (connectedHostId: string) => {
        if (connectedHostId !== hostId) return;
        cleanup();
        resolve();
      };
      const onError = (failedHostId: string, code: string, message: string) => {
        if (failedHostId !== hostId) return;
        cleanup();
        reject(new TeamWebRtcConnectError(code, message));
      };
      this.on("connected", onConnected);
      this.on("error", onError);
      bridge.on("signalReady", onSignalReady);
      bridge.on("signalHeld", onSignalHeld);
      bridge.on("hostWaiting", onHostWaiting);
      bridge.on("remoteCandidates", onRemoteCandidates);
    }
    active.authentication = {
      ticket: bootstrap.ticket,
      ticketExpiresAt: bootstrap.expiresAt,
      clientPublicKey,
      clientPrivateKey: clientKeys.privateKey,
      clientNonce: yield* remoteDecode(() => randomBytes(32).toString("base64url")),
      hostPublicKey,
      binding: null,
      started: false,
      completed: false,
      hostNonce: null,
      inline: false,
      earlyEvents: [],
      earlyEventCharacters: 0,
    };
    const failConnect = (failure: RemoteWorkflowError) =>
      Effect.gen({ self: this }, function* () {
        const dropped = this.#dropsSessionAfter(hostId, active, failure);
        const retained = !dropped && this.#retainSession(hostId, active, connectedSessionId);
        if (this.#active.get(hostId) === active) this.#active.delete(hostId);
        yield* TeamClientBridge.use((bridge) => bridge.disconnect(hostId)).pipe(Effect.catch(() => Effect.void));
        if (dropped) yield* this.#forgetStoredSession(hostId, active.principalId, connectedSessionId);
        if (!retained && active.onClose === "end") yield* this.#endSession(connectedSessionId);
        return yield* failure;
      });
    const releaseConnectionWait = Effect.sync(() => {
      cleanupConnectionWait();
      active.cancelConnectionWait = null;
      this.#endHostWait(active);
    });
    const settle = Effect.gen({ self: this }, function* () {
      yield* Deferred.await(connected);
      this.#scheduleExpiration(hostId, active);
    });
    const handedOff = yield* Effect.gen({ self: this }, function* () {
      yield* TeamClientBridge.use((bridge) =>
        bridge.connect({
          peerId: hostId,
          signalUrl: bootstrap.signalUrl,
          token: bootstrap.ticket,
          peer: "client",
          waitForHost: true,
        }),
      ).pipe(
        Effect.mapError(
          () =>
            new RemoteWorkflowError({
              cause: new TeamWebRtcConnectError("bridge_failed", sourceText("error.remote.connectionNotStarted")),
            }),
        ),
      );
      yield* this.#assertCurrentEffect(hostId, active, connectedSessionId);
      return yield* Effect.raceFirst(settle.pipe(Effect.as(false)), Deferred.await(handoff).pipe(Effect.as(true)));
    }).pipe(
      Effect.catch(failConnect),
      Effect.onExit((exit) => (Exit.isSuccess(exit) && exit.value ? Effect.void : releaseConnectionWait)),
    );
    if (!handedOff) return;
    const watchFailed = (failure: RemoteWorkflowError) =>
      Effect.gen({ self: this }, function* () {
        const current = !active.cancelled && this.#active.get(hostId) === active;
        yield* failConnect(failure).pipe(Effect.ignore);
        if (!current) return;
        const failures = (this.#connectRetries.get(hostId)?.failures ?? 0) + 1;
        this.#connectRetries.set(hostId, { failure, failures, retryAt: Date.now() + connectRetryDelayMs(failures) });
        this.emit("connectFailed", hostId, failure.cause);
        this.emit("hostWaitFailed", hostId);
      });
    Effect.runFork(this.#owned(settle.pipe(Effect.catch(watchFailed), Effect.ensuring(releaseConnectionWait))));
    return yield* new RemoteWorkflowError({
      cause: new TeamWebRtcConnectError("host_unavailable", sourceText("error.remote.hostOffline")),
    });
  });

  #watchingHost(hostId: string, active: ActiveHost): boolean {
    return active.hostWait !== null && !active.cancelled && !active.connected && this.#active.get(hostId) === active;
  }

  #watchHost(hostId: string, active: ActiveHost, signalUrl: string): boolean {
    if (active.hostWait) {
      active.hostWait.hostPresent = false;
      return false;
    }
    active.hostWait = {
      hostPresent: false,
      signalUrl,
      following: false,
      retryCheckedAt: 0,
      ticketTimer: null,
      goAwayTimer: null,
    };
    this.#scheduleHostWaitTicket(hostId, active);
    return true;
  }

  #scheduleHostWaitTicket(hostId: string, active: ActiveHost): void {
    const hostWait = active.hostWait;
    if (!hostWait) return;
    if (hostWait.ticketTimer) clearTimeout(hostWait.ticketTimer);
    hostWait.ticketTimer = setTimeout(
      () => {
        hostWait.ticketTimer = null;
        if (hostWait.hostPresent) this.#scheduleHostWaitTicket(hostId, active);
        else this.#followHost(hostId, active);
      },
      HOST_WAIT_TICKET_MILLISECONDS * (1 + Math.random() * HOST_WAIT_TICKET_SPREAD),
    );
    hostWait.ticketTimer.unref?.();
  }

  #endHostWait(active: ActiveHost): void {
    const hostWait = active.hostWait;
    if (!hostWait) return;
    if (hostWait.ticketTimer) clearTimeout(hostWait.ticketTimer);
    if (hostWait.goAwayTimer) clearTimeout(hostWait.goAwayTimer);
    active.hostWait = null;
  }

  #hostArrived(hostId: string, active: ActiveHost): void {
    const hostWait = active.hostWait;
    const authentication = active.authentication;
    if (!hostWait || !authentication || !this.#watchingHost(hostId, active)) return;
    hostWait.hostPresent = true;
    if (
      authentication.started ||
      active.ticketRefresh ||
      authentication.ticketExpiresAt - Date.now() > HOST_ARRIVAL_TICKET_MARGIN_MILLISECONDS
    )
      return;
    const refresh = Deferred.makeUnsafe<void>();
    active.ticketRefresh = refresh;
    Effect.runFork(
      this.#owned(
        this.#options.issueTicket(active.sessionId, authentication.clientPublicKey).pipe(
          toRemoteWorkflowError,
          Effect.tap((bootstrap) =>
            Effect.sync(() => {
              if (active.ticketRefresh !== refresh) return;
              authentication.ticket = bootstrap.ticket;
              authentication.ticketExpiresAt = bootstrap.expiresAt;
            }),
          ),
          Effect.ignore,
          Effect.ensuring(
            Effect.sync(() => {
              if (active.ticketRefresh === refresh) active.ticketRefresh = null;
            }).pipe(Effect.andThen(Deferred.succeed(refresh, undefined))),
          ),
        ),
      ),
    );
  }

  #checkHostHomeOnRetry(hostId: string, active: ActiveHost): void {
    const hostWait = active.hostWait;
    if (!hostWait || !this.#watchingHost(hostId, active)) return;
    if (Date.now() - hostWait.retryCheckedAt < HOST_WAIT_RETRY_CHECK_MILLISECONDS) return;
    hostWait.retryCheckedAt = Date.now();
    this.#followHost(hostId, active);
  }

  #followHost(hostId: string, active: ActiveHost, cause: "go-away" | "ticket" = "ticket"): void {
    const hostWait = active.hostWait;
    const authentication = active.authentication;
    if (!hostWait || !authentication || hostWait.following || !this.#watchingHost(hostId, active)) return;
    hostWait.following = true;
    if (hostWait.ticketTimer) clearTimeout(hostWait.ticketTimer);
    hostWait.ticketTimer = null;
    const follow = Effect.gen({ self: this }, function* () {
      const bootstrap = yield* this.#options
        .issueTicket(active.sessionId, authentication.clientPublicKey)
        .pipe(toRemoteWorkflowError);
      if (!this.#watchingHost(hostId, active)) return;
      if (!authentication.started) {
        authentication.ticket = bootstrap.ticket;
        authentication.ticketExpiresAt = bootstrap.expiresAt;
      }
      this.#previousSignal = bootstrap.signalUrl;
      if (hostWait.hostPresent || (cause === "go-away" && bootstrap.signalUrl === hostWait.signalUrl)) return;
      hostWait.signalUrl = bootstrap.signalUrl;
      yield* TeamClientBridge.use((bridge) =>
        bridge.moveSignal({ peerId: hostId, signalUrl: bootstrap.signalUrl, token: bootstrap.ticket }),
      );
    }).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          if (!this.#watchingHost(hostId, active)) return;
          active.cancelConnectionWait?.(
            failure.cause instanceof Error ? failure.cause : new Error(sourceText("error.remote.hostOffline")),
          );
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          hostWait.following = false;
          if (active.hostWait === hostWait) this.#scheduleHostWaitTicket(hostId, active);
        }),
      ),
    );
    Effect.runFork(this.#owned(follow));
  }

  readonly #onSignalGoAway = (hostId: string, withinMs: number): void => {
    const active = this.#active.get(hostId);
    const hostWait = active?.hostWait;
    if (!active || !hostWait || hostWait.goAwayTimer || hostWait.following || !this.#watchingHost(hostId, active))
      return;
    hostWait.goAwayTimer = setTimeout(
      () => {
        hostWait.goAwayTimer = null;
        this.#followHost(hostId, active, "go-away");
      },
      Math.floor(Math.random() * Math.min(withinMs, SIGNAL_GO_AWAY_WITHIN_MS_LIMIT)),
    );
  };

  #shutdownDisposition(hostId: string): ActiveHost["onClose"] {
    const cache = this.#options.sessionCache;
    if (!cache?.canPersist()) return "end";
    const session = this.#inMemorySession(hostId);
    if (!session?.sessionId) return "end";
    const saved = cache.get(session.principalId, hostId);
    return saved?.sessionId === session.sessionId ? "keep" : "end";
  }

  #dropsSessionAfter(hostId: string, active: ActiveHost, failure: RemoteWorkflowError): boolean {
    if (active.cancelled || active.onClose === "keep" || this.#active.get(hostId) !== active) return false;
    const refused = failure.cause instanceof TeamWebRtcConnectError && failure.cause.code === "authentication_required";
    if (!refused || this.#sessionsDroppedForRefusedTicket.has(hostId)) return false;
    this.#sessionsDroppedForRefusedTicket.add(hostId);
    return true;
  }

  #forgetStoredSession(hostId: string, principalId: string, sessionId: string): Effect.Effect<void> {
    const cache = this.#options.sessionCache;
    if (cache?.get(principalId, hostId)?.sessionId !== sessionId) return Effect.void;
    return cache.delete(hostId);
  }

  #retainSession(hostId: string, active: ActiveHost, sessionId: string): boolean {
    if (active.cancelled || this.#active.get(hostId) !== active) return false;
    this.#retainedSessions.set(hostId, {
      sessionId,
      expiresAt: active.expiresAt,
      principalId: active.principalId,
      connected: false,
      connecting: null,
    });
    return true;
  }

  readonly #assertCurrentEffect = Effect.fn("TeamWebRtcClient.assertCurrent")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    active: ActiveHost,
    sessionId: string,
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    if (!active.cancelled && this.#active.get(hostId) === active) return;
    yield* TeamClientBridge.use((bridge) => bridge.disconnect(hostId)).pipe(Effect.catch(() => Effect.void));
    if (active.onClose === "end") yield* this.#endSession(sessionId);
    return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.connectionCancelled")) });
  });

  readonly #sendEventControlEffect = Effect.fn("TeamWebRtcClient.sendEventControl")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    control: TeamProtocolV1CurrentEventControl | WorkflowSpotControl,
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    yield* this.#ensureConnected(hostId);
    yield* TeamClientBridge.use((bridge) =>
      bridge.send(
        hostId,
        "events",
        encodeTeamProtocolV2Frame({
          version: 2,
          type: "event-control",
          control: control.type === WORKFLOW_SPOT_CONTROL ? control : toWireTeamProtocolV1ClientEvent(control),
        }),
      ),
    );
  });

  #scheduleExpiration(hostId: string, active: ActiveHost): void {
    if (active.expirationTimer) clearTimeout(active.expirationTimer);
    if (!active.expiresAt) return;
    const remaining = Math.max(0, active.expiresAt - Date.now() - SESSION_RENEWAL_MILLISECONDS);
    active.expirationTimer = setTimeout(
      () => {
        active.expirationTimer = null;
        if (this.#active.get(hostId) !== active) return;
        if (remaining > MAXIMUM_TIMER_DELAY_MILLISECONDS) this.#scheduleExpiration(hostId, active);
        else if (this.#options.finishRequestsBeforeExpiry) this.#retire(hostId, active);
        else void Effect.runPromise(this.disconnect(hostId)).catch(() => undefined);
      },
      Math.min(remaining, MAXIMUM_TIMER_DELAY_MILLISECONDS),
    );
    active.expirationTimer.unref?.();
  }

  #runningRequests(hostId: string) {
    return [...this.#pending.values()].filter((request) => request.hostId === hostId);
  }

  #retire(hostId: string, active: ActiveHost): Deferred.Deferred<void> {
    if (active.retiring) return active.retiring;
    const retired = Deferred.makeUnsafe<void>();
    active.retiring = retired;
    const finishRequests = Effect.gen({ self: this }, function* () {
      for (;;) {
        const running = this.#runningRequests(hostId);
        if (running.length === 0) return;
        yield* Effect.forEach(running, ({ result }) => Effect.exit(Deferred.await(result)), {
          concurrency: "unbounded",
          discard: true,
        });
      }
    });
    const limitMs = Math.max(0, active.expiresAt - Date.now() - SESSION_CLOSE_MARGIN_MILLISECONDS);
    Effect.runFork(
      this.#owned(
        finishRequests.pipe(
          Effect.timeoutOption(limitMs),
          Effect.andThen(
            Effect.suspend(() => (this.#active.get(hostId) === active ? this.disconnect(hostId) : Effect.void)),
          ),
        ),
      ).pipe(Effect.ignore, Effect.ensuring(Deferred.succeed(retired, undefined))),
    );
    return retired;
  }

  #mark(hostId: string, phase: "signal-socket" | "signal" | "channels" | "auth"): void {
    if (this.#active.has(hostId)) this.#options.connectTrace?.mark(hostId, phase);
  }

  readonly #signalMilestones = [
    ["signalReady", (id: string) => this.#mark(id, "signal")],
    ["signalOpen", (id: string) => this.#mark(id, "signal-socket")],
  ] as const;

  readonly #onConnected = (hostId: string, binding?: { localFingerprint: string; remoteFingerprint: string }): void => {
    this.#mark(hostId, "channels");
    void Effect.runPromise(this.#owned(this.#beginAuthenticationEffect(hostId, binding))).catch(() => undefined);
  };
  readonly #beginAuthenticationEffect = Effect.fn("TeamWebRtcClient.beginAuthentication")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    binding?: { localFingerprint: string; remoteFingerprint: string },
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    const active = this.#active.get(hostId);
    if (!active) return;
    if (active.cancelled) {
      yield* TeamClientBridge.use((bridge) => bridge.disconnect(hostId)).pipe(Effect.catch(() => Effect.void));
      return;
    }
    const authentication = active.authentication;
    if (!binding) {
      this.#failProtocol(hostId, "The WebRTC channel binding is unavailable.");
      return;
    }
    if (!authentication || authentication.started) return;
    authentication.started = true;
    authentication.binding = binding;
    const ticketRefresh = active.ticketRefresh;
    if (ticketRefresh) yield* Deferred.await(ticketRefresh);
    const transcript = teamProtocolV2AuthenticationTranscript({
      hostId,
      sessionId: active.sessionId,
      ticket: authentication.ticket,
      clientPublicKey: authentication.clientPublicKey,
      clientNonce: authentication.clientNonce,
      clientFingerprint: binding.localFingerprint,
      hostFingerprint: binding.remoteFingerprint,
    });
    yield* remoteDecode(() =>
      encodeTeamProtocolV2Frame({
        version: 2,
        type: "auth-init",
        ticket: authentication.ticket,
        clientPublicKey: authentication.clientPublicKey,
        clientNonce: authentication.clientNonce,
        signature: sign(null, Buffer.from(transcript), authentication.clientPrivateKey).toString("base64url"),
      }),
    ).pipe(
      Effect.flatMap((frame) => TeamClientBridge.use((bridge) => bridge.send(hostId, "rpc", frame))),
      Effect.catch(() => Effect.sync(() => this.#failProtocol(hostId, "The client authentication handshake failed."))),
    );
  });

  #finishConnected(
    hostId: string,
    active: ActiveHost,
    initialSyncAccepted: boolean,
    acknowledgedCapabilities: string | null,
  ): void {
    this.#files.setPeerAuthenticated(hostId, true);
    this.#connectRetries.delete(hostId);
    this.#sessionsDroppedForRefusedTicket.delete(hostId);
    active.connected = true;
    active.connecting = null;
    active.capabilityListAcknowledged = acknowledgedCapabilities;
    this.#mark(hostId, "auth");
    this.#sendRecoverable(
      hostId,
      "events",
      encodeTeamProtocolV2Frame({
        version: 2,
        type: "event-ack",
        throughSequence: this.#lastEventSequence.get(hostId) ?? 0,
      }),
    );
    this.emit("connected", hostId, initialSyncAccepted);
  }

  readonly #onDisconnected = (hostId: string): void => {
    const active = this.#active.get(hostId);
    if (!active) return;
    if (!active.connected && (active.authentication?.started || this.#watchingHost(hostId, active)))
      active.cancelConnectionWait?.(
        new TeamWebRtcConnectError("host_disconnected", sourceText("error.remote.hostDisconnected")),
      );
    this.#files.setPeerAuthenticated(hostId, false);
    if (active.connected) active.authentication = null;
    active.connected = false;
    this.#inlineCompatibility.delete(hostId);
    active.capabilityListAcknowledged = null;
    this.#lastEventSequence.delete(hostId);
    const ackTimer = this.#eventAckTimers.get(hostId);
    if (ackTimer !== undefined) clearTimeout(ackTimer);
    this.#eventAckTimers.delete(hostId);
    this.#lastTyping.delete(hostId);
    this.#typingInFlight.delete(hostId);
    this.#conditionalReads.delete(hostId);
    this.#rejectDisconnected(hostId);
    this.emit("disconnected", hostId);
  };

  readonly #onData = (
    hostId: string,
    channel: "rpc" | "events" | "files" | "desktop",
    data: string | ArrayBuffer,
  ): void => {
    const active = this.#active.get(hostId);
    if (!active?.authentication?.started) return;
    const authFrame = isString(data) && channel === "rpc" ? authenticationFrame(data) : null;
    if (!active.connected && authFrame?.type !== "auth-ready" && authFrame?.type !== "auth-confirmed") {
      if (channel === "events" && isString(data) && holdEarlyEvent(active, data)) return;
      this.#failProtocol(hostId, "The host sent data before end-to-end authentication.");
      return;
    }
    if (channel === "desktop") {
      this.emit("desktopData", hostId, data);
      return;
    }
    if (!isString(data)) {
      if (channel === "rpc" || channel === "events") {
        this.#failProtocol(hostId, `The host returned binary data on the ${channel} channel.`);
      }
      return;
    }
    if (authFrame?.type === "auth-ready")
      void Effect.runPromise(this.#owned(this.#handleAuthentication(hostId, authFrame))).catch(() => undefined);
    else if (authFrame?.type === "auth-confirmed") this.#handleAuthenticationConfirmation(hostId, authFrame);
    else if (channel === "rpc") this.#handleRpc(hostId, data);
    else if (channel === "events") this.#handleEvent(hostId, data);
  };

  readonly #handleAuthentication = Effect.fn("TeamWebRtcClient.handleAuthentication")(function* (
    this: TeamWebRtcClientTransport,
    hostId: string,
    frame: Extract<TeamProtocolV2AuthFrame, { type: "auth-ready" }>,
  ): Effect.fn.Return<void, RemoteWorkflowError, TeamClientBridge> {
    return yield* Effect.gen({ self: this }, function* () {
      const active = this.#active.get(hostId);
      const authentication = active?.authentication;
      if (!active || !authentication?.binding || active.connected || authentication.completed) {
        return yield* new RemoteWorkflowError({ cause: new Error("Authentication is not pending.") });
      }
      if (frame.clientNonce !== authentication.clientNonce) {
        return yield* new RemoteWorkflowError({
          cause: new Error("The host authentication response does not match the request."),
        });
      }
      const transcript = teamProtocolV2AuthenticationTranscript({
        hostId,
        sessionId: active.sessionId,
        ticket: authentication.ticket,
        clientPublicKey: authentication.clientPublicKey,
        clientNonce: authentication.clientNonce,
        hostNonce: frame.hostNonce,
        clientFingerprint: authentication.binding.localFingerprint,
        hostFingerprint: authentication.binding.remoteFingerprint,
      });
      if (
        !(yield* remoteDecode(() =>
          verify(
            null,
            Buffer.from(transcript),
            authentication.hostPublicKey,
            Buffer.from(frame.signature, "base64url"),
          ),
        ))
      ) {
        this.emit("hostKeyRejected", hostId);
        return yield* new RemoteWorkflowError({ cause: new Error("The host device signature is invalid.") });
      }
      authentication.completed = true;
      authentication.hostNonce = frame.hostNonce;
      authentication.inline = true;
      const sync = this.#initialSync?.(hostId) ?? [];
      const completion = yield* remoteDecode(() =>
        encodeAuthenticationCompletion(authentication.clientNonce, frame.hostNonce, sync),
      );
      yield* TeamClientBridge.use((bridge) => bridge.send(hostId, "rpc", completion));
    }).pipe(
      Effect.catch(() =>
        Effect.sync(() => {
          this.#failProtocol(hostId, "The host failed end-to-end authentication.");
        }),
      ),
    );
  });

  #handleAuthenticationConfirmation(
    hostId: string,
    frame: Extract<TeamProtocolV2AuthFrame, { type: "auth-confirmed" }>,
  ): void {
    const active = this.#active.get(hostId);
    const authentication = active?.authentication;
    if (
      !active ||
      !authentication?.completed ||
      active.connected ||
      frame.clientNonce !== authentication.clientNonce ||
      frame.hostNonce !== authentication.hostNonce
    ) {
      this.#failProtocol(hostId, "The host returned an invalid authentication confirmation.");
      return;
    }
    const compatibility = frame.compatibility?.status === 200 ? frame.compatibility : undefined;
    let acknowledgedCapabilities: string | null = null;
    if (compatibility) {
      try {
        this.#learnHostSupport(
          hostId,
          decodeTeamProtocolV10WebRtcHttpResponse("GET", "/v1/compatibility", 200, compatibility.body, undefined),
        );
      } catch {
        this.#failProtocol(hostId, "The host returned an invalid authentication confirmation.");
        return;
      }
      this.#inlineCompatibility.set(hostId, { status: compatibility.status, body: compatibility.body });
      if (this.#sendsSessionCapabilities(hostId)) acknowledgedCapabilities = INLINE_AUTH_CAPABILITY_LIST_KEY;
    }
    const early = authentication.earlyEvents;
    authentication.earlyEvents = [];
    authentication.earlyEventCharacters = 0;
    this.#finishConnected(
      hostId,
      active,
      compatibility !== undefined && frame.initialSyncAccepted === true,
      acknowledgedCapabilities,
    );
    for (const data of early) {
      if (this.#active.get(hostId) !== active || !active.connected) return;
      this.#handleEvent(hostId, data);
    }
  }

  #handleRpc(hostId: string, data: string): void {
    let frame: TeamProtocolV2RpcFrame;
    try {
      frame = decodeTeamProtocolV2RpcFrame(data);
    } catch {
      this.#failProtocol(hostId, "The host returned an invalid RPC frame.");
      return;
    }
    if (frame.type !== "response") {
      this.#failProtocol(hostId, "The host returned a client RPC frame on the RPC channel.");
      return;
    }
    this.#lastAnswerAt.set(hostId, performance.now());
    const pending = this.#pending.get(frame.requestId);
    if (!pending || pending.hostId !== hostId) return;
    pending.profile?.responded(data);
    clearTimeout(pending.timer);
    this.#pending.delete(frame.requestId);
    if ("error" in frame) {
      pending.reject(new TeamWebRtcRequestError(frame.error.status ?? 500, frame.error.code, frame.error.message));
    } else pending.resolve(frame.result);
  }

  #handleEvent(hostId: string, data: string): void {
    try {
      const frame = decodeTeamProtocolV2EventFrame(data);
      if (frame.type === "event-reset") {
        this.#lastEventSequence.set(hostId, frame.nextSequence - 1);
        this.#scheduleEventAck(hostId);
        this.#sendRecoverable(
          hostId,
          "events",
          encodeTeamProtocolV2Frame({
            version: 2,
            type: "event-control",
            control: { type: "runtime-snapshot-request" },
          }),
        );
        this.emit("eventReset", hostId);
        return;
      }
      if (frame.type !== "event") {
        this.#failProtocol(hostId, "The host returned a client event frame on the event channel.");
        return;
      }
      const lastSequence = this.#lastEventSequence.get(hostId) ?? 0;
      if (frame.sequence <= lastSequence) {
        this.#scheduleEventAck(hostId);
        return;
      }
      if (frame.sequence !== lastSequence + 1) {
        this.#failProtocol(hostId, sourceText("error.remote.eventGap"));
        return;
      }
      const sync = decodeSyncServerMessage(frame.payload);
      if (sync) {
        this.#lastEventSequence.set(hostId, frame.sequence);
        this.#scheduleEventAck(hostId);
        this.emit("sync", hostId, sync);
        return;
      }
      const optional =
        frame.type === "event"
          ? optionalTeamEvent(frame.payload, {
              routineCards: true,
              agentTaskUiBlocks: true,
              promptMultiSelect: true,
              deltaItemType: true,
            })
          : null;
      const decoded = optional
        ? { status: "known" as const, event: optionalTeamEventToCurrent(optional) }
        : decodeTeamProtocolV8CurrentEvent(frame);
      if (decoded.status === "invalid") {
        this.#failProtocol(hostId, sourceText("error.remote.malformedKnownEvent"));
        return;
      }
      if (decoded.status === "known") {
        if (this.#sendsWireExtensions(hostId)) {
          addSkillSuggestionNames(decoded.event, frame.payload);
          addPromptQuestionDetails(decoded.event, frame.payload);
          addPromptCloseReasons(decoded.event, frame.payload);
          addUiBlockAdminActions(decoded.event, frame.payload);
          addReplySteps(decoded.event, frame.payload);
        }
        addVoiceRecordings(decoded.event, frame.payload);
        addAttachmentDimensions(decoded.event, frame.payload);
        const event = this.#hostSupport.get(hostId)?.queueWelcome
          ? withQueueEventWelcome(decoded.event, frame.payload)
          : decoded.event;
        this.emit("event", hostId, event);
      }
      this.#lastEventSequence.set(hostId, frame.sequence);
      this.#scheduleEventAck(hostId);
    } catch {
      this.#failProtocol(hostId, "The host returned an invalid event frame.");
    }
  }

  #scheduleEventAck(hostId: string): void {
    if (this.#eventAckTimers.has(hostId)) return;
    const timer = setTimeout(() => {
      this.#eventAckTimers.delete(hostId);
      if (!this.#active.get(hostId)?.connected) return;
      this.#sendRecoverable(
        hostId,
        "events",
        encodeTeamProtocolV2Frame({
          version: 2,
          type: "event-ack",
          throughSequence: this.#lastEventSequence.get(hostId) ?? 0,
        }),
      );
    }, 16);
    this.#eventAckTimers.set(hostId, timer);
  }

  #sendsSessionCapabilities(hostId: string): boolean {
    return this.#hostSupport.get(hostId)?.sessionCapabilities === true;
  }

  #sendsWireExtensions(hostId: string): boolean {
    return (this.#hostSupport.get(hostId)?.protocol ?? 0) >= TEAM_PROTOCOL_V9;
  }

  #failProtocol(hostId: string, message: string): void {
    this.#files.setPeerAuthenticated(hostId, false);
    const error = new TeamWebRtcRequestError(502, "protocol_error", message);
    for (const [requestId, pending] of this.#pending) {
      if (pending.hostId !== hostId) continue;
      clearTimeout(pending.timer);
      this.#pending.delete(requestId);
      pending.reject(error);
    }
    this.emit("error", hostId, error.code, error.message);
    void Effect.runPromise(this.disconnect(hostId)).catch(() => undefined);
  }

  readonly #onPath = (hostId: string, path: "p2p" | "relay"): void => {
    if (!this.#active.has(hostId)) return;
    this.emit("path", hostId, path);
  };
  readonly #onProgress = (hostId: string): void => {
    if (this.#active.get(hostId)?.connected !== true) return;
    this.#lastProgressAt.set(hostId, performance.now());
  };
  readonly #onError = (hostId: string, code: string, message: string): void => {
    const active = this.#active.get(hostId);
    if (!active) return;
    if (code === "data_channel_error" && !active.connected && active.authentication?.started)
      this.emit("error", hostId, "sign_in_closed", sourceText("error.remote.signInConnectionClosed"));
    else this.emit("error", hostId, code, message);
  };

  #sendRecoverable(hostId: string, channel: "events", data: string): void {
    void Effect.runPromise(
      this.#owned(
        TeamClientBridge.use((bridge) => bridge.send(hostId, channel, data)).pipe(Effect.catch(() => Effect.void)),
      ),
    );
  }
}

export class TeamWebRtcRequestError extends Schema.TaggedError<TeamWebRtcRequestError>()("TeamWebRtcRequestError", {
  status: Schema.Number,
  code: Schema.String,
  message: Schema.String,
}) {
  constructor(status: number, code: string, message: string) {
    super({ status, code, message });
  }
}

class TeamWebRtcConnectError extends Schema.TaggedError<TeamWebRtcConnectError>()("TeamWebRtcConnectError", {
  code: Schema.String,
  message: Schema.String,
  reference: Schema.NullOr(Schema.String),
}) {
  constructor(code: string, message: string) {
    const failure = transportFailure(code, message);
    super({ code, message: failure.message, reference: failure.reference });
  }
}

function authenticationFrame(data: string): TeamProtocolV2AuthFrame | null {
  try {
    return decodeTeamProtocolV2AuthFrame(data);
  } catch {
    return null;
  }
}

function binaryBody(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

function isCapabilitiesRequiredError(error: unknown): boolean {
  return error instanceof TeamWebRtcRequestError && isCapabilityListRefusalCode(error.code);
}

function sessionExpires({ expiresAt }: { expiresAt: number }): boolean {
  return expiresAt > 0 && expiresAt <= Date.now() + SESSION_RENEWAL_MILLISECONDS;
}

function isClosedChannelError(error: unknown): boolean {
  return (
    error instanceof Error &&
    !(error instanceof TeamWebRtcRequestError) &&
    error.message === sourceText("error.remote.channelNotOpen")
  );
}

function isEndedSessionError(error: unknown): boolean {
  return error instanceof Error && "status" in error && (error.status === 403 || error.status === 404);
}

function holdEarlyEvent(active: ActiveHost, data: string): boolean {
  const authentication = active.authentication;
  if (
    !authentication?.inline ||
    authentication.earlyEvents.length >= EARLY_EVENT_FRAME_LIMIT ||
    authentication.earlyEventCharacters + data.length > EARLY_EVENT_CHARACTER_LIMIT
  )
    return false;
  authentication.earlyEvents.push(data);
  authentication.earlyEventCharacters += data.length;
  return true;
}

const INLINE_AUTH_CAPABILITY_LISTS = teamCapabilityLists(
  TEAM_PROTOCOL_V10,
  teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10).filter((capability) => capability !== FILE_REQUEST_ID_CAPABILITY),
);
const INLINE_AUTH_CAPABILITY_LIST_KEY = teamCapabilityListKey(
  INLINE_AUTH_CAPABILITY_LISTS.capabilities,
  INLINE_AUTH_CAPABILITY_LISTS.absent,
);

function encodeAuthenticationCompletion(
  clientNonce: string,
  hostNonce: string,
  sync: readonly SyncClientMessage[],
): string {
  const frame = {
    version: 2,
    type: "auth-complete",
    clientNonce,
    hostNonce,
    compatibilityRequest: {
      ...INLINE_AUTH_CAPABILITY_LISTS,
      client: "desktop",
    },
  } as const;
  if (sync.length > 0 && sync.length <= TEAM_PROTOCOL_V2_INITIAL_SYNC_LIMIT) {
    try {
      return encodeTeamProtocolV2Frame({ ...frame, sync: [...sync] });
    } catch {
      return encodeTeamProtocolV2Frame(frame);
    }
  }
  return encodeTeamProtocolV2Frame(frame);
}
