import { resolve } from "node:path";
import { chromium } from "playwright-core";

const scenarios = [
  "direct",
  "early-candidate",
  "candidate-before-answer",
  "blocked",
  "rejected",
  "stalled",
  "answer-failed",
  "both-failed",
] as const;

interface DesktopConnection {
  scenario: (typeof scenarios)[number];
  signalUrl: string;
  host: string;
  client: string;
}

interface BridgeMessage {
  type: string;
  peerId: string;
  localFingerprint?: string;
  remoteFingerprint?: string;
  candidates?: number;
  data?: string;
}

async function connectDesktop({ scenario, signalUrl, host, client }: DesktopConnection) {
  const { port1, port2 } = new MessageChannel();
  const send = (payload: Record<string, string | boolean>) =>
    port1.postMessage({ ...payload, commandId: crypto.randomUUID() });
  const messages: BridgeMessage[] = [];
  const next = (type: string, peerId?: string) =>
    new Promise<BridgeMessage>((resolveMessage, reject) => {
      const timer = setTimeout(() => reject(new Error(`Missing desktop event ${type} for ${scenario}`)), 10_000);
      const check = () => {
        const match = messages.find((event) => event.type === type && (!peerId || event.peerId === peerId));
        if (!match) return;
        clearTimeout(timer);
        port1.removeEventListener("message", check);
        resolveMessage(match);
      };
      port1.addEventListener("message", check);
      check();
    });
  port1.onmessage = (event: MessageEvent<BridgeMessage>) => messages.push(event.data);
  window.postMessage("openbot-team-webrtc-port", "*", [port2]);
  await next("bridge-ready");
  const connect = (peer: string, token: string) =>
    send({
      type: "connect",
      peerId: peer,
      peer,
      signalUrl,
      token,
      iceTransportPolicy: scenario === "blocked" ? "relay" : "all",
    });
  connect("host", host);
  await next("signal-ready", "host");
  const reorder = scenario === "early-candidate" || scenario === "candidate-before-answer";
  const direct = scenario === "direct" || reorder;
  const sendCandidateFirst = (delay: "offer" | "answer") => {
    const sendFrame = WebSocket.prototype.send;
    const addCandidate: (this: RTCPeerConnection, candidate?: RTCIceCandidateInit | null) => Promise<void> =
      RTCPeerConnection.prototype.addIceCandidate;
    let early: string | undefined;
    let held: { socket: WebSocket; description: string } | undefined;
    WebSocket.prototype.send = function (data) {
      if (typeof data !== "string") return sendFrame.call(this, data);
      const frame = JSON.parse(data);
      if (frame.type === "hello") {
        delete frame.teamRelay;
        return sendFrame.call(this, JSON.stringify(frame));
      }
      if (frame.type === delay) {
        held = { socket: this, description: data };
        return;
      }
      sendFrame.call(this, data);
      if (frame.type === "ice-candidate" && held?.socket === this) {
        early = frame.candidate;
        WebSocket.prototype.send = sendFrame;
        sendFrame.call(this, held.description);
      }
    };
    return new Promise<void>((resolveApplied, reject) => {
      const timer = setTimeout(() => reject(new Error(`Missing ICE candidate before ${delay}.`)), 10_000);
      RTCPeerConnection.prototype.addIceCandidate = async function (candidate) {
        await addCandidate.call(this, candidate);
        if (!early || candidate?.candidate !== early) return;
        clearTimeout(timer);
        RTCPeerConnection.prototype.addIceCandidate = addCandidate;
        if (this.remoteDescription?.type !== delay || this.signalingState === "have-local-offer")
          reject(new Error(`The peer applied a candidate before its ${delay}.`));
        else resolveApplied();
      };
    });
  };
  const applied = reorder ? sendCandidateFirst(scenario === "early-candidate" ? "offer" : "answer") : undefined;
  if (scenario === "answer-failed")
    RTCPeerConnection.prototype.createAnswer = () => Promise.reject<never>(new Error("RTC answer failed"));
  if (scenario === "both-failed") {
    const sendFrame = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (new URL(this.url).pathname === "/v1/team-relay") this.close();
      else sendFrame.call(this, data);
    };
  }
  if (scenario === "rejected" || scenario === "both-failed")
    RTCPeerConnection.prototype.createOffer = () => Promise.reject<never>(new Error("RTC initialization failed"));
  if (scenario === "stalled") RTCPeerConnection.prototype.createOffer = () => new Promise<never>(() => {});
  connect("client", client);
  const incoming = await next("incoming-peer");
  if (scenario === "both-failed") {
    await next("peer-disconnected", "client");
    if (messages.some((event) => event.type === "peer-connected")) throw new Error("A failed relay connected.");
    return "The client detected failure of both paths";
  }
  const [caller] = await Promise.all([next("peer-connected", "client"), applied]);
  if (direct && messages.some((event) => event.type === "peer-error"))
    throw new Error(`The desktop reported a connection error during ${scenario}.`);
  if (caller.localFingerprint?.startsWith("team-relay-v1:") !== !direct)
    throw new Error("The client chose the wrong connection.");
  send({ type: "send", peerId: "client", channel: "rpc", data: "first" });
  const receiver = await next("peer-connected", incoming.peerId);
  if (
    !caller.remoteFingerprint ||
    caller.localFingerprint !== receiver.remoteFingerprint ||
    caller.remoteFingerprint !== receiver.localFingerprint
  )
    throw new Error("The peers used different keys.");
  if ((await next("data", incoming.peerId)).data !== "first") throw new Error("The RPC changed.");
  send({ type: "send", peerId: incoming.peerId, channel: "events", data: "response" });
  if ((await next("data", "client")).data !== "response") throw new Error("The event changed.");
  if (scenario === "candidate-before-answer") {
    const checkRemoteCandidates = () => {
      if (
        !messages.some((event) => event.type === "remote-candidates" && event.peerId === "client" && event.candidates)
      )
        throw new Error("The client did not report the early host candidate.");
    };
    checkRemoteCandidates();
    messages.length = 0;
    const restarted = sendCandidateFirst("answer");
    send({ type: "restart-ice", peerId: "client" });
    await restarted;
    send({ type: "send", peerId: "client", channel: "rpc", data: "after restart" });
    if ((await next("data", incoming.peerId)).data !== "after restart")
      throw new Error("The ICE restart lost the RPC.");
    checkRemoteCandidates();
    if (messages.some((event) => event.type === "peer-error" || event.type === "peer-disconnected"))
      throw new Error("The ICE restart broke the connection.");
  }
  if (scenario === "stalled") {
    messages.length = 0;
    window.dispatchEvent(new Event("online"));
    await next("signal-ready", "client");
    send({ type: "send", peerId: "client", channel: "rpc", data: "after refresh" });
    if ((await next("data", incoming.peerId)).data !== "after refresh") throw new Error("The relay did not recover.");
  }
  send({ type: "set-private-network", peerId: "host", privateNetwork: true });
  await next("peer-disconnected", incoming.peerId);
  send({ type: "disconnect", peerId: "client" });
  send({ type: "disconnect", peerId: "host" });
  return `${scenario} WebRTC used ${direct ? "direct channels" : "the WebSocket relay"}`;
}

export async function checkDesktopRelay(signalUrl: string, tickets: () => Promise<{ host: string; client: string }>) {
  const build = await Bun.build({
    entrypoints: [resolve(import.meta.dirname, "../src/renderer/src/features/team/team-webrtc.ts")],
    target: "browser",
    format: "iife",
  });
  const bundle = build.outputs[0];
  if (!build.success || !bundle) throw new Error("The desktop bridge did not build.");
  const content = await bundle.text();
  const browser = await chromium.launch({ channel: "chrome" });
  const results: string[] = [];
  try {
    for (const scenario of scenarios) {
      const page = await browser.newPage();
      const health = new URL("/health/ready", signalUrl);
      health.protocol = "http:";
      await page.goto(health.href);
      await page.addScriptTag({ content });
      results.push(await page.evaluate(connectDesktop, { scenario, signalUrl, ...(await tickets()) }));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return results.join(", ");
}
