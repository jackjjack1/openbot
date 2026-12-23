import type { EmailMessage, EmailPerson } from "./ipc-email";

const MARKER = "-----Original Message-----";
const BLOCK_START = `${MARKER}\nFrom: `;
const CUT_MARK = "\n> […]";
const HEADER_LINE = /^[A-Z][a-z]+: /u;
const PEOPLE_LENGTH = 300;

export type QuotedEmail = Pick<EmailMessage, "from" | "to" | "cc" | "subject" | "at" | "text" | "truncated">;

function oneLine(text: string, limit: number): string {
  const line = text.replace(/\s+/gu, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, "")}…` : line;
}

function personText(person: EmailPerson): string {
  const name = person.name.trim();
  return name !== "" && name.toLowerCase() !== person.address.toLowerCase()
    ? `${name} <${person.address}>`
    : person.address;
}

function peopleText(people: readonly EmailPerson[]): string {
  return oneLine(people.map(personText).join(", "), PEOPLE_LENGTH);
}

function dateText(at: string): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? at : new Date(time).toUTCString();
}

function quotedLine(line: string): string {
  if (line === "") return ">";
  return line.startsWith(">") ? `>${line}` : `> ${line}`;
}

export function emailQuote(message: QuotedEmail): string {
  const headers = [
    `From: ${peopleText([message.from])}`,
    `Sent: ${dateText(message.at)}`,
    ...(message.to.length > 0 ? [`To: ${peopleText(message.to)}`] : []),
    ...(message.cc.length > 0 ? [`Cc: ${peopleText(message.cc)}`] : []),
    `Subject: ${oneLine(message.subject, PEOPLE_LENGTH)}`,
  ];
  const text = message.text.replace(/\r\n?/gu, "\n").trim();
  const quoted = text === "" ? "" : `\n\n${text.split("\n").map(quotedLine).join("\n")}`;
  return `\n\n${MARKER}\n${headers.join("\n")}${quoted}${message.truncated ? CUT_MARK : ""}`;
}

export function emailQuoteWithin(quote: string, room: number): string | null {
  if (quote.length <= room) return quote;
  const kept = quote
    .slice(0, Math.max(0, room - CUT_MARK.length))
    .replace(/[\uD800-\uDBFF]$/u, "")
    .trimEnd();
  return kept.includes("\n\n>") ? `${kept}${CUT_MARK}` : null;
}

function isQuoteBlock(block: string): boolean {
  const lines = block.split("\n").slice(1);
  const headerEnd = lines.findIndex((line) => !HEADER_LINE.test(line));
  return headerEnd === -1 || lines.slice(headerEnd).every((line) => line.trim() === "" || line.startsWith(">"));
}

export function splitEmailQuote(text: string): { own: string; quote: string } {
  const start = text.lastIndexOf(BLOCK_START);
  const startsLine = start === 0 || text[start - 1] === "\n";
  if (start === -1 || !startsLine || !isQuoteBlock(text.slice(start))) return { own: text, quote: "" };
  const own = text.slice(0, start).replace(/\n+$/u, "");
  return { own, quote: text.slice(own.length) };
}

export function joinEmailQuote(own: string, quote: string): string {
  return own === "" || quote === "" || quote.startsWith("\n") ? `${own}${quote}` : `${own}\n\n${quote}`;
}
