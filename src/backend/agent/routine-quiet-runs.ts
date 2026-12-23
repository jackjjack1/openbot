import type { AgentProviderRef } from "@openbot/contracts/agent-providers";
import { isNarrationItemId, showsNarration } from "@openbot/contracts/conversation-narration";
import {
  CONVERSATION_PLAN_ITEM_TYPE,
  CONVERSATION_SUBAGENTS_ITEM_TYPE,
  type ConversationMessage,
  type ConversationSnapshot,
  type ConversationTurnTrace,
  type QueueDelivery,
  ROUTINE_QUIET_ANSWER_ITEM_TYPE,
  type RoutineRun,
  routineQuietStepsItemId,
  isTeammateRequest as teammateRequest,
} from "@openbot/contracts/ipc";
import { piOpenBotToolName } from "../pi-mcp-names";
import { bridgedToolName, getString, type ThreadItem } from "../protocol";

export const ROUTINE_NO_UPDATE_MARKER = "[[no-update]]";

const HERMES_SILENT_MARKER = "[silent]";

const NO_RESPONSE_REQUESTED = "no response requested";

const FILLER_ANSWERS = new Set([
  "empty",
  "no output",
  "no reply",
  "no_reply",
  "no response",
  NO_RESPONSE_REQUESTED,
  "no text",
]);

const NO_UPDATE_LOOKALIKE_PHRASES = ["no update", "no updates", "routine no update", "silent", "no reply"];

const NO_UPDATE_LOOKALIKE_MAX_LENGTH = 32;

const BRACKETS_ONLY = /^[\s[\](){}<>`]+$/;

const MARKER_OPENER = /^[[({<`]/;

const JOINED_WORDS = /\p{L}[_-]\p{L}/u;

const LOOKALIKE_EDGES = /^[\s[\](){}<>`*_.:!-]+|[\s[\](){}<>`*_.:!-]+$/g;

export const ROUTINE_NO_UPDATE_TOOL = "routine_no_update";

export const ROUTINE_REPORT_FAILURE_TOOL = "routine_report_failure";

export const QUIET_TURN_EMPTY_ANSWER_METHOD = "openbot/quiet-turn-empty-answer";

export function isNoUpdateToolCall(item: ThreadItem): boolean {
  if (bridgedToolName(item) === `openbot.${ROUTINE_NO_UPDATE_TOOL}`) return true;
  if (item.type === "toolCall") return getString(item, "name") === `mcp__openbot__${ROUTINE_NO_UPDATE_TOOL}`;
  if (item.type !== "dynamicToolCall" && item.type !== "mcpToolCall") return false;
  const tool = getString(item, "tool");
  return (piOpenBotToolName(tool) ?? tool) === ROUTINE_NO_UPDATE_TOOL;
}

export function quietRoutineRun(run: Pick<RoutineRun, "kind" | "source">): boolean {
  return run.kind === "scheduled" || run.source === "script" || run.source === "webhook";
}

export type FollowsUpOwnAnswer = (delivery: QueueDelivery) => boolean;

export function quietTeammateDelivery(delivery: QueueDelivery, followsUpOwnAnswer: FollowsUpOwnAnswer): boolean {
  return (
    delivery.sender.kind === "agent" &&
    delivery.sender.agentId !== delivery.recipientAgentId &&
    delivery.expectsReply === false &&
    (!delivery.replyToMessageId || followsUpOwnAnswer(delivery))
  );
}

export function answeredRequestId(delivery: QueueDelivery): string | null {
  return delivery.sender.kind === "agent" && delivery.expectsReply === false && delivery.replyToMessageId
    ? delivery.replyToMessageId
    : null;
}

export { teammateRequest };

export function quietTeammateTurnDelivery(
  delivery: QueueDelivery,
  answered: (delivery: QueueDelivery) => boolean,
  followsUpOwnAnswer: FollowsUpOwnAnswer,
): boolean {
  return quietTeammateDelivery(delivery, followsUpOwnAnswer) || (teammateRequest(delivery) && answered(delivery));
}

export function isNoUpdateAnswer(text: string): boolean {
  const answer = text.trim();
  return answer === ROUTINE_NO_UPDATE_MARKER || answer.toLowerCase() === HERMES_SILENT_MARKER;
}

