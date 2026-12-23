import { logEntry, serveFakeAcpAgent } from "../acp-agent";

const EMPTY_REPLY =
  "scripted didn't produce a reply this time, even after retries. Send `continue` to try again, or switch models with /model.";
const NOTICES: Readonly<Record<string, string>> = {
  NOTICE: `⚠️ No reply: ${EMPTY_REPLY}`,
  GERMAN:
    "⚠️ Keine Antwort: scripted hat diesmal auch nach mehreren Versuchen keine Antwort erzeugt. Senden Sie `continue`, um es erneut zu versuchen, oder wechseln Sie das Modell mit /model.",
  PREFIXLESS: `⚠️ ${EMPTY_REPLY}`,
};
const PARTIAL_ANSWER = "The release notes";
const REFUSAL =
  "Local rejected your API key, so the model can't be reached. Run `hermes setup` in a terminal.\n\nProvider said: HTTP 403: Access denied.";
const LEGACY_REPLIES = new Map([
  ["DENIED", REFUSAL],
  ["LIMIT", "Local rate-limited every one of 3 attempts — retry later.\n\nProvider said: HTTP 429: Capacity reached."],
  [
    "BUSY",
    "Local returned a server error on all 3 attempts — retry later.\n\nProvider said: HTTP 503: test-secret-value",
  ],
  [
    "BILLING",
    "Billing or credits exhausted: HTTP 402: No credit.\n\nLocal reported that billing, credits, or account entitlement is exhausted for scripted.\nAdd credits or update billing with that provider, then retry.\nYou can switch providers temporarily with /model <model> --provider <provider>.",
  ],
  ["QUOTED", `This is an example.\n\n${REFUSAL}`],
  ["FOLLOWUP", `${REFUSAL}\n\nIt works now.`],
  ["WITH_USAGE", REFUSAL],
  ["OTHER", "Here is the recorded request.\n\nProvider said: HTTP 403: Access denied."],
]);
const REPORTS = new Map([
  ["THROTTLED", "Local rate-limited every one of 3 attempts — retry later.\n\nProvider said: Capacity reached."],
  ["TIMED", "Local didn't respond in time on any of 3 attempts — retry later.\n\nProvider said: No response."],
  [
    "FILTERED",
    "Local's safety filter refused this request, so the model didn't answer.\n\nProvider said: Request declined.",
  ],
  [
    "LARGE",
    "This conversation (including attachments) has grown too large to send to Local, and Hermes couldn't shrink it enough automatically.",
  ],
  ["PRIOR", "Earlier text about a rate limit is not a failure report."],
  ["PLAN", "ChatGPT plan sharing limit reached."],
  [
    "PARTIAL_FAILURE",
    "I checked one service.\n\nThe other request failed.\n\nProvider said: Error code: 503 - Service busy.",
  ],
]);

const BUDGET_NOTICE =
  "No response was returned because static system messages and tool definitions exceed this model's context budget.";
const CHECK_NOTICE =
  "That content did not pass our automated check. Try asking again - a small rephrase usually helps.";
const NO_WORK_REPLIES = new Map([
  ["BUDGET", BUDGET_NOTICE],
  ["CHECK", CHECK_NOTICE],
  ["CHECK_USAGE", CHECK_NOTICE],
  ["BUDGET_QUOTED", `The provider said: "${BUDGET_NOTICE}" I used a smaller prompt and the brief is ready.`],
  ["TEXT_ONLY", "Reminder: the weekly report is due today."],
]);
const BLOCK_ANSWER = "The answer is 42.";
const CODE_BLOCK = "💭 **Reasoning:**\n```\nweigh it\n```";
const BLOCK_REPLIES: Readonly<Record<string, readonly string[]>> = {
  STREAMED: ["The answer ", "is 42.", `\n\n${CODE_BLOCK}\n\n${BLOCK_ANSWER}`],
  SINGLE: [BLOCK_ANSWER, `\n\n💭 **推理：**\n\`\`\`\nweigh it\n\`\`\`\n\n${BLOCK_ANSWER}`],
  UNSTREAMED: [
    `\n\n💭 **Raisonnement :**\n\`\`\`\nline 1\n\n\\\`\\\`\\\`js\nlet x = 1\n\\\`\\\`\\\`\n_... (3 more lines)_\n\`\`\`\n\n${BLOCK_ANSWER}`,
  ],
  QUOTE: [BLOCK_ANSWER, `\n\n> 💭 **Reasoning:**\n> weigh it\n>\n> again\n\n${BLOCK_ANSWER}`],
  SUBTEXT: [`-# 💭 Reasoning\n-# weigh it\n-#\n-# again\n\n${BLOCK_ANSWER}`],
  THOUGHT: ["The answer ", "is 42.", `\n\n${CODE_BLOCK}\n\n${BLOCK_ANSWER}`],
  NEW_TEXT: ["Checked.", `\n\n${CODE_BLOCK}\n\nSomething else.`],
  NOT_BLOCK: ["💭 **Idea:** cache the result.\n\nThen reuse it."],
  INDENTED: ["    bun", " install", "\n\n    bun install"],
  BLOCK_INDENTED: ["    bun install", `\n\n${CODE_BLOCK}\n\n    bun install`],
};

