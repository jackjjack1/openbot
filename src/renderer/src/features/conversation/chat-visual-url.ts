import { CHAT_VISUAL_PAGE_LIMIT, chatVisualReply, isChatVisualMimeType } from "@openbot/contracts/chat-visual";
import type { AttachmentSummary } from "@openbot/contracts/ipc";
import type { AgentMessage } from "@openbot/ui/data";

export function chatVisualPageUrl(previewUrl: string | null | undefined): string | undefined {
  if (!previewUrl) return undefined;
  const local = /^openbot-attachment:\/\/file\/([^/?#]+)$/.exec(previewUrl);
  if (local) return `openbot-visual://file/${local[1]}`;
  const remote = /^openbot-remote-attachment:\/\/([^/?#]+)\/([^/?#]+)$/.exec(previewUrl);
  if (remote) return `openbot-remote-visual://${remote[1]}/${remote[2]}`;
  return undefined;
}

export function htmlAttachmentPageUrl(
  attachment: { mimeType: string; previewUrl: string | null } | null | undefined,
): string | undefined {
  return attachment && isChatVisualMimeType(attachment.mimeType) ? chatVisualPageUrl(attachment.previewUrl) : undefined;
}

export function htmlFilePageHtml(
  attachment: { mimeType: string } | null | undefined,
  preview: { mimeType: string; bytes: Uint8Array | null } | null | undefined,
): string | undefined {
  if (!preview?.bytes || preview.bytes.byteLength > CHAT_VISUAL_PAGE_LIMIT) return undefined;
  if (attachment && !isChatVisualMimeType(attachment.mimeType)) return undefined;
  if (!isChatVisualMimeType(preview.mimeType)) return undefined;
  return new TextDecoder().decode(preview.bytes);
}

export interface ChatVisualPage {
  attachment: AttachmentSummary;
  height?: number;
}

export function shownVisualReply(
  message: AgentMessage,
  loadPage: ((attachment: AttachmentSummary) => Promise<string>) | undefined,
): ChatVisualPage | null {
  const visual = chatVisualReply(message);
  return visual && (chatVisualPageUrl(visual.attachment.previewUrl) || loadPage) ? visual : null;
}
