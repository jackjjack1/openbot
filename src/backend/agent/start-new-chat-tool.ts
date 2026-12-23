import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { z } from "zod";
import type { DynamicToolCallParams } from "../protocol";
import { type OpenBotToolResponse, openBotToolFailure, openBotToolResult } from "./routine-tools";
import { unknownAgentMessage } from "./unknown-agent";

export const startNewChatToolSchema = z.object({
  agentId: z.string().trim().min(1).max(INPUT_LIMITS.identifier).optional(),
});

export type NewChatStart = "started" | "waiting" | "failed";

type NewChatCaller = "own-chat" | "own-routine-run" | "elsewhere";

export interface StartNewChatToolOptions {
  senderAgentId: string;
  caller: NewChatCaller;
  reachableAgents: readonly AgentSummary[];
  allowed(agent: AgentSummary): boolean;
  requestOwn(): void;
  startFor(agentId: string): Effect.Effect<NewChatStart>;
}

export const handleStartNewChatTool = Effect.fn("StartNewChatTool.handle")(function* (
  params: DynamicToolCallParams,
  options: StartNewChatToolOptions,
) {
  const { agentId } = startNewChatToolSchema.parse(params.arguments ?? {}, { reportInput: true });
  const targetId = agentId ?? options.senderAgentId;
  const target = options.reachableAgents.find((agent) => agent.id === targetId);
  if (targetId !== options.senderAgentId) {
    if (!target) return openBotToolFailure(unknownAgentMessage(targetId, options.reachableAgents));
    return yield* startTeammateNewChat(target, options);
  }
  if (!target || !options.allowed(target))
    return openBotToolFailure(
      "The user has not allowed you to start a new chat. Ask the user to allow it in your settings, or to start a new chat there.",
    );
  if (options.caller === "elsewhere")
    return openBotToolFailure(
      "You can start a new chat only from your own chat or a run of your own routine, not from another thread, a task or a channel.",
    );
  options.requestOwn();
  if (options.caller === "own-routine-run")
    return openBotToolResult({
      status: "requested",
      note: "The new chat starts in your own chat after this routine run ends, when that chat has no turn, background work or queued message. A queued message that runs there first ends the request. This routine keeps its thread. Finish your answer now.",
    });
  return openBotToolResult({
    status: "requested",
    note: "The new chat starts when this turn ends, your background subagents and commands finish, and your queue is empty. A queued message that runs first ends the request. When only routine runs wait and no background work runs, the new chat starts before them; otherwise a routine run also ends the request. Finish your answer now.",
  });
});

const startTeammateNewChat = Effect.fn("StartNewChatTool.teammate")(function* (
  target: AgentSummary,
  options: StartNewChatToolOptions,
): Effect.fn.Return<OpenBotToolResponse> {
  const name = JSON.stringify(target.name);
  if (!options.allowed(target))
    return openBotToolFailure(
      `${name} does not allow other agents to start a new chat for it. Ask the user to turn on "Agent starts new chats" in its settings, or to start a new chat there.`,
    );
  const outcome = yield* options.startFor(target.id);
  if (outcome === "failed") return openBotToolFailure(`OpenBot could not start a new chat for ${name}. Tell the user.`);
  if (outcome === "started")
    return openBotToolResult({
      status: "started",
      agentId: target.id,
      note: `${name} has a new chat now. It keeps its profile, files, memory and routines, but not the earlier messages: make the next message self-contained.`,
    });
  return openBotToolResult({
    status: "waiting",
    agentId: target.id,
    note: `${name} is busy. Its new chat starts when its turn and background work end, before your queued messages to it. A queued message from another sender that runs first ends the request; then call this tool again when it is free.`,
  });
});
