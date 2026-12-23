import { type AcpPeer, type AcpRequest, logEntry, serveFakeAcpAgent } from "../acp-agent";

const MODEL = "grok-fake";
const CLOSE_MS = 40;
const CONFIG = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: MODEL,
    options: [{ value: MODEL, name: "Grok Fake" }],
  },
];
const SETUP = {
  models: { availableModels: [{ modelId: MODEL, name: "Grok Fake" }], currentModelId: MODEL },
  configOptions: CONFIG,
};
const neverCloses = process.env.FAKE_NEVER_CLOSES === "1";
const state = new Map<string, "open" | "closing">();
let count = 0;

const sessionOf = (request: AcpRequest) => request.params.sessionId ?? "";
const after = (action: () => void) => setTimeout(action, 10);
const connectMcp = async (request: AcpRequest) => {
  for (const server of request.params.mcpServers ?? []) {
    if (!server.url || server.name !== "slow") continue;
    const response = await fetch(server.url, {
      method: "POST",
      headers: {
        ...Object.fromEntries((server.headers ?? []).map((header) => [header.name, header.value])),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "grok", version: "1" } },
      }),
    });
    await response.text();
    logEntry({ event: "mcp", ok: response.ok });
  }
};
const notLoaded = (sessionId: string) => ({
  code: -32602,
  message: "Invalid params",
  data: `unknown session id: session ${sessionId} is not loaded in this process; call session/load or session/resume first`,
});
const setModel = (request: AcpRequest, peer: AcpPeer) => {
  const sessionId = sessionOf(request);
  logEntry({ event: "model", sessionId });
  if (!state.has(sessionId)) return peer.fail(request, notLoaded(sessionId));
  after(() => {
    if (state.get(sessionId) === "open") return peer.reply(request, { configOptions: CONFIG });
    peer.fail(request, { code: -32603, message: "Internal error", data: "failed to set session model" });
  });
};

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "grok", version: "1.0.116" },
      agentCapabilities: { loadSession: true, sessionCapabilities: { list: {}, resume: {}, close: {} } },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    count += 1;
    const sessionId = `grok-${process.pid}-${count}`;
    state.set(sessionId, "open");
    void connectMcp(request).then(() => peer.reply(request, { sessionId, ...SETUP }));
  },
  "session/close": (request, peer) => {
    const sessionId = sessionOf(request);
    logEntry({ event: "close", sessionId });
    if (neverCloses) return;
    state.set(sessionId, "closing");
    setTimeout(() => {
      state.delete(sessionId);
      logEntry({ event: "closed", sessionId });
      peer.reply(request, {});
    }, CLOSE_MS);
  },
  "session/resume": (request, peer) => {
    const sessionId = sessionOf(request);
    logEntry({ event: "resume", sessionId });
    if (state.get(sessionId) === "closing")
      return peer.fail(request, { code: -32602, message: "Invalid params", data: "session load was superseded" });
    state.set(sessionId, "open");
    after(() => peer.reply(request, SETUP));
  },
  "session/set_model": setModel,
  "session/set_config_option": setModel,
  "session/prompt": (request, peer) => {
    const sessionId = sessionOf(request);
    logEntry({ event: "prompt", sessionId });
    if (state.get(sessionId) !== "open") return peer.fail(request, notLoaded(sessionId));
    after(() => {
      peer.say(sessionId, "grok ok");
      peer.reply(request, { stopReason: "end_turn" });
    });
  },
});
