import type { MachineMetrics, StorageDisk } from "@openbot/contracts/ipc";
import type { RailServerResourcesData } from "@openbot/ui/features/window/RailServerResources";
import { type Accessor, createMemo, createSignal, untrack } from "solid-js";
import { createUsageRefreshPoll } from "../account/usage-refresh-poll";
import { createHostedPlanMetrics } from "../usage/hosted-plan-metrics";

const CLOSED_REFRESH_MS = 30_000;
const CLOSED_REFRESH_CHECK_MS = 5_000;
const OPEN_REFRESH_MS = 5_000;
const OPEN_REFRESH_CHECK_MS = 1_000;

export interface RailServerResourcesOptions {
  target: Accessor<string | null>;
  title: Accessor<string>;
  read: (serverId: string) => Promise<MachineMetrics | null>;
  storageGb: Accessor<number | null>;
  countsUserFiles: Accessor<boolean>;
  getDisk: (serverId: string) => Promise<StorageDisk | null>;
  onOpenStorage: (serverId: string) => void;
}

export function createRailServerResources(
  options: RailServerResourcesOptions,
): Accessor<RailServerResourcesData | null> {
  const [reading, setReading] = createSignal<{ serverId: string; metrics: MachineMetrics } | null>(null);
  const [open, setOpen] = createSignal(false);
  const openTarget = () => (open() ? options.target() : null);
  const planMetrics = createHostedPlanMetrics({
    target: openTarget,
    storageGb: options.storageGb,
    countsUserFiles: options.countsUserFiles,
    getDisk: options.getDisk,
  });
  let pending: string | null = null;

  function refresh(serverId: string): void {
    if (pending === serverId) return;
    pending = serverId;
    options
      .read(serverId)
      .finally(() => {
        if (pending === serverId) pending = null;
      })
      .then(
        (metrics) => {
          if (untrack(options.target) === serverId) setReading(metrics ? { serverId, metrics } : null);
        },
        () => undefined,
      );
  }

  createUsageRefreshPoll({
    target: options.target,
    refresh,
    refreshAtStart: true,
    refreshMs: CLOSED_REFRESH_MS,
    checkMs: CLOSED_REFRESH_CHECK_MS,
  });
  createUsageRefreshPoll({
    target: openTarget,
    refresh,
    refreshAtStart: true,
    refreshMs: OPEN_REFRESH_MS,
    checkMs: OPEN_REFRESH_CHECK_MS,
  });

  const shown = createMemo(() => {
    const current = reading();
    return current && current.serverId === options.target() ? current : null;
  });
  return () => {
    const current = shown();
    if (!current) return null;
    return {
      title: options.title(),
      metrics: planMetrics(current.serverId, current.metrics),
      hostedPlan: options.storageGb() !== null,
      onOpenChange: setOpen,
      onOpenStorage: () => options.onOpenStorage(current.serverId),
    };
  };
}
