import {
  type ConversationTraceStep,
  type ConversationTurnTrace,
  isConversationTurnTrace,
} from "../ipc-conversation-trace";
import { type DynamicRecord, isDynamicRecord, isString } from "../runtime-values";
import { decodeTeamProtocolV2Json } from "./webrtc-framing";

export const TEAM_REPLY_STEPS_CAPABILITY = "reply-steps-v1";
export const REPLY_STEPS_BYTES_LIMIT = 32 * 1024;

const MAXIMUM_DEPTH = 12;
const FIELD_NAME_BYTES = 16;

type ReplySteps = Map<string, ConversationTurnTrace>;

function eachReply(value: unknown, visit: (id: string, message: DynamicRecord) => void, depth = 0): void {
  if (depth > MAXIMUM_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) eachReply(item, visit, depth + 1);
    return;
  }
  if (!isDynamicRecord(value) || isChannelMessageRecord(value)) return;
  if (isString(value.id) && value.author === "assistant") {
    visit(value.id, value);
    return;
  }
  for (const child of Object.values(value)) eachReply(child, visit, depth + 1);
}

function isChannelMessageRecord(value: DynamicRecord): boolean {
  return isString(value.channelId) && isDynamicRecord(value.message);
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function sharedStep(step: ConversationTraceStep): ConversationTraceStep {
  return {
    id: step.id,
    kind: step.kind,
    ...(step.text === undefined ? {} : { text: step.text }),
    startedAt: step.startedAt,
    endedAt: step.endedAt,
    ...(step.failed ? { failed: true } : {}),
    ...(step.error === undefined ? {} : { error: step.error }),
  };
}

function sharedTrace(trace: ConversationTurnTrace): ConversationTurnTrace {
  const shared: ConversationTurnTrace = { startedAt: trace.startedAt, endedAt: trace.endedAt, steps: [] };
  let bytes = jsonBytes(shared);
  for (const step of trace.steps) {
    const next = sharedStep(step);
    bytes += jsonBytes(next) + 1;
    if (bytes > REPLY_STEPS_BYTES_LIMIT) break;
    shared.steps.push(next);
  }
  return shared;
}

function collect(source: unknown): ReplySteps {
  const replies: ReplySteps = new Map();
  eachReply(source, (id, message) => {
    if (message.trace !== undefined && isConversationTurnTrace(message.trace))
      replies.set(id, sharedTrace(message.trace));
  });
  return replies;
}

function newestWithin(replies: ReplySteps, maximumBytes: number): ReplySteps {
  const kept: ReplySteps = new Map();
  let bytes = 0;
  for (const [id, trace] of [...replies].reverse()) {
    bytes += jsonBytes(trace) + FIELD_NAME_BYTES;
    if (bytes > maximumBytes) break;
    kept.set(id, trace);
  }
  return kept;
}

function apply(target: unknown, replies: ReplySteps): void {
  eachReply(target, (id, message) => {
    const trace = replies.get(id);
    if (trace) Object.assign(message, { trace: structuredClone(trace) });
  });
}

export function addReplySteps(target: unknown, source: unknown): void {
  const replies = collect(source);
  if (replies.size > 0) apply(target, replies);
}

export function withReplySteps(encoded: string, source: unknown, maximumBytes = Number.POSITIVE_INFINITY): string {
  const collected = collect(source);
  if (collected.size === 0) return encoded;
  const replies = Number.isFinite(maximumBytes)
    ? newestWithin(collected, maximumBytes - new TextEncoder().encode(encoded).byteLength)
    : collected;
  if (replies.size === 0) return encoded;
  const value = decodeTeamProtocolV2Json(JSON.parse(encoded));
  apply(value, replies);
  return JSON.stringify(value);
}
