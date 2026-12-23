import { type PlacedChatPages, placedChatPages } from "@openbot/contracts/chat-page-links";
import { parseFinishedChatMarkdown } from "./chat-markdown-parser";
import type { ChatMessage } from "./chat-messages";
import type { TurnStepsSummary } from "./turn-thinking";

export function placedPagesOf(messages: readonly ChatMessage[]): PlacedChatPages {
  return placedChatPages(
    messages.flatMap((message) => {
      if (message.kind !== "message" || message.author !== "agent") return [];
      const page = message.visual !== undefined;
      return [
        {
          id: message.id,
          turnId: message.turnId,
          page,
          replyText: page || message.progress ? null : message.body,
        },
      ];
    }),
    (text) => parseFinishedChatMarkdown(text, true, true),
  );
}

export function summariesOnReplies(
  summaries: ReadonlyMap<string, TurnStepsSummary> | undefined,
  placed: PlacedChatPages,
): ReadonlyMap<string, TurnStepsSummary> | undefined {
  if (!summaries || placed.replyByPage.size === 0) return summaries;
  return new Map([...summaries].map(([rowId, summary]) => [placed.replyByPage.get(rowId) ?? rowId, summary]));
}
