import { type AcpHandler, type AcpParams, type AcpRequest, logEntry, serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("1.6.2\n");
  process.exit(0);
}

const models = (process.env.FAKE_MODELS ?? "").split(",");
const current = new Map<string, string>();
let sessions = 0;

const ANSWERS = [
  { kind: "finish-check", marker: "OpenBot finish check", answer: { verdict: "done" } },
  { kind: "memory-review", marker: "You keep the long-term memory of the agent", answer: { operations: [] } },
  { kind: "thread-title", marker: "OpenBot thread title", answer: { title: "Garden notes" } },
];

async function listOpenBotTools(servers: NonNullable<AcpParams["mcpServers"]>): Promise<void> {
  const initialize = {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fake-agy", version: "1" },
  };
  for (const server of servers) {
    if (server.type !== "http" || !server.name.startsWith("openbot")) continue;
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...Object.fromEntries((server.headers ?? []).map(({ name, value }) => [name, value])),
    };
    for (const [id, method] of ["initialize", "tools/list"].entries()) {
      const params = method === "initialize" ? initialize : {};
      const body = JSON.stringify({ jsonrpc: "2.0", id: id + 1, method, params });
      await (await fetch(server.url ?? "", { method: "POST", headers, body })).text();
    }
  }
}

function open(sessionId: string, request: AcpRequest, peer: Parameters<AcpHandler>[1]): void {
  const currentModelId = current.get(sessionId) ?? models[0] ?? "";
  current.set(sessionId, currentModelId);
  void listOpenBotTools(request.params.mcpServers ?? []).then(() =>
    peer.reply(request, {
      ...(request.method === "session/new" ? { sessionId } : {}),
      models: { availableModels: models.map((modelId) => ({ modelId, name: modelId })), currentModelId },
    }),
  );
}

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "Antigravity ACP Server", version: "1.6.2" },
      agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    open(`agy-${process.pid}-${sessions}`, request, peer);
  },
  "session/resume": (request, peer) => open(request.params.sessionId ?? "", request, peer),
  "session/load": (request, peer) => open(request.params.sessionId ?? "", request, peer),
  "session/set_model": (request, peer) => {
    current.set(request.params.sessionId ?? "", request.params.modelId ?? "");
    peer.reply(request, {});
  },
  "session/prompt": (request, peer) => {
    const sessionId = request.params.sessionId ?? "";
    const text = (request.params.prompt ?? []).map((block) => block.text ?? "").join("");
    const side = ANSWERS.find(({ marker }) => text.includes(marker));
    logEntry({ event: "prompt", kind: side?.kind ?? "chat", model: current.get(sessionId) ?? null });
    if (side) peer.say(sessionId, JSON.stringify(side.answer));
    else if (!text.includes("notes.txt")) peer.say(sessionId, "Hello.");
    else {
      const step = { toolCallId: `step-${sessionId}-${request.id}`, title: "read notes.txt", kind: "read" } as const;
      peer.update(sessionId, { sessionUpdate: "tool_call", ...step, status: "in_progress" });
      peer.update(sessionId, { sessionUpdate: "tool_call_update", ...step, status: "completed" });
      peer.say(sessionId, "The file has 3 lines.");
    }
    peer.reply(request, {
      stopReason: "end_turn",
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
  },
});
