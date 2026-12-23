import type { Marked, Token, TokensList } from "marked";

const WRAPPER_NAMES = ["div", "p", "span"];
const WRAPPER_ATTRIBUTES = /^(?:\s+(?:dir|style|align)\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`{]+))*\s*$/iu;
const VOID_ELEMENTS = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const HTML_ELEMENTS = new Set([
  ...WRAPPER_NAMES,
  ...VOID_ELEMENTS,
  ..."a abbr address article aside audio b blockquote body button canvas caption center code dd del details dl dt em".split(
    " ",
  ),
  ..."fieldset figcaption figure font footer form h1 h2 h3 h4 h5 h6 head header html i iframe ins kbd label li main".split(
    " ",
  ),
  ..."mark nav ol option picture pre q s script section select small strike strong style sub summary sup svg".split(
    " ",
  ),
  ..."table tbody td template textarea tfoot th thead title tr u ul video".split(" "),
]);

const TAG = /<(\/?)([a-z][a-z0-9-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/iuy;
const PARTIAL_TAG = /<(\/?)([a-z]*)((?:\s+(?:[a-z]*|(?:dir|style|align)\b[^<>]*))?)$/iuy;
const FENCE_START = /(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/uy;
const INDENTED_LINE = /(?: {4}| {0,3}\t)[^\n]*/uy;
const ONLY_WRAPPER_TAGS = /^(?:[ \t]*<\/?(?:div|p|span)(?=[\s>])(?:[^<>"'\n]|"[^"\n]*"|'[^'\n]*')*>)*[ \t]*(?:\n|$)/iu;
const INDENTED_TEXT_FOLLOWS = /^[ \t]*\n(?: {4}| {0,3}\t)[ \t]*[^\s<]/u;

interface HtmlTag {
  start: number;
  end: number;
  name: string;
  closing: boolean;
  wrapper: boolean;
  attributed: boolean;
  partial: boolean;
}

interface OpenElement {
  tag: HtmlTag;
  parent: OpenElement | undefined;
  kind: "block" | "mention" | "other";
  leading: boolean;
  sample: boolean;
  ended: boolean;
  close: HtmlTag | undefined;
}

interface TextRange {
  start: number;
  end: number;
}

function fenceEnd(body: string, lineStart: number): number | undefined {
  FENCE_START.lastIndex = lineStart;
  const fence = FENCE_START.exec(body)?.[1];
  if (!fence) return undefined;
  let line = body.indexOf("\n", lineStart);
  while (line !== -1) {
    const next = body.indexOf("\n", line + 1);
    const text = body.slice(line + 1, next === -1 ? body.length : next).replace(/^[ \t>]+/u, "");
    if (text.startsWith(fence) && text.trimEnd().replaceAll(fence.charAt(0), "") === "") break;
    line = next;
  }
  const end = line === -1 ? -1 : body.indexOf("\n", line + 1);
  return end === -1 ? body.length : end;
}

function indentedCodeEnd(body: string, lineStart: number): number | undefined {
  INDENTED_LINE.lastIndex = lineStart;
  if (!INDENTED_LINE.test(body)) return undefined;
  const end = INDENTED_LINE.lastIndex;
  return body.slice(lineStart, end).trim() === "" ? undefined : end;
}

function codeSpanEnd(body: string, start: number): number {
  const run = /^`+/u.exec(body.slice(start, start + 64))?.[0].length ?? 1;
  const blank = body.indexOf("\n\n", start);
  const limit = blank === -1 ? body.length : blank;
  let index = start + run;
  while (index < limit) {
    const open = body.indexOf("`", index);
    if (open === -1 || open >= limit) break;
    let close = open;
    while (body[close] === "`") close += 1;
    if (close - open === run) return close;
    index = close;
  }
  return start + run;
}

function linePrefix(body: string, index: number): string {
  return body.slice(body.lastIndexOf("\n", index - 1) + 1, index);
}

function htmlTagAt(body: string, start: number, streaming: boolean): HtmlTag | undefined {
  TAG.lastIndex = start;
  const match = TAG.exec(body);
  if (match) {
    const name = (match[2] ?? "").toLowerCase();
    const attributes = match[3] ?? "";
    const component = attributes.endsWith("/") || linePrefix(body, start).trim() === "";
    if (!HTML_ELEMENTS.has(name) && !component) return undefined;
    return {
      start,
      end: start + match[0].length,
      name,
      closing: match[1] === "/",
      wrapper: WRAPPER_NAMES.includes(name) && WRAPPER_ATTRIBUTES.test(attributes),
      attributed: attributes.trim() !== "",
      partial: false,
    };
  }
  if (!streaming) return undefined;
  PARTIAL_TAG.lastIndex = start;
  const partial = PARTIAL_TAG.exec(body);
  if (!partial) return undefined;
  const name = (partial[2] ?? "").toLowerCase();
  const attributed = Boolean(partial[3]);
  if (!WRAPPER_NAMES.some((wrapper) => (attributed ? wrapper === name : wrapper.startsWith(name)))) return undefined;
  return { start, end: body.length, name, closing: partial[1] === "/", wrapper: true, attributed, partial: true };
}

