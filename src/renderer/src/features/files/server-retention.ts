import type { RetentionPolicy, RetentionPreview } from "@openbot/contracts/ipc";
import { createEffect, createStore, untrack } from "solid-js";
import type { FilesPort } from "./files-port";

export interface ServerRetentionTarget {
  serverId: string;
  shown: boolean;
}

export function createServerRetention(target: () => ServerRetentionTarget, calls: () => FilesPort) {
  const [state, setState] = createStore<{ policy: RetentionPolicy | null; loadFailed: boolean }>({
    policy: null,
    loadFailed: false,
  });
  let generation = 0;
  const show = (policy: RetentionPolicy | null) =>
    setState((draft) => {
      draft.policy = policy;
      draft.loadFailed = false;
    });

  createEffect(
    () => {
      const { serverId, shown } = target();
      return shown ? serverId : undefined;
    },
    (serverId) => {
      const current = ++generation;
      show(null);
      if (serverId === undefined) return;
      untrack(calls)
        .retention?.getRetention(serverId)
        .then((policy) => {
          if (current === generation) show(policy);
        })
        .catch(() => {
          if (current !== generation) return;
          setState((draft) => {
            draft.loadFailed = true;
          });
        });
    },
  );

  return {
    state,
    async preview(policy: RetentionPolicy): Promise<RetentionPreview | null> {
      return (await calls().retention?.previewRetention(policy, target().serverId)) ?? null;
    },
    async save(policy: RetentionPolicy): Promise<void> {
      const current = ++generation;
      const saved = await calls().retention?.setRetention(policy, target().serverId);
      if (saved && current === generation) show(saved);
    },
  };
}
