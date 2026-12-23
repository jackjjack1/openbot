import { type DashboardPageParser, dashboardPageBlocks } from "@openbot/contracts/dashboard-page-document";
import { markdownInlinePlainText } from "@openbot/contracts/markdown-preview-text";
import { parseFinishedChatMarkdown } from "@/features/chat/model/chat-markdown-parser";

export const DASHBOARD_PAGE_PARSER: DashboardPageParser = {
  blocks: (markdown) => dashboardPageBlocks(parseFinishedChatMarkdown(markdown)),
  plainText: markdownInlinePlainText,
};
