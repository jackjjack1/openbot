import { existsSync, readFileSync } from "node:fs";
import {
  type AcpHandler,
  type AcpParams,
  type AcpPeer,
  type AcpRequest,
  logEntry,
  serveFakeAcpAgent,
} from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("1.6.0\n");
  process.exit(0);
}

const MODELS = { availableModels: [{ modelId: "gemini-fake", name: "Gemini Fake" }], currentModelId: "gemini-fake" };
const servers = new Map<string, NonNullable<AcpParams["mcpServers"]>>();
let sessions = 0;

function promptText(request: AcpRequest): string {
  return (request.params.prompt ?? [])
    .map((block) => block.text ?? "")
    .join("")
    .replace(/^[\s\S]*<\/openbot-developer-instructions>/u, "")
    .trim();
}

async function mcpRequest(
  server: NonNullable<AcpParams["mcpServers"]>[number],
  method: string,
  id: number,
  call: { name?: string; arguments?: { recipientAgentIds: string[]; text: string } } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  for (const header of server.headers ?? []) headers[header.name] = header.value;
  const params =
    method === "initialize"
      ? { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-agy", version: "1" } }
      : call;
  const response = await fetch(server.url ?? "", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  return response.text();
}

async function listOpenBotTools(sessionId: string): Promise<void> {
  for (const server of servers.get(sessionId) ?? []) {
    if (server.type !== "http" || !server.name.startsWith("openbot")) continue;
    await mcpRequest(server, "initialize", 1);
    await mcpRequest(server, "tools/list", 2);
  }
}

async function sendToTeammate(sessionId: string, recipient: string, text: string): Promise<void> {
  for (const server of servers.get(sessionId) ?? []) {
    if (server.type !== "http" || !server.name.startsWith("openbot")) continue;
    const answer = await mcpRequest(server, "tools/call", 3, {
      name: "send_message",
      arguments: { recipientAgentIds: [recipient], text },
    });
    logEntry({ event: "sent", sessionId, text: answer });
  }
}

function wokeBefore(): boolean {
  const log = process.env.FAKE_LOG ?? "";
  return existsSync(log) && readFileSync(log, "utf8").includes('"event":"working-after-wake"');
}

function open(sessionId: string, request: AcpRequest, peer: Parameters<AcpHandler>[1]): void {
  servers.set(sessionId, request.params.mcpServers ?? []);
  void listOpenBotTools(sessionId).then(() =>
    peer.reply(request, { ...(request.method === "session/new" ? { sessionId } : {}), models: MODELS }),
  );
}

function step(peer: AcpPeer, sessionId: string, id: string): void {
  peer.update(sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: id,
    title: `read ${id}`,
    kind: "read",
    status: "in_progress",
  });
  peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: id, status: "completed" });
}

function think(peer: AcpPeer, sessionId: string): void {
  peer.update(sessionId, {
    sessionUpdate: "agent_thought_chunk",
    content: { type: "text", text: "Reading the result." },
  });
}

function endResponse(peer: AcpPeer, sessionId: string): void {
  peer.update(sessionId, { sessionUpdate: "usage_update", used: 100, size: 1000 });
}

