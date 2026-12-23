export const OBJECT_FAILURES = [
  "overloaded",
  "remote",
  "connection_lost",
  "transient",
  "code_updated",
  "reset",
  "internal",
  "timeout",
  "other",
] as const;

export type ObjectFailure = (typeof OBJECT_FAILURES)[number];

export function objectFailure(error: unknown): ObjectFailure {
  const flags = typeof error === "object" && error !== null ? error : {};
  if ("overloaded" in flags && flags.overloaded === true) return "overloaded";
  const message = error instanceof Error ? error.message : String(error);
  if (/network connection lost|connection reset|disconnected/i.test(message)) return "connection_lost";
  if (/transient/i.test(message)) return "transient";
  if (/code (was|has been) updated/i.test(message)) return "code_updated";
  if (/reset|memory limit/i.test(message)) return "reset";
  if (/internal error/i.test(message)) return "internal";
  if (/timed? ?out/i.test(message)) return "timeout";
  if ("remote" in flags && flags.remote === true) return "remote";
  return "other";
}
