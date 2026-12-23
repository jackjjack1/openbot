import { type AcpParams, logEntry, serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("2.3.0\n");
  process.exit(0);
}

const MODELS = {
  availableModels: [{ modelId: "opencode/fake-free", name: "Fake Free" }],
  currentModelId: "opencode/fake-free",
};
const servers = new Map<string, NonNullable<AcpParams["mcpServers"]>>();
let sessions = 0;

interface McpParams {
  name?: string;
  arguments?: { name: string; arguments: { tabId: string } };
  protocolVersion?: string;
  capabilities?: Record<string, never>;
  clientInfo?: { name: string; version: string };
}

async function takeover(sessionId: string): Promise<string> {
  const server = (servers.get(sessionId) ?? []).find((entry) => entry.name === "openbot");
  if (!server?.url) return "no openbot server";
  const url = server.url;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  for (const header of server.headers ?? []) headers[header.name] = header.value;
  const send = async (id: number, method: string, params: McpParams) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return (await fetch(url, { method: "POST", headers, body })).text();
  };
  await send(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fake-opencode", version: "1" },
  });
  return send(2, "tools/call", {
    name: "tool_call",
    arguments: { name: "openbot_browser.request_takeover", arguments: { tabId: "tab-1" } },
  });
}

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "OpenCode", version: "2.3.0" },
      agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    const sessionId = `ses-${process.pid}-${sessions}`;
    servers.set(sessionId, request.params.mcpServers ?? []);
    peer.reply(request, { sessionId, models: MODELS });
  },
  "session/load": (request, peer) => {
    servers.set(request.params.sessionId ?? "", request.params.mcpServers ?? []);
    peer.reply(request, { models: MODELS });
  },
  "session/prompt": (request, peer) => {
    const sessionId = request.params.sessionId ?? "";
    const text = (request.params.prompt ?? []).map((block) => block.text ?? "").join("");
    const finish = () => {
      peer.say(sessionId, "Done");
      peer.reply(request, { stopReason: "end_turn" });
    };
    if (!text.includes("ask-takeover")) return finish();
    void takeover(sessionId).then((answer) => {
      logEntry({ event: "takeover", answer });
      finish();
    });
  },
});