let sessions = 0;
serveFakeAcpAgent(
  {
    initialize: (request, peer) =>
      peer.reply(request, {
        protocolVersion: 1,
        agentInfo: { name: "hermes", version: "0.23.3" },
        agentCapabilities: { loadSession: true },
      }),
    "session/new": (request, peer) => {
      sessions += 1;
      peer.reply(request, {
        sessionId: `s-${process.pid}-${sessions}`,
        models: { availableModels: [{ modelId: "scripted", name: "Scripted" }], currentModelId: "scripted" },
      });
    },
    "session/prompt": (request, peer) => {
      const sessionId = request.params.sessionId;
      const words = (request.params.prompt ?? [])
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join(" ")
        .split(/\s+/u);
      const legacy = words.find((word) => word.startsWith("LEGACY:"))?.slice(7);
      if (legacy) {
        const reply = LEGACY_REPLIES.get(legacy);
        if (reply) peer.say(sessionId, reply);
        const usage = legacy === "WITH_USAGE" ? { inputTokens: 10, outputTokens: 5, totalTokens: 15 } : undefined;
        peer.reply(request, { stopReason: "end_turn", usage });
        return;
      }
      const noWork = words.find((word) => word.startsWith("NOWORK:"))?.slice(7);
      if (noWork) {
        const reply = NO_WORK_REPLIES.get(noWork);
        if (noWork === "BUDGET_RESENT") {
          const messageId = `m-${Date.now()}`;
          for (const text of [BUDGET_NOTICE.slice(0, 20), BUDGET_NOTICE.slice(20, 60), BUDGET_NOTICE.slice(60)])
            peer.update(sessionId, {
              sessionUpdate: "agent_message_chunk",
              messageId,
              content: { type: "text", text },
            });
          peer.update(sessionId, {
            sessionUpdate: "agent_message_chunk",
            messageId,
            content: { type: "text", text: BUDGET_NOTICE },
          });
        }
        if (reply) peer.say(sessionId, reply);
        const usage = noWork === "CHECK_USAGE" ? { inputTokens: 10, outputTokens: 5, totalTokens: 15 } : undefined;
        peer.reply(request, { stopReason: "end_turn", usage });
        return;
      }
      const block = words.find((word) => word.startsWith("BLOCK:"))?.slice(6);
      if (block === "NOTICE") {
        peer.say(sessionId, `\n\n${CODE_BLOCK}\n\n${NOTICES.NOTICE}`);
        peer.reply(request, { stopReason: "end_turn" });
        return;
      }
      if (block) {
        if (block === "THOUGHT")
          peer.update(sessionId, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "weigh it" } });
        const messageId = `m-${block}-${Date.now()}`;
        for (const text of BLOCK_REPLIES[block] ?? [])
          peer.update(sessionId, { sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text } });
        peer.reply(request, { stopReason: "end_turn" });
        return;
      }
      const failure = words.find((word) => word.startsWith("FAIL:"))?.slice(5);
      if (failure) {
        const reply = REPORTS.get(failure);
        if (reply) peer.say(sessionId, reply);
        const data = {
          details: failure === "GATEWAY" ? "Gateway disconnected during request" : "admitted_turn_failed",
          ...(reply ? {} : { failure_reason: failure }),
          ...(failure === "SECRET"
            ? { message: "Local refused the request.\n\nProvider said: HTTP 403 test-secret-value" }
            : {}),
        };
        peer.fail(request, { code: -32603, message: "Internal error", data });
        return;
      }
      if (words.includes("TOOL")) {
        const toolCallId = `call-${Date.now()}`;
        peer.update(sessionId, {
          sessionUpdate: "tool_call",
          toolCallId,
          title: "send_message",
          kind: "other",
          status: "in_progress",
        });
        peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId, status: "completed" });
      }
      if (words.includes("PARTIAL")) {
        peer.say(sessionId, PARTIAL_ANSWER);
        peer.say(sessionId, `\n\n${NOTICES.NOTICE}`);
      }
      const notice = words.map((word) => NOTICES[word]).find(Boolean);
      if (notice) peer.say(sessionId, notice);
      if (words.includes("ANSWER")) peer.say(sessionId, "Done.");
      peer.reply(request, { stopReason: "end_turn" });
    },
  },
  { onRequest: (request) => logEntry({ method: request.method }) },
);
