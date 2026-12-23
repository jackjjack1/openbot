import type { AgentTask } from "@openbot/contracts/ipc";
import { useRef, useState } from "react";
import { createListOrderHold, type ListOrderHold } from "@/features/agents/components/use-list-order-hold";
import { withHeldThreads } from "@/features/servers/model/thread-list";

function sameTasks(previous: readonly AgentTask[], next: readonly AgentTask[]): boolean {
  return previous.length === next.length && previous.every((task, index) => task === next[index]);
}

export function useHeldThreads(tasks: AgentTask[]): { hold: ListOrderHold; shownTasks: AgentTask[] } {
  const [, setReleased] = useState(0);
  const [hold] = useState(() => createListOrderHold(() => setReleased((count) => count + 1)));
  const shown = useRef(tasks);
  const held = hold.holds();
  if (held) hold.defer();
  const next = held ? withHeldThreads(shown.current, tasks) : tasks;
  if (!sameTasks(shown.current, next)) shown.current = next;
  return { hold, shownTasks: shown.current };
}
