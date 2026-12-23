import { chatTagReferences, withCurrentAgentNames } from "@openbot/contracts/chat-tag-references";
import {
  type AgentSummary,
  type ConversationMessage,
  isAgentAnswer,
  withDashboardPageLinkTitles,
} from "@openbot/contracts/ipc";
import { type AgentStore, previewText } from "../agent-store";
import type { ConversationRuntime } from "./conversation-runtime";
import { agentNamesById, requestPreview } from "./delivery-content";
import { isNoUpdateAnswer } from "./routine-quiet-runs";

const PREVIEW_SOURCE_MESSAGES = 50;
const SAVED_NAMES: ReadonlyMap<string, string> = new Map();

export function isPreviewMessage(message: ConversationMessage): boolean {
  if (message.author === "user") return message.source !== "routine" && !message.itemType;
  return message.status === "completed" && isAgentAnswer(message) && !isNoUpdateAnswer(message.text);
}

export function messagePreview(message: ConversationMessage, names: ReadonlyMap<string, string>): string {
  return message.author === "user"
    ? requestPreview(message.text, message.attachments ?? [], names)
    : withDashboardPageLinkTitles(withCurrentAgentNames(message.text, (agentId) => names.get(agentId)));
}

export function refreshRenamedAgentPreviews(
  store: AgentStore,
  conversation: ConversationRuntime,
  renamed: Pick<AgentSummary, "id" | "name">,
): void {
  const agents = store.list();
  const names = agentNamesById(agents);
  const previousNames = new Map(names).set(renamed.id, renamed.name);
  for (const { id, preview, threadId } of agents) {
    if (!preview.includes("@")) continue;
    const madePreview = (message: ConversationMessage) =>
      isPreviewMessage(message) &&
      mentionsAgent(message.text, renamed.id) &&
      [previousNames, SAVED_NAMES].some((shown) => previewText(messagePreview(message, shown)) === preview);
    const loaded = conversation.loadedSnapshot(id);
    const source =
      (loaded?.threadId === threadId ? loaded?.messages.findLast(madePreview) : undefined) ??
      recentMessage(store, id, threadId, madePreview);
    if (source) store.stagePreview(id, messagePreview(source, names))?.();
  }
}

function recentMessage(
  store: AgentStore,
  agentId: string,
  threadId: string | null,
  matches: (message: ConversationMessage) => boolean,
): ConversationMessage | undefined {
  let read = 0;
  const message = store.database.findLastConversationMessage(
    agentId,
    threadId,
    (candidate) => ++read >= PREVIEW_SOURCE_MESSAGES || matches(candidate),
  );
  return message && matches(message) ? message : undefined;
}

function mentionsAgent(text: string, agentId: string): boolean {
  return chatTagReferences(text).some(({ kind, id }) => kind === "agent" && id === agentId);
}
