import { Effect } from "effect";
import {
  sendPendingHostCounts,
  TRUTH_COUNTER_SEND_MS,
  type TruthCounterBindings,
  truthCounterSink,
} from "./truth-counters";

const pending: { readonly counts: Map<string, number>; since: number | null } = {
  counts: new Map(),
  since: null,
};

export function countObjectCall(
  bindings: TruthCounterBindings,
  object: "AccountLive" | "HostState",
  method: string,
  now: number,
): Promise<void> | null {
  const sink = truthCounterSink(bindings);
  if (!sink) return null;
  const kind = `object.${object}.${method}`;
  pending.counts.set(kind, (pending.counts.get(kind) ?? 0) + 1);
  if (pending.since === null) pending.since = now;
  if (now - pending.since < TRUTH_COUNTER_SEND_MS) return null;
  pending.since = now;
  return Effect.runPromise(sendPendingHostCounts(sink, pending.counts, now));
}