function htmlTags(body: string, streaming: boolean): HtmlTag[] {
  const tags: HtmlTag[] = [];
  let index = 0;
  let lineStart = true;
  let codeMayStart = true;
  while (index < body.length) {
    if (lineStart) {
      const code: number | undefined = codeMayStart ? indentedCodeEnd(body, index) : undefined;
      const end = code ?? fenceEnd(body, index);
      if (end !== undefined) {
        index = end + (body[end] === "\n" ? 1 : 0);
        codeMayStart = code !== undefined;
        continue;
      }
      const next = body.indexOf("\n", index);
      codeMayStart = body.slice(index, next === -1 ? body.length : next).trim() === "";
      lineStart = false;
    }
    const character = body[index];
    if (character === "\n") lineStart = true;
    if (character === "\\" && body[index + 1] !== "\n") {
      index += 2;
    } else if (character === "`") {
      index = codeSpanEnd(body, index);
    } else {
      const tag = character === "<" ? htmlTagAt(body, index, streaming) : undefined;
      if (tag) tags.push(tag);
      index = tag?.end ?? index + 1;
    }
  }
  return tags;
}

function markSample(element: OpenElement | undefined) {
  for (let open = element; open; open = open.parent) open.sample = true;
}

function hidden(element: OpenElement, streaming: boolean): boolean {
  for (let open: OpenElement | undefined = element; open; open = open.parent) {
    if (open.kind === "other" && (open.ended || (streaming && open.leading))) return false;
    if (open.kind === "block" && (open.sample || !(open.close || streaming))) return false;
  }
  return element.kind === "block";
}

function namedInText(body: string, open: HtmlTag, close: HtmlTag): boolean {
  const inner = body.slice(open.end, close.start);
  return /^[ \t]+\S/u.test(inner) && /\S[ \t]+$/u.test(inner) && inner.includes("\n");
}

function closedElement(open: OpenElement | undefined, tag: HtmlTag, ownLine: boolean): OpenElement | undefined {
  const find = (skipMentions: boolean) => {
    for (let element = open; element; element = element.parent) {
      const { name } = element.tag;
      const matches = tag.partial ? name.startsWith(tag.name) : name === tag.name;
      if (matches && !(skipMentions && element.kind === "mention")) return element;
    }
  };
  return (ownLine ? find(true) : undefined) ?? find(false);
}

function wrapperTags(body: string, streaming: boolean): TextRange[] {
  const elements: OpenElement[] = [];
  const partials: TextRange[] = [];
  let open: OpenElement | undefined;
  let blockTagEnd = -1;
  for (const tag of htmlTags(body, streaming)) {
    const prefix = linePrefix(body, tag.start);
    const afterBlockTag = blockTagEnd !== -1 && body.slice(blockTagEnd, tag.start).trim() === "";
    const leading = prefix === "" || afterBlockTag;
    if (tag.closing) {
      const element = closedElement(open, tag, prefix.trim() === "");
      if (!element) continue;
      if (tag.partial) {
        if (hidden(element, streaming)) partials.push(tag);
        continue;
      }
      open = element.parent;
      element.ended = true;
      const after = body.slice(tag.end);
      if (element.kind !== "block" || !ONLY_WRAPPER_TAGS.test(after) || namedInText(body, element.tag, tag)) continue;
      if (INDENTED_TEXT_FOLLOWS.test(after)) markSample(element);
      element.close = tag;
      blockTagEnd = tag.end;
      continue;
    }
    if (tag.partial) {
      if (leading || (tag.name === "" && open && hidden(open, streaming))) partials.push(tag);
      continue;
    }
    if (tag.name === "br") continue;
    if (!tag.wrapper) {
      markSample(open);
      if (VOID_ELEMENTS.has(tag.name) || !HTML_ELEMENTS.has(tag.name)) continue;
    }
    const after = body.slice(tag.end);
    const alone = tag.attributed || open?.kind === "block" || /^[ \t]*(?:\n|$)/u.test(after);
    const kind = !tag.wrapper ? "other" : leading && alone ? "block" : "mention";
    open = { tag, parent: open, kind, leading, sample: false, ended: false, close: undefined };
    elements.push(open);
    if (kind !== "block") continue;
    blockTagEnd = tag.end;
    if (INDENTED_TEXT_FOLLOWS.test(after)) markSample(open);
  }
  const unclosed = new Set<OpenElement>();
  for (let element = open; element; element = element.parent) unclosed.add(element);
  return elements
    .filter((element) => (element.close || unclosed.has(element)) && hidden(element, streaming))
    .flatMap((element): TextRange[] => (element.close ? [element.tag, element.close] : [element.tag]))
    .concat(partials)
    .sort((first, second) => first.start - second.start);
}

function hidesWrapperTag(token: Token): boolean {
  return token.type === "space" && token.raw.includes("<");
}

export function lexWrappedReply(
  parser: Marked,
  source: string,
  streaming?: { previous: readonly Token[] | undefined },
): TokensList | undefined {
  if (!source.includes("<")) return undefined;
  const body = source.replace(/\r\n?/gu, "\n");
  const ranges = wrapperTags(body, streaming !== undefined);
  if (ranges.length === 0 && !streaming?.previous?.some(hidesWrapperTag)) return undefined;
  const lexer = new parser.Lexer(parser.defaults);
  let from = 0;
  for (const range of ranges) {
    lexer.blockTokens(body.slice(from, range.start), lexer.tokens);
    lexer.tokens.push({ type: "space", raw: body.slice(range.start, range.end) });
    from = range.end;
  }
  lexer.blockTokens(body.slice(from), lexer.tokens);
  for (const { src, tokens } of lexer.inlineQueue.splice(0)) lexer.inlineTokens(src, tokens);
  return lexer.tokens;
}
