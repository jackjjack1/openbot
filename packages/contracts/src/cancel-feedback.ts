import { isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const CANCEL_REASONS = [
  "too_expensive",
  "unused",
  "missing_features",
  "low_quality",
  "too_complex",
  "switched_service",
  "other",
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const CANCEL_COMMENT_LIMIT = 500;

export interface CancelFeedback {
  reason: CancelReason;
  comment?: string;
}

export function parseCancelFeedback(value: unknown): CancelFeedback | null {
  if (!isDynamicRecord(value) || !isOneOf(CANCEL_REASONS, value.reason)) return null;
  const comment = isString(value.comment) ? value.comment.trim().slice(0, CANCEL_COMMENT_LIMIT) : "";
  return { reason: value.reason, ...(comment ? { comment } : {}) };
}