function playWake(peer: AcpPeer, sessionId: string, shape: string): void {
  const command = `${shape}-command`;
  const thinks = shape.endsWith("-THOUGHT");
  const endCommand = () =>
    peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: command, status: "completed" });
  endResponse(peer, sessionId);
  peer.update(sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: command,
    status: "in_progress",
    ...(shape.startsWith("SCHEDULE-WAKE")
      ? { title: "Run schedule", kind: "other", rawInput: { DurationSeconds: 5, Prompt: "Timer ended." } }
      : { title: "sleep 8", kind: "execute", rawInput: { CommandLine: "sleep 8", WaitMsBeforeAsync: 0 } }),
  });
  if (shape.startsWith("EARLY-WAKE")) {
    if (thinks) think(peer, sessionId);
    endCommand();
  }
  if (shape.startsWith("NOTE-WAKE")) {
    peer.say(sessionId, "I check the last file now.");
    endResponse(peer, sessionId);
    step(peer, sessionId, `${shape}-1`);
  }
  peer.say(sessionId, "The report is ready: ");
  if (shape.startsWith("MIDREPLY-WAKE")) endCommand();
  peer.say(sessionId, "3 files changed.");
  endResponse(peer, sessionId);
  if (!/^(?:TIMER|MIDREPLY|EARLY)-WAKE/u.test(shape)) endCommand();
  if (thinks) think(peer, sessionId);
  if (shape.endsWith("-WAKE-RETRIED-NOTE")) {
    peer.say(sessionId, "I check the last fi");
    endResponse(peer, sessionId);
    peer.say(sessionId, "\n\nI check the last file now.");
  }
  if (shape.endsWith("-WAKE-NOTE")) peer.say(sessionId, "I check the last file now.");
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-2`);
  peer.say(sessionId, shape.startsWith("BLANK-WAKE") ? "\n\n" : "The command also ended.");
  endResponse(peer, sessionId);
  if (shape.startsWith("TIMER-WAKE")) endCommand();
}

function playRetry(peer: AcpPeer, sessionId: string, shape: string): void {
  const command = `${shape}-command`;
  const runsCommand = shape.startsWith("COMMAND-");
  endResponse(peer, sessionId);
  if (runsCommand)
    peer.update(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId: command,
      title: "sleep 8",
      kind: "execute",
      status: "in_progress",
      rawInput: { CommandLine: "sleep 8" },
    });
  peer.say(sessionId, "I check the last fi");
  endResponse(peer, sessionId);
  if (shape.startsWith("COMMAND-TWICE")) {
    peer.say(sessionId, "\n\nI check the last file n");
    endResponse(peer, sessionId);
  }
  peer.say(sessionId, "\n\nI check the last file now.");
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-1`);
  if (runsCommand)
    peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: command, status: "completed" });
  peer.say(sessionId, "All 4 files are correct.");
  endResponse(peer, sessionId);
}

