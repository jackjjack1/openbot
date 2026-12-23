import { existsSync } from "node:fs";
import { type AcpParams, type AcpPeer, type AcpRequest, logEntry, serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("2026.12.15-99da7c2\n");
  process.exit(0);
}

const MODEL = "grok-fake";
const MODELS = { availableModels: [{ modelId: MODEL, name: "Grok Fake" }], currentModelId: MODEL };
const CONFIG_OPTIONS = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: MODEL,
    options: [{ value: MODEL, name: "Grok Fake" }],
  },
];
const PLAN = "First I read the three lists, then I compare them with the saved state, and then I write the result.";
const STUB = "The briefing is already in this chat.";
const SCRIPTS: Record<string, readonly (string | null)[]> = {
  "STUB-CASE": [PLAN, null, "STUB-CASE report: one new threat, two advisories, all from today.", null, null, STUB],
  "PARTS-CASE": [
    "PARTS-CASE part one: a new loader spreads now.",
    null,
    PLAN,
    null,
    "PARTS-CASE part two: update the mail server.",
    null,
    STUB,
  ],
  "SHORT-CASE": [PLAN, null, "All 3 sites are up."],
  "LONG-CASE": ["I look.", null, "The full report comes after the last step, so nothing of it is hidden."],
  "QUIET-CASE": [PLAN, null, "[[no-update]]"],
  "BROKEN-CASE": ["BROKEN-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "SLOW-CASE": ["SLOW-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "STOP-CASE": ["STOP-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "THREAD-STOP-CASE": ["THREAD-STOP-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "CLOSE-CASE": ["CLOSE-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "ARCHIVE-CASE": ["ARCHIVE-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "DELETE-CASE": ["DELETE-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "RELOAD-CASE": ["RELOAD-CASE report: one new threat, two advisories, all from today.", null, STUB],
  "HANDOFF-CASE": ["HANDOFF-CASE report: one new threat, two advisories, all from today.", null, STUB],
};
const servers = new Map<string, NonNullable<AcpParams["mcpServers"]>>();
let sessions = 0;

async function loadOpenBotTools(sessionId: string): Promise<void> {
  for (const server of servers.get(sessionId) ?? []) {
    if (!server.url || !server.name.startsWith("openbot")) continue;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    for (const header of server.headers ?? []) headers[header.name] = header.value;
    const params = {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "fake-cursor", version: "1" },
    };
    for (const [id, method] of ["initialize", "tools/list"].entries()) {
      const body = JSON.stringify({ jsonrpc: "2.0", id, method, params: method === "initialize" ? params : {} });
      await (await fetch(server.url, { method: "POST", headers, body })).text();
    }
  }
}

function open(sessionId: string, request: AcpRequest, peer: AcpPeer): void {
  servers.set(sessionId, request.params.mcpServers ?? []);
  void loadOpenBotTools(sessionId).then(() =>
    peer.reply(request, { sessionId, models: MODELS, configOptions: CONFIG_OPTIONS }),
  );
}

function checkAnswer(prompt: string): string | null {
  const texts = [...prompt.matchAll(/<earlier-text number="(\d+)">\n([\s\S]*?)\n<\/earlier-text>/gu)];
  const reports = texts.filter(([, , text]) => / (?:report|part one|part two): /u.test(text ?? ""));
  if (prompt.includes("BROKEN-CASE")) return "I cannot answer this.";
  if (["SLOW-CASE", "STOP-CASE", "CLOSE-CASE", "ARCHIVE-CASE", "DELETE-CASE"].some((name) => prompt.includes(name)))
    return null;
  return JSON.stringify({
    lastAnswerHoldsResult: reports.length === 0,
    reportTexts: reports.map(([, number]) => Number(number)),
  });
}

async function waitForGo(name: string): Promise<void> {
  while (name === "RELOAD-CASE" && !existsSync(process.env.FAKE_GO ?? "")) await Bun.sleep(25);
}

function play(peer: AcpPeer, sessionId: string, script: readonly (string | null)[]): void {
  for (const [index, line] of script.entries()) {
    if (line !== null) {
      peer.say(sessionId, line);
      continue;
    }
    const toolCallId = `${sessionId}-${index}`;
    peer.update(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId,
      title: "Fetch a list",
      kind: "fetch",
      status: "in_progress",
    });
    peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId, status: "completed" });
  }
}

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    open(`cursor-${process.pid}-${sessions}`, request, peer);
  },
  "session/load": (request, peer) => open(request.params.sessionId ?? "", request, peer),
  "session/set_config_option": (request, peer) => peer.reply(request, { configOptions: CONFIG_OPTIONS }),
  "session/prompt": (request, peer) => {
    const sessionId = request.params.sessionId ?? "";
    const text = (request.params.prompt ?? []).map((block) => block.text ?? "").join("");
    if (text.includes("lastAnswerHoldsResult")) {
      const name = Object.keys(SCRIPTS).findLast((candidate) => text.includes(candidate)) ?? "unknown";
      const answer = checkAnswer(text);
      logEntry({ event: "check", name, answer });
      if (answer === null) return;
      void waitForGo(name).then(() => {
        peer.say(sessionId, answer);
        peer.reply(request, { stopReason: "end_turn" });
      });
      return;
    }
    const task = text.split("--- routine task ---").at(-1) ?? "";
    const script = Object.entries(SCRIPTS).find(([name]) => task.includes(name))?.[1] ?? ["Hello."];
    logEntry({
      event: "prompt",
      sessionId,
      tellsHidden: text.includes("Text that you write before a tool call is hidden"),
    });
    void loadOpenBotTools(sessionId).then(() => {
      play(peer, sessionId, script);
      peer.reply(request, { stopReason: "end_turn" });
    });
  },
});
