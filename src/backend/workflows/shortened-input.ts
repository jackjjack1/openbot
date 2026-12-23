import { EXTERNAL_EVENT_END, EXTERNAL_EVENT_START } from "../webhook-trigger";

const MARKER_ROOM = 128;
export const EVENT_FRAME_END = `\n${EXTERNAL_EVENT_END}`;
const MARKER_END = " characters were removed here because the text was too long.]";
const SHORTENED_MARKER = /\[\d[\d,]* characters were removed here because the text was too long\.\]/u;

function removedMarker(removed: number): string {
  return `[${removed.toLocaleString("en-US")}${MARKER_END}`;
}

export function isShortenedInput(text: string): boolean {
  return text.includes(MARKER_END) && SHORTENED_MARKER.test(text);
}

function cutAt(text: string, length: number): number {
  if (length <= 0 || length >= text.length) return Math.max(0, Math.min(length, text.length));
  const code = text.charCodeAt(length - 1);
  return code >= 0xd800 && code <= 0xdbff ? length - 1 : length;
}

function keptPart(text: string, kept: number): string {
  if (kept >= text.length) return text;
  const start = text.slice(0, cutAt(text, kept)).trimEnd();
  const eventEnd = endsInsideEvent(start) ? EVENT_FRAME_END : "";
  return `${start}\n\n${removedMarker(text.length - start.length - eventEnd.length)}${eventEnd}`;
}

function endsInsideEvent(text: string): boolean {
  return text.lastIndexOf(EXTERNAL_EVENT_START) > text.lastIndexOf(EVENT_FRAME_END);
}

export function removedEventText(removed: number): string {
  return `${EXTERNAL_EVENT_START}\n${removedMarker(removed)}${EVENT_FRAME_END}`;
}

function fairShares(lengths: readonly number[], budget: number): number[] {
  const order = lengths.map((length, index) => ({ length, index })).sort((left, right) => left.length - right.length);
  const shares = lengths.map(() => 0);
  let left = Math.max(0, budget);
  let remaining = lengths.length;
  for (const { length, index } of order) {
    const kept = Math.min(length, Math.floor(left / remaining));
    shares[index] = kept;
    left -= kept;
    remaining -= 1;
  }
  return shares;
}

function sharesWithMarkers(lengths: readonly number[], budget: number): number[] {
  let markers = 0;
  for (;;) {
    const shares = fairShares(lengths, budget - markers * MARKER_ROOM);
    const cut = shares.filter((share, index) => share < (lengths[index] ?? 0)).length;
    if (cut <= markers) return shares;
    markers = cut;
  }
}

export function shortenedText(text: string, limit: number): string {
  return text.length <= limit ? text : keptPart(text, Math.max(0, limit - MARKER_ROOM));
}

export function shortenedParts(
  parts: readonly string[],
  limit: number,
  frame: (part: string, index: number) => string,
  separator: string,
): string {
  const whole = parts.map(frame).join(separator);
  if (whole.length <= limit) return whole;
  const lengths = parts.map((part) => part.length);
  const overhead = whole.length - lengths.reduce((sum, length) => sum + length, 0);
  const shares = sharesWithMarkers(lengths, limit - overhead);
  const tooSmall = shares.some((share, index) => share < (lengths[index] ?? 0) && share < MARKER_ROOM);
  if (tooSmall) return shortenedText(whole, limit);
  return parts.map((part, index) => frame(keptPart(part, shares[index] ?? 0), index)).join(separator);
}
