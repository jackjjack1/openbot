import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { type AcpRequest, logEntry, serveFakeAcpAgent } from "../acp-agent";

const COMMAND = "Start-Process node -ArgumentList server.js -RedirectStandardOutput server.log";
const MODELS = { availableModels: [{ modelId: "auto", name: "auto" }], currentModelId: "auto" };
const progressMs = Number(process.env.FAKE_PROGRESS_MS ?? 0);
const progressGapMs = Number(process.env.FAKE_PROGRESS_GAP_MS ?? 0);
let sessions = 0;
let steps = 0;

function promptText(request: AcpRequest): string {
  return (request.params.prompt ?? [])
    .map((block) => block.text ?? "")
    .join("")
    .replace(/^[\s\S]*<\/openbot-developer-instructions>/u, "")
    .trim();
}

function openCommand(toolCallId: string): SessionUpdate {
  return {
    sessionUpdate: "tool_call",
    toolCallId,
    title: `Running: ${COMMAND}`,
    kind: "execute",
    status: "in_progress",
    rawInput: { command: COMMAND },
  };
}

const SUBAGENT_MARKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "subagent v2": { toolName: "subagent" },
  "subagent v3": { kind: "agent-subtask", agentSubtaskId: "subtask-1" },
};

function openSubagent(toolCallId: string, mark: Readonly<Record<string, string>>): SessionUpdate {
  return {
    sessionUpdate: "tool_call",
    toolCallId,
    title: "Spawning agent crew",
    rawInput: { mode: "blocking", task: "Review the page", stages: [{ name: "review", role: "kiro_default" }] },
    _meta: { kiro: mark },
  };
}

function commandOutput(toolCallId: string, text: string): SessionUpdate {
  return {
    sessionUpdate: "tool_call_update",
    toolCallId,
    content: [{ type: "content", content: { type: "text", text } }],
  };
}

serveFakeAcpAgent(
  {
    initialize: (request, peer) =>
      peer.reply(request, {
        protocolVersion: 1,
        agentInfo: { name: "Kiro CLI Agent", version: "2.27.1" },
        agentCapabilities: { loadSession: true },
        authMethods: [],
      }),
    "session/new": (request, peer) => {
      sessions += 1;
      peer.reply(request, { sessionId: `kiro-${process.pid}-${sessions}`, models: MODELS });
    },
    "session/load": (request, peer) => peer.reply(request, { models: MODELS }),
    "session/prompt": async (request, peer) => {
      const sessionId = request.params.sessionId ?? "";
      const mode = promptText(request);
      steps += 1;
      const toolCallId = `shell-${steps}`;
      const finish = (text: string) => {
        peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId, status: "completed" });
        peer.say(sessionId, text);
        peer.reply(request, { stopReason: "end_turn" });
      };
      if (mode === "hang") {
        peer.update(sessionId, openCommand(toolCallId));
        return;
      }
      if (mode === "progress") {
        peer.update(sessionId, openCommand(toolCallId));
        const printing = setInterval(
          () => peer.update(sessionId, commandOutput(toolCallId, "still building")),
          progressGapMs,
        );
        setTimeout(() => {
          clearInterval(printing);
          finish("progress done");
        }, progressMs);
        return;
      }
      const subagentMark = SUBAGENT_MARKS[mode.replace(" then hang", "")];
      if (subagentMark) {
        const child = `child-${toolCallId}`;
        peer.update(sessionId, openSubagent(toolCallId, subagentMark));
        peer.notify("_kiro.dev/subagent/list_update", { subagents: [{ sessionId: child, sessionName: "review" }] });
        const working = setInterval(
          () => peer.update(child, commandOutput("child-shell", "still reviewing")),
          progressGapMs,
        );
        setTimeout(() => {
          clearInterval(working);
          if (!mode.endsWith("then hang")) {
            finish("subagent done");
            return;
          }
          peer.update(sessionId, { sessionUpdate: "tool_call_update", toolCallId, status: "completed" });
          peer.update(sessionId, openCommand(`${toolCallId}-command`));
        }, progressMs);
        return;
      }
      if (mode === "approval") {
        peer.update(sessionId, openCommand(toolCallId));
        await peer.ask("session/request_permission", {
          sessionId,
          toolCall: { toolCallId, title: `Running: ${COMMAND}`, kind: "execute", rawInput: { command: COMMAND } },
          options: [
            { optionId: "allow_once", kind: "allow_once", name: "Yes" },
            { optionId: "reject_once", kind: "reject_once", name: "No" },
          ],
        });
        finish("approval done");
        return;
      }
      peer.say(sessionId, "ok");
      peer.reply(request, { stopReason: "end_turn" });
    },
  },
  {
    onNotification: (method, params) => {
      if (method === "session/cancel") logEntry({ event: "cancel", sessionId: params.sessionId });
    },
  },
);
