import { sourceText } from "@openbot/i18n/source";

const STALL_MS = 20_000;
const FIRST_FRAME_MS = 50_000;
const TCP_RELAY_AFTER_MS = 12_000;
const CHECK_MS = 1_000;
const FIRST_FRAME_CHECK_MS = 250;
const NO_VIDEO_MS = 40_000;
const PICTURE_FRAMES = 30;
const LOWER_QUALITY_MS = 24 * 60 * 60 * 1000;
const LOWER_QUALITY = { bitrate: 3_000, fps: 30 };
const NO_KEY_FRAME_ERROR = "ConnectionTerminated with code -101";
const NOT_CONNECTED_ERRORS = ["Failed to establish the required WebRTC connection.", "Changing Peer State to failed"];

interface StreamWatchOptions {
  switchesEncoder: boolean;
  changesRoute: boolean;
}

export function remoteDesktopStreamWatchScript(
  serverId: string,
  { switchesEncoder, changesRoute }: StreamWatchOptions,
): string {
  const tooSlowLowered = sourceText("error.remote.streamTooSlowLowerQuality");
  const tooSlow = sourceText("error.remote.streamTooSlow");
  const noPictureText = sourceText("error.remote.noPictureSwitchEncoder");
  return `{
const QUALITY_KEY = ${JSON.stringify(`openbot-remote-quality:${serverId}`)};
const sessionId = /\\/sessions\\/([A-Za-z0-9-]+)\\/moonlight(?:\\/|$)/.exec(location.pathname)?.[1];
const phone = "__openbotRemote" in window;
const TCP_RELAY_KEY = "openbot-remote-tcp-relay:" + sessionId;
let tcpRelayOnly = false;
let encoderSentFrame = false;
try {
  const firstAttempt = sessionStorage.getItem(TCP_RELAY_KEY);
  tcpRelayOnly = firstAttempt !== null;
  encoderSentFrame = firstAttempt === "frame";
} catch {}
const needsOtherEncoder = () => ${switchesEncoder} && !started && !encoderSentFrame;
const tcpRelayServers = (config) =>
  (config?.iceServers ?? []).flatMap((server) => {
    const urls = [server.urls ?? []].flat().filter((url) => /^turns?:.*[?&]transport=tcp$/i.test(url));
    return urls.length ? [{ ...server, urls }] : [];
  });
let lowered = false;
if (!phone) {
  try {
    const until = Number(localStorage.getItem(QUALITY_KEY));
    lowered = until > Date.now();
    if (until && !lowered) localStorage.removeItem(QUALITY_KEY);
    const settings = JSON.parse(localStorage.getItem("mlSettings") || "{}");
    if (lowered) Object.assign(settings, ${JSON.stringify(LOWER_QUALITY)});
    else {
      delete settings.bitrate;
      delete settings.fps;
    }
    localStorage.setItem("mlSettings", JSON.stringify(settings));
  } catch {}
}
const nativeFetch = window.fetch.bind(window);
let moonlightFailed = false;
let noPictureReported = false;
let awaitsPicture = false;
let connectingSaved = Promise.resolve();
let transport;
window.fetch = (input, init) => {
  let followUp;
  try {
    const update = typeof input === "string" && input.endsWith("/viewer-state") ? JSON.parse(init?.body ?? "{}") : null;
    if (update?.state === "error") {
      moonlightFailed = true;
      awaitsPicture = false;
      const relayFailed = tcpRelayOnly && !wasConnected && ${JSON.stringify(NOT_CONNECTED_ERRORS)}.includes(update.message);
      const noPicture = needsOtherEncoder() && (noPictureReported || relayFailed || String(update.message ?? "").endsWith(${JSON.stringify(NO_KEY_FRAME_ERROR)}));
      if (noPicture) {
        for (const peer of peers) peer.close();
        followUp = () => report("error", ${JSON.stringify(noPictureText)}, true);
      } else if (relayFailed) followUp = () => report("error", tooSlowText());
    }
    if (update?.state === "connected" && !started) {
      awaitsPicture = true;
      transport = update.transport;
      tellParent(viewerState("connecting"));
      followUp = () => {
        if (awaitsPicture) connectingSaved = save(viewerState("connecting"));
      };
    }
  } catch {}
  const sent = nativeFetch(input, init);
  if (followUp) void sent.catch(() => {}).then(followUp);
  return sent;
};
const viewerState = (state, fields) => ({ source: "openbot-moonlight", type: "viewer-state", sessionId, state, ...fields });
const tellParent = (payload) => window.parent.postMessage(payload, "*");
const save = (payload) => nativeFetch("../viewer-state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).catch(() => {});
const report = (state, message, noPicture) => {
  awaitsPicture = false;
  const payload = viewerState(state, { ...(state === "connected" && transport ? { transport } : {}), ...(message ? { message } : {}), ...(noPicture ? { noPicture: true } : {}) });
  const saved = connectingSaved.then(() => save(payload));
  if (noPicture) {
    noPictureReported = true;
    void saved.then(() => tellParent(payload));
  } else tellParent(payload);
};
const tooSlowText = () => {
  if (phone || lowered) return ${JSON.stringify(tooSlow)};
  try {
    localStorage.setItem(QUALITY_KEY, String(Date.now() + ${LOWER_QUALITY_MS}));
    return ${JSON.stringify(tooSlowLowered)};
  } catch {
    return ${JSON.stringify(tooSlow)};
  }
};
const peers = new Set();
let timer = 0;
let frames = 0;
let progress = 0;
let started = false;
let stalled = false;
let stalledAt = 0;
let checking = false;
let wasConnected = false;
let connectedSince = 0;
let offersTcpRelay = false;
const connectOverTcpRelay = () => {
  try {
    sessionStorage.setItem(TCP_RELAY_KEY, started ? "frame" : "no-frame");
  } catch {
    return false;
  }
  clearInterval(timer);
  location.reload();
  return true;
};
const watchEvery = (ms) => {
  clearInterval(timer);
  timer = setInterval(() => void check(), ms);
};
const check = async () => {
  for (const peer of peers) if (peer.connectionState === "closed") peers.delete(peer);
  if (!peers.size) {
    clearInterval(timer);
    timer = 0;
    return;
  }
  if (checking) return;
  checking = true;
  let decoded = 0;
  let video = false;
  let connected = false;
  let received = 0;
  let lost = 0;
  for (const peer of peers) {
    if (peer.connectionState === "connected") connected = true;
    const stats = await peer.getStats().catch(() => null);
    stats?.forEach((entry) => {
      if (entry.type !== "inbound-rtp" || entry.kind !== "video") return;
      video = true;
      decoded += entry.framesDecoded ?? 0;
      received += entry.packetsReceived ?? 0;
      lost += entry.packetsLost ?? 0;
    });
  }
  checking = false;
  const now = Date.now();
  if (connected) wasConnected = true;
  if (decoded > frames && !started) {
    started = true;
    watchEvery(${CHECK_MS});
    if (awaitsPicture && !moonlightFailed) report("connected");
  }
  if (decoded > frames || (!video && (started || !(${switchesEncoder} || offersTcpRelay))) || !connected || document.visibilityState !== "visible") progress = now;
  if (!wasConnected || document.visibilityState !== "visible") connectedSince = now;
  frames = decoded;
  if (stalled) {
    stalledAt = Math.min(stalledAt, decoded);
    if (decoded - stalledAt >= ${PICTURE_FRAMES}) {
      stalled = false;
      report("connected");
    }
    return;
  }
  const losesVideo = !received || lost > received;
  if (${changesRoute} && !moonlightFailed && offersTcpRelay && !tcpRelayOnly && decoded < ${PICTURE_FRAMES} && losesVideo && now - connectedSince >= ${TCP_RELAY_AFTER_MS} && connectOverTcpRelay()) return;
  if (moonlightFailed || now - progress < (started ? ${STALL_MS} : (video ? ${FIRST_FRAME_MS} : ${NO_VIDEO_MS}) - (tcpRelayOnly ? ${TCP_RELAY_AFTER_MS} : 0))) return;
  stalled = true;
  stalledAt = decoded;
  const noPicture = needsOtherEncoder();
  const slowText = tooSlowText();
  report("error", noPicture ? ${JSON.stringify(noPictureText)} : slowText, noPicture);
};
if (sessionId && window.RTCPeerConnection) {
  const Native = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Native {
    constructor(config, ...rest) {
      const tcpRelays = tcpRelayServers(config);
      super(tcpRelayOnly && tcpRelays.length ? { ...config, iceServers: tcpRelays, iceTransportPolicy: "relay" } : config, ...rest);
      if (tcpRelays.length) offersTcpRelay = true;
      peers.add(this);
      progress = connectedSince = Date.now();
      if (!timer) watchEvery(started ? ${CHECK_MS} : ${FIRST_FRAME_CHECK_MS});
    }
  };
}
}
`;
}
