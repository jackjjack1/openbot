import { hostedPlanMachineMetrics } from "@openbot/contracts/hosted-servers";
import type { MachineMetrics, StorageDisk } from "@openbot/contracts/ipc";
import { type Accessor, createMemo, createSignal, untrack } from "solid-js";
import { createUsageRefreshPoll } from "../account/usage-refresh-poll";

const USER_FILES_REFRESH_MS = 60_000;
const USER_FILES_REFRESH_CHECK_MS = 5_000;

export interface HostedPlanMetricsOptions {
  target: Accessor<string | null>;
  storageGb: Accessor<number | null>;
  countsUserFiles: Accessor<boolean>;
  getDisk: (serverId: string) => Promise<StorageDisk | null>;
}

export function createHostedPlanMetrics(options: HostedPlanMetricsOptions) {
  const [userFiles, setUserFiles] = createSignal<{ serverId: string; bytes: number | null } | null>(null);
  const userFilesTarget = createMemo(() =>
    options.storageGb() !== null && options.countsUserFiles() ? options.target() : null,
  );
  let pending: string | null = null;

  function refresh(serverId: string): void {
    if (pending === serverId) return;
    pending = serverId;
    void options
      .getDisk(serverId)
      .finally(() => {
        if (pending === serverId) pending = null;
      })
      .then(
        (disk) => disk?.userBytes ?? null,
        () => {
          const last = untrack(userFiles);
          return last?.serverId === serverId ? last.bytes : null;
        },
      )
      .then((bytes) => {
        if (untrack(userFilesTarget) === serverId) setUserFiles({ serverId, bytes });
      });
  }

  createUsageRefreshPoll({
    target: userFilesTarget,
    refresh,
    refreshAtStart: true,
    refreshMs: USER_FILES_REFRESH_MS,
    checkMs: USER_FILES_REFRESH_CHECK_MS,
  });

  return (serverId: string, metrics: MachineMetrics): MachineMetrics => {
    const plan = options.storageGb();
    if (plan === null) return metrics;
    const files = userFiles();
    const read = files?.serverId === serverId ? files : null;
    if (options.countsUserFiles() && !read)
      return { ...metrics, diskUsedBytes: null, diskFreeBytes: null, diskTotalBytes: null };
    return hostedPlanMachineMetrics(metrics, plan, read?.bytes ?? null);
  };
}
