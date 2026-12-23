import type { DynamicRecord } from "@openbot/contracts/runtime-values";

interface PathCounters {
  bytesSent: number;
  bytesReceived: number;
  rttMs: number | null;
}

type ProbeResult = { delay: number } | { failure: "no-answer" | "send-stalled" };

export function pathCounters(pair: DynamicRecord | undefined): PathCounters | null {
  if (pair === undefined) return null;
  const seconds = Number(pair.currentRoundTripTime);
  const bytesSent = Number(pair.bytesSent);
  const bytesReceived = Number(pair.bytesReceived);
  return {
    bytesSent: Number.isNaN(bytesSent) ? 0 : bytesSent,
    bytesReceived: Number.isNaN(bytesReceived) ? 0 : bytesReceived,
    rttMs: Number.isFinite(seconds) ? seconds * 1000 : null,
  };
}

function replyBudget(latency: number | null) {
  if (latency === null) return 4_000;
  const estimate = 500 + latency * 3;
  return estimate < 1500 ? 1500 : Math.min(estimate, 4000);
}

export const PROBE_TICK_MS = 1000;

export function createPathProbe(
  initial: PathCounters | null,
  options: { started: number; buffered: number; timeout: number; fresh: boolean },
) {
  const { started, timeout, fresh } = options;
  const recentReplyMs = Math.min(timeout, replyBudget(initial?.rttMs ?? null));
  const allowance = fresh ? 10_000 : recentReplyMs;
  if (!initial) return { firstDelay: Math.min(timeout, allowance), recentReplyMs, observe: null, measure: undefined };

  const queued = initial.bytesSent + options.buffered;
  let length = 0;
  const hardStop = started + Math.min(timeout, 12_000);
  const busyStop = started + Math.min(timeout, 60_000);
  let beforeLast: number | undefined;
  const initialReceived = initial.bytesReceived;
  let last = initial.bytesSent;
  let replyBy: number | undefined;

  function measure(frames: readonly (string | ArrayBuffer)[]) {
    length = frames.reduce(
      (sum, frame) => sum + (typeof frame === "string" ? new TextEncoder().encode(frame).length : frame.byteLength),
      0,
    );
  }

  function observe(reading: PathCounters, time: number): ProbeResult {
    const { bytesSent, bytesReceived } = reading;
    if (replyBy === undefined && length > 0 && bytesSent >= queued + length)
      replyBy = Math.min(hardStop, time + allowance);
    let remaining: number;
    if (replyBy !== undefined) {
      remaining = (bytesReceived > initialReceived ? busyStop : replyBy) - time;
      if (remaining <= 0) return { failure: "no-answer" };
    } else {
      const stalled = beforeLast !== undefined && bytesSent < beforeLast + length;
      beforeLast = last;
      last = bytesSent;
      remaining = hardStop - time;
      if (stalled || remaining <= 0) return { failure: "send-stalled" };
    }
    return { delay: Math.min(PROBE_TICK_MS, remaining) };
  }

  return { firstDelay: Math.min(timeout, PROBE_TICK_MS), recentReplyMs, observe, measure };
}
