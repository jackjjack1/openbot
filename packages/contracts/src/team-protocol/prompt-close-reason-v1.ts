import { type DynamicRecord, isDynamicRecord, isString } from "../runtime-values";
import { decodeTeamProtocolV2Json } from "./webrtc-framing";

export const TEAM_PROMPT_CLOSE_REASON_CAPABILITY = "prompt-close-reason-v1";

const MAXIMUM_DEPTH = 12;

type ResolutionVisitor = (messageId: string, resolution: DynamicRecord) => void;

function eachCancelledPrompt(value: unknown, visit: ResolutionVisitor, depth: number): void {
  if (depth > MAXIMUM_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) eachCancelledPrompt(item, visit, depth + 1);
    return;
  }
  if (!isDynamicRecord(value)) return;
  if (isString(value.id) && isDynamicRecord(value.questionPrompt)) {
    const resolution = value.questionPrompt.resolution;
    if (isDynamicRecord(resolution) && resolution.status === "cancelled") visit(value.id, resolution);
  }
  for (const child of Object.values(value)) eachCancelledPrompt(child, visit, depth + 1);
}

function closedByMessage(source: unknown): ReadonlySet<string> {
  const messageIds = new Set<string>();
  eachCancelledPrompt(
    source,
    (messageId, resolution) => {
      if (resolution.closedBy === "message") messageIds.add(messageId);
    },
    0,
  );
  return messageIds;
}

function apply(target: unknown, messageIds: ReadonlySet<string>): void {
  eachCancelledPrompt(
    target,
    (messageId, resolution) => {
      if (messageIds.has(messageId)) Object.assign(resolution, { closedBy: "message" });
    },
    0,
  );
}

export function addPromptCloseReasons(target: unknown, source: unknown): void {
  const messageIds = closedByMessage(source);
  if (messageIds.size > 0) apply(target, messageIds);
}

export function withPromptCloseReasons(encoded: string, source: unknown): string {
  const messageIds = closedByMessage(source);
  if (messageIds.size === 0) return encoded;
  const value = decodeTeamProtocolV2Json(JSON.parse(encoded));
  apply(value, messageIds);
  return JSON.stringify(value);
}
