import { Marked, type Token, type TokenizerExtension, type Tokens } from "marked";
import { attachmentReferenceAt } from "./attachment-references";
import { blockChatMath, chatMathBlockStart, chatMathStart, inlineChatMath } from "./chat-math";
import { chatTagReferenceAt, expandChatTagReferences } from "./chat-tag-references";

function mathExtension(level: "inline" | "block"): TokenizerExtension {
  const block = level === "block";
  const name = block ? "blockMath" : "inlineMath";
  const scan = block ? blockChatMath : inlineChatMath;
  return {
    name,
    level,
    start: block ? chatMathBlockStart : chatMathStart,
    tokenizer(input) {
      const match = scan(input);
      if (!match) return;
      return { raw: match.raw, text: match.tex, type: name };
    },
  };
}

function readTag(input: string): Tokens.Generic | undefined {
  const type = "chatTag";
  const attachment = attachmentReferenceAt(input);
  if (attachment) return { type, text: attachment.name, raw: attachment.marker };
  const tag = chatTagReferenceAt(input);
  if (!tag) return;
  const raw = input.substring(0, tag.end);
  return { type, raw, text: tag.kind === "quote" ? `“${tag.name}”` : expandChatTagReferences(raw) };
}

const markdown = new Marked({
  breaks: true,
  gfm: true,
  extensions: [
    mathExtension("block"),
    mathExtension("inline"),
    { name: "chatTag", level: "inline", start: (input) => input.indexOf("@["), tokenizer: readTag },
  ],
});

const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const silent = new Set(["space", "hr", "def", "checkbox"]);

function plainTextOf({ tokens }: Tokens.TableCell): string {
  return inlineText(tokens);
}

function previewBlocks(children: Token[]): string {
  return children.map((child) => plainText(child)).join(" ");
}

function plainText(node: Token, separator = " "): string {
  if (silent.has(node.type)) return "";
  if (node.type === "br") return separator;
  if (node.type === "html") return node.raw.replace(/<[^>]*>/gu, " ");
  if (isList(node)) return previewBlocks(node.items);
  if (node.type === "blockquote" || node.type === "list_item") return previewBlocks(node.tokens ?? []);
  if (node.type === "table") {
    const cells = node.header.map(plainTextOf);
    for (const row of node.rows) cells.push(...row.map(plainTextOf));
    return cells.join(" ");
  }
  if ("tokens" in node && Array.isArray(node.tokens)) return inlineText(node.tokens, separator);
  if ("text" in node && typeof node.text === "string") return node.text;
  return node.raw;
}

function inlineText(tokens: Token[], separator = " "): string {
  return tokens.reduce((prefix, node, index) => {
    const literal = isWordStarEmphasis(node, prefix, tokens[index + 1]?.raw ?? "");
    return prefix + (literal ? node.raw : plainText(node, separator));
  }, "");
}

export function isWordStarEmphasis(token: Token, before: string, after: string): boolean {
  return (
    token.type === "em" &&
    token.raw.startsWith("*") &&
    (WORD_CHARACTER.test(before.at(-1) ?? "") || WORD_CHARACTER.test(after.at(0) ?? ""))
  );
}

export const MARKDOWN_PREVIEW_SOURCE_LIMIT = 8_192;

export function markdownPreviewSource(body: string, limit = MARKDOWN_PREVIEW_SOURCE_LIMIT): string {
  if (body.length <= limit) return body;
  const lastKept = body.charCodeAt(limit - 1);
  const end = lastKept >= 0xd800 && lastKept <= 0xdbff ? limit - 1 : limit;
  return `${body.slice(0, end).trimEnd()}…`;
}

export function markdownPreviewText(body: string): string {
  return previewBlocks(markdown.lexer(body)).trim().replace(/\s+/gu, " ");
}

export function markdownImageName(alt: string, url: string): string {
  if (alt.trim()) return alt.trim();
  try {
    const path = new URL(url).pathname;
    const name = decodeURIComponent(path.split(/[\\/]/u).pop() ?? "");
    if (name) return name;
  } catch {}
  return url;
}

function childTokens(token: Token): Token[] {
  if (token.type === "list") return token.items;
  if (token.type === "table") return [token.header, ...token.rows].flat().flatMap((cell) => cell.tokens);
  return "tokens" in token && Array.isArray(token.tokens) ? token.tokens : [];
}

function imageNames(tokens: readonly Token[]): string[] {
  return tokens.flatMap((token) =>
    token.type === "image" ? [markdownImageName(token.text, token.href)] : imageNames(childTokens(token)),
  );
}

export function markdownImageNames(body: string): string[] {
  return imageNames(markdown.lexer(body));
}

export function markdownInlineTokensText(tokens: Token[]): string {
  return inlineText(tokens);
}

export function markdownInlinePlainText(body: string): string {
  return inlineText(new markdown.Lexer(markdown.defaults).inlineTokens(body)).replace(/\s+/gu, " ").trim();
}

function listLines(token: Tokens.List, depth: number): string[] {
  const start = typeof token.start === "number" ? token.start : 1;
  return token.items.flatMap((item, index) => {
    const marker = token.ordered ? `${start + index}.` : "•";
    const indent = "  ".repeat(depth);
    const nested = item.tokens.filter(isList);
    const text = item.tokens
      .filter((child) => !isList(child))
      .map((child) => plainText(child))
      .filter(Boolean)
      .join(" ")
      .replace(/\n+/gu, " ")
      .trim();
    return [`${indent}${marker} ${text}`, ...nested.flatMap((list) => listLines(list, depth + 1))];
  });
}

function isList(token: Token): token is Tokens.List {
  return token.type === "list";
}

function blockText(token: Token): string {
  if (isList(token)) return listLines(token, 0).join("\n");
  switch (token.type) {
    case "code":
    case "blockMath":
      return typeof token.text === "string" ? token.text : token.raw;
    case "blockquote":
      return (token.tokens ?? []).map(blockText).filter(Boolean).join("\n");
    case "table":
      return [token.header, ...token.rows].map((row) => row.map(plainTextOf).join("\t")).join("\n");
    case "paragraph":
    case "heading":
    case "text":
      return inlineText(token.tokens ?? [], "\n");
  }
  return plainText(token).trim();
}

export function markdownPlainText(body: string): string {
  return markdown
    .lexer(body)
    .map(blockText)
    .filter((text) => text.trim())
    .join("\n\n")
    .trim();
}
