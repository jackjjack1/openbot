import { existsSync } from "node:fs";
import { join } from "node:path";
import { type AcpRequest, logEntry, serveFakeAcpAgent } from "../acp-agent";

const MODELS = { availableModels: [{ modelId: "fake", name: "Fake" }], currentModelId: "fake" };
const PLAN_CHOICES = [
  {
    label: "Yes, auto-accept edits",
    description: "Exit plan mode and implement with accept edits (no permission prompts)",
  },
  { label: "Cancel", description: "Stay in plan mode" },
];
const PERMISSION_OPTIONS = [
  { optionId: "allow_once", kind: "allow_once", name: "Allow once" },
  { optionId: "reject_once", kind: "reject_once", name: "Reject" },
];
let sessions = 0;
let checks = 0;

function promptText(request: AcpRequest): string {
  return (
    (request.params.prompt ?? [])
      .map((block) => block.text ?? "")
      .join("")
      .replace(/^[\s\S]*<\/openbot-developer-instructions>/u, "")
      .trim()
      .split("\n")
      .at(-1)
      ?.trim() ?? ""
  );
}

function resultText(outcome: string) {
  if (outcome === "option_0") return "Plan approved — exited plan mode, now in auto-accept mode.";
  if (outcome === "allow_once") return "Permission granted.";
  if (outcome === "reject_once") return "Permission refused.";
  return "Plan not approved — staying in plan mode.";
}

async function waitForFlag(name: string): Promise<void> {
  const flag = join(process.env.FAKE_FLAGS ?? "", name);
  while (!existsSync(flag)) await new Promise((settle) => setTimeout(settle, 20));
}

function outcomeOf(reply: unknown): string {
  if (typeof reply !== "object" || reply === null) return "none";
  if ("error" in reply) return "error";
  const outcome = "outcome" in reply ? reply.outcome : null;
  if (typeof outcome !== "object" || outcome === null) return "none";
  return "optionId" in outcome && typeof outcome.optionId === "string" ? outcome.optionId : "cancelled";
}

function planQuestion(sessionId: string, toolCallId: string) {
  return {
    sessionId,
    toolCall: {
      toolCallId,
      title: "Exit Plan: Exit plan mode and begin implementation?",
      kind: "other",
      status: "pending",
      rawInput: {
        question: "Exit plan mode and begin implementation?",
        options: PLAN_CHOICES.map((choice) => choice.label),
      },
    },
    options: PLAN_CHOICES.map((choice, index) => ({
      optionId: `option_${index}`,
      name: `${choice.label}: ${choice.description}`,
      kind: "allow_once",
    })),
  };
}

const MANY_CHOICES = ["Red", "Green", "Blue", "Green", "Green (2)", "White"];

function manyChoices(sessionId: string, toolCallId: string) {
  return {
    sessionId,
    toolCall: {
      toolCallId,
      title: "Colors: Which color do you want?",
      kind: "other",
      status: "pending",
      rawInput: { question: "Which color do you want?", options: MANY_CHOICES },
    },
    options: MANY_CHOICES.map((name, index) => ({ optionId: `option_${index}`, name, kind: "allow_once" })),
  };
}

function unnamedChoices(sessionId: string, toolCallId: string) {
  return {
    sessionId,
    toolCall: { toolCallId, title: "Read a file", kind: "read", status: "pending", rawInput: { path: "notes.md" } },
    options: [
      { optionId: "once", kind: "allow_once", name: "Allow" },
      { optionId: "session", kind: "allow_once", name: "Allow for this session" },
    ],
  };
}

function requestFor(mode: string, sessionId: string, toolCallId: string) {
  if (mode === "permission") return toolPermission(sessionId, toolCallId);
  if (mode === "many choices") return manyChoices(sessionId, toolCallId);
  if (mode === "no question") return unnamedChoices(sessionId, toolCallId);
  return planQuestion(sessionId, toolCallId);
}

function toolPermission(sessionId: string, toolCallId: string) {
  return {
    sessionId,
    toolCall: { toolCallId, title: "Fetch a page", kind: "other", status: "pending", rawInput: {} },
    options: PERMISSION_OPTIONS,
  };
}

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "command-code", version: "1.100.1" },
      agentCapabilities: { loadSession: true },
      authMethods: [],
    }),
  "session/new": (request, peer) => {
    sessions += 1;
    peer.reply(request, { sessionId: `cmd-${process.pid}-${sessions}`, models: MODELS });
  },
  "session/prompt": async (request, peer) => {
    const sessionId = request.params.sessionId ?? "";
    const mode = promptText(request);
    checks += 1;
    const toolCallId = `question-check-${checks}`;
    const requestId = `question-${checks}`;
    const answer = peer.ask("session/request_permission", requestFor(mode, sessionId, toolCallId), requestId);
    logEntry({ event: "asked", text: mode, sessionId });
    if (mode === "provider cancel") {
      await waitForFlag(mode);
      peer.notify("$/cancel_request", { requestId });
    }
    const outcome = outcomeOf(await answer);
    logEntry({ event: "outcome", text: mode, outcome });
    peer.say(sessionId, resultText(outcome));
    peer.reply(request, { stopReason: "end_turn" });
  },
});