function fillerPhrase(text: string): string {
  return text
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function isFillerAnswer(text: string): boolean {
  return FILLER_ANSWERS.has(fillerPhrase(text));
}

export function isNoResponseRequestedAnswer(text: string): boolean {
  return fillerPhrase(text) === NO_RESPONSE_REQUESTED;
}

export function teammateUpdate(delivery: QueueDelivery): boolean {
  return (
    delivery.sender.kind === "agent" &&
    delivery.sender.agentId !== delivery.recipientAgentId &&
    delivery.expectsReply === false
  );
}

export function isRoutineNoUpdateLookalike(text: string): boolean {
  const answer = text.trim();
  if (answer === "" || answer.length > NO_UPDATE_LOOKALIKE_MAX_LENGTH) return false;
  if (BRACKETS_ONLY.test(answer)) return true;
  const markerShaped = MARKER_OPENER.test(answer) || JOINED_WORDS.test(answer);
  return markerShaped && NO_UPDATE_LOOKALIKE_PHRASES.includes(lookalikePhrase(answer));
}

export function mayBecomeRoutineNoUpdateLookalike(text: string): boolean {
  const answer = text.trim();
  if (!MARKER_OPENER.test(answer) || answer.length > NO_UPDATE_LOOKALIKE_MAX_LENGTH) return false;
  const phrase = lookalikePhrase(answer);
  return BRACKETS_ONLY.test(answer) || NO_UPDATE_LOOKALIKE_PHRASES.some((lookalike) => lookalike.startsWith(phrase));
}

function lookalikePhrase(answer: string): string {
  return answer
    .replace(LOOKALIKE_EDGES, "")
    .replace(/[\s_-]+/g, " ")
    .toLowerCase();
}

export function mayBecomeNoUpdateAnswer(text: string): boolean {
  const answer = text.trim();
  return ROUTINE_NO_UPDATE_MARKER.startsWith(answer) || HERMES_SILENT_MARKER.startsWith(answer.toLowerCase());
}

export function settleQuietRoutineTurn(
  snapshot: ConversationSnapshot,
  turnId: string,
  noUpdateCalled: boolean,
  provider: AgentProviderRef | undefined,
  routineRun = false,
): boolean {
  const own = (message: ConversationMessage) => message.turnId === turnId && message.author === "assistant";
  let quietSignal = noUpdateCalled;
  let reported = false;
  const markers = new Set<ConversationMessage>();
  for (const message of snapshot.messages) {
    if (!own(message) || isWorkNote(message)) continue;
    if (isTextAnswer(message)) {
      if (noUpdateCalled || isNoUpdateAnswer(message.text)) {
        markers.add(message);
        quietSignal = true;
        continue;
      }
      if (routineRun && isRoutineNoUpdateLookalike(message.text)) {
        quietSignal = true;
        continue;
      }
    }
    if (carriesContent(message)) reported = true;
  }
  if (!quietSignal) return false;

  const narration = quietNarration(provider);
  let kept = 0;
  for (const message of snapshot.messages) {
    if (!reported && own(message)) {
      if (keptQuietAnswer(message) || narration(message)) {
        snapshot.messages[kept++] = { ...message, itemType: ROUTINE_QUIET_ANSWER_ITEM_TYPE };
      }
    } else if (!markers.has(message)) {
      snapshot.messages[kept++] = message;
    }
  }
  snapshot.messages.length = kept;
  return !reported;
}

export function quietRunStepsMessage(
  turnId: string,
  trace: ConversationTurnTrace,
  noUpdateSteps: ReadonlySet<string> = new Set(),
): ConversationMessage | null {
  if (!trace.steps.some((step) => step.kind === "tool" && step.text?.trim() && !noUpdateSteps.has(step.id)))
    return null;
  return {
    id: routineQuietStepsItemId(turnId),
    turnId,
    author: "assistant",
    itemType: "commentary",
    text: "",
    createdAt: trace.startedAt,
    status: "completed",
  };
}

export function quietNarration(provider: AgentProviderRef | undefined): (message: ConversationMessage) => boolean {
  const shown = new Set<string>();
  return (message) =>
    message.author === "assistant" &&
    message.itemType === "commentary" &&
    isNarrationItemId(message.id, provider) &&
    !isNoUpdateAnswer(message.text) &&
    showsNarration(message.text, shown);
}

export function settleQuietChannelTurn(snapshot: ConversationSnapshot, turnId: string): boolean {
  const answers = new Set(
    snapshot.messages.filter(
      (message) => message.author === "assistant" && message.turnId === turnId && !isWorkNote(message),
    ),
  );
  if ([...answers].some((message) => !isTextAnswer(message))) return false;
  for (const [index, message] of snapshot.messages.entries()) {
    if (answers.has(message)) snapshot.messages[index] = { ...message, itemType: ROUTINE_QUIET_ANSWER_ITEM_TYPE };
  }
  return true;
}

export function isNoUpdateMarkerText(message: ConversationMessage): boolean {
  if (message.author !== "assistant" || !isTextAnswer(message)) return false;
  const text = message.text.trim();
  return message.status === "streaming" ? text !== "" && mayBecomeNoUpdateAnswer(text) : isNoUpdateAnswer(text);
}

export function dropNoUpdateAnswers(snapshot: ConversationSnapshot, turnId: string): boolean {
  const ownAnswer = (message: ConversationMessage) => message.author === "assistant" && message.turnId === turnId;
  const before = snapshot.messages.length;
  for (let index = snapshot.messages.length - 1; index >= 0; index -= 1) {
    const message = snapshot.messages[index];
    if (message && ownAnswer(message) && isTextAnswer(message) && isNoUpdateAnswer(message.text))
      snapshot.messages.splice(index, 1);
  }
  return (
    snapshot.messages.length < before &&
    !snapshot.messages.some((message) => ownAnswer(message) && !isWorkNote(message) && carriesContent(message))
  );
}

export function writesNoAnswer(snapshot: ConversationSnapshot, turnId: string): boolean {
  return snapshot.messages.every(
    (message) =>
      message.author !== "assistant" ||
      message.turnId !== turnId ||
      isWorkNote(message) ||
      (isTextAnswer(message) && !keptQuietAnswer(message)),
  );
}

export function keptQuietAnswer(message: ConversationMessage): boolean {
  return isTextAnswer(message) && message.text.trim() !== "" && !isNoUpdateAnswer(message.text);
}

function hasNonTextContent(message: ConversationMessage): boolean {
  const { itemType, attachments, imageGeneration, videoGeneration } = message;
  return itemType === "question_prompt" || Boolean(attachments?.length || imageGeneration || videoGeneration);
}

export function isTextAnswer(message: ConversationMessage): boolean {
  return !(isWorkNote(message) || hasNonTextContent(message));
}

function isWorkNote({ itemType }: ConversationMessage): boolean {
  switch (itemType) {
    case "commentary":
    case CONVERSATION_PLAN_ITEM_TYPE:
    case CONVERSATION_SUBAGENTS_ITEM_TYPE:
      return true;
    default:
      return false;
  }
}

function carriesContent(message: ConversationMessage): boolean {
  return hasNonTextContent(message) || message.text.trim().length > 0;
}
