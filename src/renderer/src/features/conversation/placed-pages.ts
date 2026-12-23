import {
  type ChatPageSource,
  keptPlacedChatPages,
  type PlacedChatPages,
  placedChatPages,
} from "@openbot/contracts/chat-page-links";
import type { AttachmentSummary } from "@openbot/contracts/ipc";
import type { AgentMessage } from "@openbot/ui/data";
import { replyTokens } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { createMemo } from "solid-js";
import { shownVisualReply } from "./chat-visual-url";
import { isTurnAnswer } from "./turn-steps";

export function createPlacedPages(
  rows: () => readonly AgentMessage[],
  loadPage: ((attachment: AttachmentSummary) => Promise<string>) | undefined,
) {
  const source = (message: AgentMessage): ChatPageSource => {
    const page = shownVisualReply(message, loadPage) !== null;
    const answer = !page && isTurnAnswer(message) && message.itemType !== "commentary";
    return { id: message.id, turnId: message.turnId, page, replyText: answer ? message.body : null };
  };
  return createMemo((previous: PlacedChatPages | undefined) =>
    keptPlacedChatPages(previous, placedChatPages(rows().map(source), replyTokens)),
  );
}
