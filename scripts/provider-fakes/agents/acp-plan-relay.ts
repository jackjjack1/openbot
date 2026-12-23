import { type AcpParams, logEntry, serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write(`${process.env.FAKE_VERSION ?? "1.0.0"}\n`);
  process.exit(0);
}

async function connectMcpServers(servers: AcpParams["mcpServers"]): Promise<void> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "relay", version: "1.0.0" } },
  });
  for (const { url, headers = [] } of servers ?? []) {
    if (!url) continue;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...Object.fromEntries(headers.map(({ name, value }) => [name, value])),
      },
      body,
    });
    await response.text();
  }
}

let sessions = 0;
serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "relay", version: "1.0.0" },
      agentCapabilities: { loadSession: true },
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    const sessionId = `s-${process.pid}-${sessions}`;
    void connectMcpServers(request.params.mcpServers).then(() =>
      peer.reply(request, {
        sessionId,
        models: { availableModels: [{ modelId: "relay", name: "Relay" }], currentModelId: "relay" },
      }),
    );
  },
  "session/load": (request, peer) =>
    void connectMcpServers(request.params.mcpServers).then(() => peer.reply(request, {})),
  "session/prompt": (request, peer) => {
    const sessionId = request.params.sessionId;
    const text = (request.params.prompt ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join(" ");
    logEntry({ method: "session/prompt", text });
    if (text.includes("DISPATCH"))
      peer.update(sessionId, {
        sessionUpdate: "plan",
        entries: [{ content: "Wait for the webhook result", priority: "medium", status: "in_progress" }],
      });
    if (text.includes("ANSWER")) peer.say(sessionId, "Done.");
    peer.reply(request, { stopReason: "end_turn" });
  },
});
