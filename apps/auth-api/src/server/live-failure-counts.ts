import { Effect } from "effect";
import { sendPendingHostCounts, type TruthCounterBindings, truthCounterSink } from "./truth-counters";

const LIVE_FAILURE_SEND_MS = 10_000;
const PLACE = /^[A-Z]{3}$/;

const pending: { readonly counts: Map<string, number>; sentAt: number | null; later: boolean } = {
  counts: new Map(),
  sentAt: null,
  later: false,
};

type ElapsedBucket = "under1s" | "1to5s" | "5to10s" | "over10s";

function elapsedBucket(elapsedMs: number): ElapsedBucket {
  if (elapsedMs < 1_000) return "under1s";
  if (elapsedMs < 5_000) return "1to5s";
  if (elapsedMs < 10_000) return "5to10s";
  return "over10s";
}

export function liveFailureKind(colo: unknown, steps: readonly string[], elapsedMs: number): string {
  const place = typeof colo === "string" && PLACE.test(colo) ? colo : "other";
  const reason = steps.length > 0 ? steps.join(".") : "unknown";
  return `live.host.${place}.${reason}.${elapsedBucket(elapsedMs)}`;
}

export function countLiveFailure(bindings: TruthCounterBindings, kind: string, now: number): Effect.Effect<void> {
  if (!truthCounterSink(bindings)) return Effect.void;
  pending.counts.set(kind, (pending.counts.get(kind) ?? 0) + 1);
  if (pending.sentAt === null || now - pending.sentAt >= LIVE_FAILURE_SEND_MS) return sendLiveFailures(bindings, now);
  if (pending.later) return Effect.void;
  pending.later = true;
  return Effect.sleep(pending.sentAt + LIVE_FAILURE_SEND_MS - now).pipe(
    Effect.andThen(
      Effect.suspend(() => {
        pending.later = false;
        return sendLiveFailures(bindings, Date.now());
      }),
    ),
  );
}

export function sendLiveFailures(bindings: TruthCounterBindings, now: number): Effect.Effect<void> {
  const sink = truthCounterSink(bindings);
  if (!sink || pending.counts.size === 0) return Effect.void;
  pending.sentAt = now;
  return sendPendingHostCounts(sink, pending.counts, now);
}
