import { createEffect, createSignal, untrack } from "solid-js";

const ARRIVAL_LIMIT_MS = 4_000;

interface FirstTaskArrivalInput {
  agentId: () => string | undefined;
  working: () => boolean;
  finished: () => boolean;
}

export function createFirstTaskArrival(input: FirstTaskArrivalInput) {
  const [arrival, setArrival] = createSignal<{ agentId: string; phase: "active" | "exiting" }>();
  const phase = () => {
    const current = arrival();
    return current && current.agentId === input.agentId() ? current.phase : undefined;
  };
  const leave = () => setArrival((current) => current && { ...current, phase: "exiting" });
  createEffect(input.agentId, () => {
    setArrival(undefined);
  });
  createEffect(input.working, (working) => {
    if (working) setArrival(undefined);
  });
  createEffect(
    () => phase() === "active",
    (waiting) => {
      if (!waiting) return;
      const timer = window.setTimeout(leave, ARRIVAL_LIMIT_MS);
      return () => window.clearTimeout(timer);
    },
  );
  createEffect(
    () => phase() === "active" && input.finished(),
    (finished) => {
      if (finished) leave();
    },
  );
  return {
    phase,
    arrived: () => untrack(phase) === "active",
    begin: () => {
      const agentId = untrack(input.agentId);
      if (agentId) setArrival({ agentId, phase: "active" });
    },
  };
}