async function playInlineRetry(peer: AcpPeer, sessionId: string, shape: string): Promise<void> {
  const command = { toolCallId: `${shape}-command`, title: "ls", kind: "execute" } as const;
  endResponse(peer, sessionId);
  peer.update(sessionId, {
    sessionUpdate: "tool_call",
    ...command,
    status: "in_progress",
    rawInput: { CommandLine: "ls", WaitMsBeforeAsync: 5_000 },
  });
  if (shape.startsWith("SLOW-")) await new Promise((done) => setTimeout(done, 1_200));
  peer.update(sessionId, { sessionUpdate: "tool_call_update", ...command, status: "completed" });
  peer.say(sessionId, "I check the last file now.");
  endResponse(peer, sessionId);
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-1`);
  peer.say(sessionId, "All 4 files are correct.");
  endResponse(peer, sessionId);
}

async function playWaitText(peer: AcpPeer, sessionId: string, shape: string): Promise<void> {
  const command = `${shape}-command`;
  endResponse(peer, sessionId);
  peer.update(sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: command,
    title: "sleep 8",
    kind: "execute",
    status: "in_progress",
    rawInput: { CommandLine: "sleep 8" },
  });
  peer.say(sessionId, "I report back when the tests end.");
  endResponse(peer, sessionId);
  peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: command, status: "completed" });
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-1`);
  if (shape.endsWith("-HANG")) {
    logEntry({ event: "working-after-wake", sessionId });
    await new Promise(() => {});
  }
  await new Promise((done) => setTimeout(done, 20));
  peer.say(sessionId, "The report is ready: 3 files changed.");
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-2`);
  if (shape.endsWith("-BLANK")) peer.say(sessionId, "\n\n");
  endResponse(peer, sessionId);
}

function runCommand(peer: AcpPeer, sessionId: string, id: string): void {
  peer.update(sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: id,
    title: "sleep 8",
    kind: "execute",
    status: "in_progress",
    rawInput: { CommandLine: "sleep 8", WaitMsBeforeAsync: 0 },
  });
}

async function playOwnTurn(peer: AcpPeer, sessionId: string, shape: string): Promise<void> {
  await new Promise((done) => setTimeout(done, 1_500));
  const endCommand = (id: string) =>
    peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: id, status: "completed" });
  endCommand(`${shape}-command-1`);
  peer.say(sessionId, "The report is ready: 3 files changed.");
  endResponse(peer, sessionId);
  endCommand(`${shape}-command-2`);
  endResponse(peer, sessionId);
  step(peer, sessionId, `${shape}-1`);
  peer.say(sessionId, "The command also ended.");
  endResponse(peer, sessionId);
}

async function playShape(peer: AcpPeer, sessionId: string, shape: string): Promise<void> {
  const request = /SEND-TO (\S+) (\S+)/u.exec(shape);
  if (request?.[1] && request[2]) {
    await sendToTeammate(sessionId, request[1], request[2]);
    peer.say(sessionId, "I asked the teammate.");
    return;
  }
  if (shape === "OWN-TURN") {
    endResponse(peer, sessionId);
    runCommand(peer, sessionId, `${shape}-command-1`);
    runCommand(peer, sessionId, `${shape}-command-2`);
    peer.say(sessionId, "Two commands run.");
    endResponse(peer, sessionId);
    void playOwnTurn(peer, sessionId, shape);
    return;
  }
  if (shape.includes("WAIT-TEXT-WAKE-HANG") && wokeBefore()) {
    peer.say(sessionId, "The report is ready: 3 files changed.");
    return;
  }
  if (shape.startsWith("WAIT-TEXT-WAKE")) {
    await playWaitText(peer, sessionId, shape);
    return;
  }
  if (shape.endsWith("INLINE-RETRIED-NOTE")) {
    await playInlineRetry(peer, sessionId, shape);
    return;
  }
  if (shape.includes("-WAKE")) {
    playWake(peer, sessionId, shape);
    return;
  }
  if (shape.endsWith("RETRIED-NOTE")) {
    playRetry(peer, sessionId, shape);
    return;
  }
  peer.update(sessionId, {
    sessionUpdate: "agent_thought_chunk",
    content: { type: "text", text: "Planning the steps." },
  });
  step(peer, sessionId, `${shape}-1`);
  step(peer, sessionId, `${shape}-2`);
  if (shape === "REPLY-THEN-STEP") {
    peer.say(sessionId, "The report is ready: 3 files changed.");
    step(peer, sessionId, `${shape}-3`);
  } else if (shape === "NOTE-THEN-REPLY") {
    peer.say(sessionId, "I check the last file now.");
    step(peer, sessionId, `${shape}-3`);
    peer.say(sessionId, "All 4 files are correct.");
  }
}

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "Antigravity ACP Server", version: "1.6.0" },
      agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, list: {} } },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    open(`agy-${process.pid}-${sessions}`, request, peer);
  },
  "session/list": (request, peer) => peer.reply(request, { sessions: [] }),
  "session/resume": (request, peer) => open(request.params.sessionId ?? "", request, peer),
  "session/load": (request, peer) => open(request.params.sessionId ?? "", request, peer),
  "session/prompt": (request, peer) => {
    const sessionId = request.params.sessionId ?? "";
    const text = promptText(request);
    const shape = text.split("--- collaborator message ---").at(-1)?.trim() ?? text;
    logEntry({ event: "prompt", sessionId, text });
    void listOpenBotTools(sessionId).then(async () => {
      await playShape(peer, sessionId, shape);
      peer.reply(request, { stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } });
    });
  },
});
