import { attachmentReferences } from "@openbot/contracts/attachment-references";
import type { AttachmentSummary } from "@openbot/contracts/ipc";

export type MessageFileReference =
  | {
      kind: "attachment";
      attachment: AttachmentSummary;
      name: string;
      start: number;
      end: number;
    }
  | {
      kind: "shared";
      path: string;
      cutPath?: string;
      name: string;
      start: number;
      end: number;
    };

interface TextRange {
  start: number;
  end: number;
}

interface SharedPathCandidate extends TextRange {
  cutEnd?: number;
}

const PATH_CHARACTER_EXCLUSIONS = "\\s\"'`<>()[\\]";
const UNQUOTED_PATH_PATTERNS = [
  new RegExp(`~[/\\\\][^${PATH_CHARACTER_EXCLUSIONS}]+`, "gu"),
  new RegExp(`[A-Za-z]:[/\\\\][^${PATH_CHARACTER_EXCLUSIONS}]+`, "gu"),
  new RegExp(`[/\\\\][^${PATH_CHARACTER_EXCLUSIONS}]+`, "gu"),
  /(?:^|[\s"'`([{])((?:OpenBot[/\\])?Shared[/\\][^\s"'`<>()[\]]+)/gu,
];
const QUOTED_PATH_PATTERN = /(["'`])([^"'`\r\n]+)\1/gu;
const FILENAME_CHARACTER_PATTERN = /[\p{L}\p{N}_.-]/u;
const FILE_NAME_END_PATTERN =
  /(?:\.(?=[\p{N}_-]{0,19}\p{L})[\p{L}\p{N}_-]{1,20}(?::\d+){0,2}|(?:^|[/\\])(?:Dockerfile|Makefile|LICENSE|README))$/u;
const ABBREVIATION_END_PATTERN = /(?:^|[\s(])\p{L}\.\p{L}$/u;
const NEXT_REFERENCE_PATTERN =
  /^[([]*(?:[/\\~]|[A-Za-z]:[/\\]|[A-Za-z][A-Za-z\d+.-]*:\/\/|(?:OpenBot[/\\])?Shared[/\\])|\]\(/u;
const CITATION_PATTERN = /\[\d+\]/u;
const MENTION_PATTERN = /^[([]*@\p{L}/u;
const SENTENCE_BREAK_PATTERN = /[.,;:!?]$/u;
const FILE_NAME_LIMIT = 255;
const FILE_NAME_EXTRA_WORDS = 4;
const URL_PREFIX_PATTERN = /^(?:(?:https?:)?\/\/|[A-Za-z]:\/\/)/iu;

export function messageFileReferences(body: string, attachments: AttachmentSummary[] = []): MessageFileReference[] {
  const references: MessageFileReference[] = [];
  const occupied: TextRange[] = [];
  const attachmentsById = new Map(attachments.map((attachment) => [attachment.id, attachment]));

  for (const reference of attachmentReferences(body)) {
    markOccupied(occupied, reference);
    const attachment = attachmentsById.get(reference.attachmentId);
    if (!attachment) continue;
    references.push({
      kind: "attachment",
      attachment,
      name: attachment.name,
      start: reference.start,
      end: reference.end,
    });
  }

  for (const { cutEnd, ...whole } of sharedPathCandidates(body, attachments)) {
    const isCut = cutEnd !== undefined && isOccupied(occupied, whole);
    const candidate = isCut ? { start: whole.start, end: cutEnd } : whole;
    const cutPath = cutEnd === undefined || isCut ? undefined : body.slice(whole.start, cutEnd);
    if (isOccupied(occupied, candidate)) continue;
    const candidatePath = body.slice(candidate.start, candidate.end);
    if (!isSharedFilePath(candidatePath)) continue;
    const name = cutPath === undefined ? fileName(candidatePath) : nameFromCut(candidatePath, cutPath);
    const attachment = attachments.find((candidate) => candidate.name === name);
    const reference: MessageFileReference = attachment
      ? {
          kind: "attachment",
          attachment,
          name: attachment.name,
          start: candidate.start,
          end: candidate.end,
        }
      : {
          kind: "shared",
          path: candidatePath,
          ...(cutPath === undefined ? {} : { cutPath }),
          name,
          start: candidate.start,
          end: candidate.end,
        };
    references.push(reference);
    markOccupied(occupied, candidate);
  }

  if (attachments.length === 0)
    return references.sort((left, right) => left.start - right.start || left.end - right.end);
  const sortedAttachments = [...attachments].sort((left, right) => right.name.length - left.name.length);
  for (const attachment of sortedAttachments) {
    let searchStart = 0;
    while (searchStart < body.length) {
      const index = body.indexOf(attachment.name, searchStart);
      if (index < 0) break;
      const end = index + attachment.name.length;
      searchStart = end;
      if (!isFilenameMatch(body, index, end)) continue;

      const range = attachmentPathRange(body, index, end);
      if (!range) continue;
      if (isOccupied(occupied, range)) continue;
      references.push({
        kind: "attachment",
        attachment,
        name: attachment.name,
        start: range.start,
        end: range.end,
      });
      markOccupied(occupied, range);
    }
  }

  return references.sort((left, right) => left.start - right.start || left.end - right.end);
}

function isSharedFilePath(value: string): boolean {
  const normalized = value.replaceAll("\\", "/");
  const segments = normalized.split("/").filter(Boolean);
  if (segments[0] === "Shared" && segments.length > 1) return true;
  return segments.some((segment, index) => segment === "OpenBot" && segments[index + 1] === "Shared");
}

function sharedPathCandidates(body: string, attachments: AttachmentSummary[]): SharedPathCandidate[] {
  const ranges: SharedPathCandidate[] = [];
  const seen = new Set<string>();
  const add = (start: number, rawValue: string, quoted: boolean) => {
    const value = trimPathPunctuation(rawValue);
    if (!value || URL_PREFIX_PATTERN.test(value) || !isSharedFilePath(value)) return;
    const cutEnd = start + value.length;
    const wholeEnd = quoted ? undefined : wholeFileNameEnd(body, start, rawValue, attachments);
    const end = wholeEnd ?? cutEnd;
    const key = `${start}:${end}`;
    if (seen.has(key)) return;
    seen.add(key);
    ranges.push(wholeEnd === undefined ? { start, end } : { start, end, cutEnd });
  };

  for (const match of body.matchAll(QUOTED_PATH_PATTERN)) {
    const value = match[2] ?? "";
    const start = (match.index ?? 0) + (match[0]?.indexOf(value) ?? 0);
    add(start, value, true);
  }

  for (const expression of UNQUOTED_PATH_PATTERNS) {
    for (const match of body.matchAll(expression)) {
      const value = match[1] ?? match[0] ?? "";
      const offset = match[1] ? (match[0]?.indexOf(value) ?? 0) : 0;
      add((match.index ?? 0) + offset, value, false);
    }
  }

  return ranges.sort((left, right) => left.start - right.start || right.end - left.end);
}

function wholeFileNameEnd(
  body: string,
  start: number,
  rawValue: string,
  attachments: AttachmentSummary[],
): number | undefined {
  const cutEnd = start + rawValue.length;
  const next = body[cutEnd] ?? "";
  const cutAtSpace = /[^\S\r\n]/u.test(next);
  if (!cutAtSpace && next !== "(" && next !== "[") return undefined;
  if (cutAtSpace && /[/\\.,;:!?]$/u.test(rawValue)) return undefined;
  if (endsInFileName(rawValue)) return undefined;
  const rest = /^[^\r\n"'`<>]*/u.exec(body.slice(cutEnd, cutEnd + FILE_NAME_LIMIT))?.[0] ?? "";
  for (const [index, match] of [...rest.matchAll(/\S+/gu)].entries()) {
    const word = match[0];
    const wordStart = cutEnd + match.index;
    const joinsFolder = match.index === 0 && /[/\\]$/u.test(rawValue);
    if (index >= FILE_NAME_EXTRA_WORDS || NEXT_REFERENCE_PATTERN.test(word) || MENTION_PATTERN.test(word))
      return undefined;
    if (!joinsFolder && CITATION_PATTERN.test(word)) return undefined;
    if (match.index > 0 && attachments.some(({ name }) => body.startsWith(name, wordStart))) return undefined;
    const path = trimPathPunctuation(body.slice(start, wordStart + word.length));
    if (endsInFileName(path)) return hasPairedBrackets(path) ? start + path.length : undefined;
    if (SENTENCE_BREAK_PATTERN.test(word)) return undefined;
  }
  return undefined;
}

function endsInFileName(path: string): boolean {
  return FILE_NAME_END_PATTERN.test(path) && !ABBREVIATION_END_PATTERN.test(path);
}

function hasPairedBrackets(path: string): boolean {
  const count = (bracket: string) => path.split(bracket).length;
  return count("(") === count(")") && count("[") === count("]");
}

function nameFromCut(path: string, cutPath: string): string {
  return path.slice(Math.max(cutPath.lastIndexOf("/"), cutPath.lastIndexOf("\\")) + 1);
}

function fileName(path: string): string {
  return path.replaceAll("\\", "/").split("/").filter(Boolean).at(-1) ?? path;
}

function attachmentPathRange(body: string, start: number, end: number): TextRange | null {
  let rangeStart = start;
  while (rangeStart > 0 && !isPathBoundary(body[rangeStart - 1])) rangeStart -= 1;
  const candidate = body.slice(rangeStart, end);
  if (candidate.includes("/") || candidate.includes("\\")) {
    if (URL_PREFIX_PATTERN.test(candidate)) return null;
    return { start: rangeStart, end };
  }
  return { start, end };
}

function isPathBoundary(value: string | undefined): boolean {
  return value === undefined || value === "[" || value === "]" || /[\s"'`(){}<>]/u.test(value);
}

function isFilenameMatch(body: string, start: number, end: number): boolean {
  const previous = body[start - 1];
  const next = body[end];
  if (isFilenameCharacter(previous)) return false;
  if (next !== ".") return !isFilenameCharacter(next);
  const following = body[end + 1];
  return following === undefined || following === "." || !isFilenameCharacter(following);
}

function isFilenameCharacter(value: string | undefined): boolean {
  return value !== undefined && FILENAME_CHARACTER_PATTERN.test(value);
}

function trimPathPunctuation(value: string): string {
  let result = value;
  while (/[.,!?;:)}\]]/u.test(result.at(-1) ?? "")) result = result.slice(0, -1);
  return result;
}

function rangesOverlap(left: TextRange, right: TextRange): boolean {
  return left.start < right.end && right.start < left.end;
}

function isOccupied(occupied: TextRange[], range: TextRange): boolean {
  let low = 0;
  let high = occupied.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((occupied[mid]?.start ?? 0) < range.start) low = mid + 1;
    else high = mid;
  }
  for (const index of [low - 1, low]) {
    const neighbor = occupied[index];
    if (neighbor && rangesOverlap(neighbor, range)) return true;
  }
  return false;
}

function markOccupied(occupied: TextRange[], range: TextRange): void {
  let low = 0;
  let high = occupied.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((occupied[mid]?.start ?? 0) < range.start) low = mid + 1;
    else high = mid;
  }
  occupied.splice(low, 0, range);
}
