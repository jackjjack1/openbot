import type { Token, Tokens } from "marked";

const PAGE_LINK_SCHEME = "chat-page:";
const PAGE_MESSAGE_ID_PREFIX = "visual-reply:";
const PAGE_LINK = /\[((?:\\.|[^\]\\\n])*)\]\(chat-page:([\da-f]{32})\)/gu;
const PAGE_HREF = /^chat-page:([\da-f]{32})$/u;

export interface ChatPageToken extends Tokens.Generic {
  type: "chatPage";
  raw: string;
  messageId: string;
  fallback: Token;
}

export interface ChatPageSource {
  id: string;
  turnId: string | undefined;
  page: boolean;
  replyText: string | null;
}

export interface PlacedChatPages {
  replyByPage: ReadonlyMap<string, string>;
  pagesByReply: ReadonlyMap<string, ReadonlySet<string>>;
}

export const NO_PLACED_CHAT_PAGES: PlacedChatPages = { replyByPage: new Map(), pagesByReply: new Map() };

export function chatPageLink(title: string, messageId: string): string {
  const label = title.replace(/\s+/gu, " ").replace(/[\\[\]]/gu, "\\$&");
  return `[${label}](${PAGE_LINK_SCHEME}${messageId.slice(PAGE_MESSAGE_ID_PREFIX.length)})`;
}

export function withChatPageTitles(text: string): string {
  return text.replace(PAGE_LINK, (_link, label: string) => label.replace(/\\([\\[\]])/gu, "$1"));
}

export function withChatPageLinks(text: string, movedMessageId: (messageId: string) => string): string {
  return text.replace(
    PAGE_LINK,
    (_link, label: string, id: string) =>
      `[${label}](${PAGE_LINK_SCHEME}${movedMessageId(`${PAGE_MESSAGE_ID_PREFIX}${id}`).slice(PAGE_MESSAGE_ID_PREFIX.length)})`,
  );
}

function linkedPage(token: Token): string | null {
  if (token.type !== "link" || !("href" in token) || typeof token.href !== "string") return null;
  const id = PAGE_HREF.exec(token.href)?.[1];
  return id === undefined ? null : `${PAGE_MESSAGE_ID_PREFIX}${id}`;
}

function childTokens(token: Token): Token[] {
  return token.type === "paragraph" && "tokens" in token && Array.isArray(token.tokens) ? token.tokens : [];
}

function rawOf(tokens: readonly Token[]): string {
  return tokens.map((token) => token.raw).join("");
}

function paragraph(tokens: Token[]): Tokens.Paragraph {
  const raw = rawOf(tokens);
  return { type: "paragraph", raw, text: raw, tokens };
}

function inlineLines(tokens: readonly Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const token of tokens) {
    lines.at(-1)?.push(token);
    if (token.type === "br") lines.push([]);
  }
  return lines.filter((line) => line.length > 0);
}

function pageOfLine(line: readonly Token[]): string | null {
  const shown = line.filter((token) => token.type !== "br" && token.raw.trim() !== "");
  const only = shown.length === 1 ? shown[0] : undefined;
  return only ? linkedPage(only) : null;
}

function withoutLastBreak(line: Token[]): Token[] {
  return line.at(-1)?.type === "br" ? line.slice(0, -1) : line;
}

const paragraphBlocks = new WeakMap<Token, readonly Token[]>();

function pageBlocks(token: Token): readonly Token[] {
  const known = paragraphBlocks.get(token);
  if (known) return known;
  const lines = inlineLines(childTokens(token));
  if (!lines.some((line) => pageOfLine(line) !== null)) return [token];
  const blocks: Token[] = [];
  let text: Token[] = [];
  const endText = () => {
    if (text.length > 0) blocks.push({ ...paragraph(withoutLastBreak(text)), raw: rawOf(text) });
    text = [];
  };
  for (const line of lines) {
    const messageId = pageOfLine(line);
    if (messageId === null) {
      text.push(...line);
      continue;
    }
    endText();
    const page: ChatPageToken = {
      type: "chatPage",
      raw: rawOf(line),
      messageId,
      fallback: { ...paragraph(withoutLastBreak(line)), raw: rawOf(line) },
    };
    blocks.push(page);
  }
  endText();
  const last = blocks.at(-1);
  const rest = token.raw.slice(rawOf(blocks).length);
  if (last && rest) blocks[blocks.length - 1] = { ...last, raw: last.raw + rest };
  paragraphBlocks.set(token, blocks);
  return blocks;
}

export function isChatPageToken(token: Token): token is ChatPageToken {
  return token.type === "chatPage";
}

export function splitChatPages(tokens: Token[], placed: ReadonlySet<string> | undefined): Token[] {
  if (!placed?.size) return tokens;
  const drawn = new Set<string>();
  return tokens.flatMap(pageBlocks).map((block) => {
    if (!isChatPageToken(block)) return block;
    if (!placed.has(block.messageId) || drawn.has(block.messageId)) return block.fallback;
    drawn.add(block.messageId);
    return block;
  });
}

export function placedChatPages(sources: readonly ChatPageSource[], lex: (text: string) => Token[]): PlacedChatPages {
  const turnByPage = new Map(sources.flatMap(({ id, turnId, page }) => (page ? [[id, turnId] as const] : [])));
  if (turnByPage.size === 0) return NO_PLACED_CHAT_PAGES;
  const replyByPage = new Map<string, string>();
  const pagesByReply = new Map<string, ReadonlySet<string>>();
  for (const { id, turnId, replyText } of sources) {
    if (!replyText?.includes(PAGE_LINK_SCHEME)) continue;
    const pages = new Set<string>();
    for (const block of lex(replyText).flatMap(pageBlocks)) {
      if (!isChatPageToken(block) || replyByPage.has(block.messageId)) continue;
      if (!turnByPage.has(block.messageId) || turnByPage.get(block.messageId) !== turnId) continue;
      replyByPage.set(block.messageId, id);
      pages.add(block.messageId);
    }
    if (pages.size > 0) pagesByReply.set(id, pages);
  }
  return replyByPage.size === 0 ? NO_PLACED_CHAT_PAGES : { replyByPage, pagesByReply };
}

export function keptPlacedChatPages(previous: PlacedChatPages | undefined, next: PlacedChatPages): PlacedChatPages {
  if (!previous || previous.replyByPage.size !== next.replyByPage.size) return next;
  for (const [page, reply] of next.replyByPage) if (previous.replyByPage.get(page) !== reply) return next;
  return previous;
}
