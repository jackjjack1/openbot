import type { ChannelTaskWait } from "@openbot/contracts/ipc";
import { channelLimitWaits } from "@openbot/team-client/channel-limit-waits";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { PLAN_LIMIT_RESET_FORMAT, planLimitResetDate } from "@/features/servers/model/plan-limits";
import {
  useMobileWorkspaceReader,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { sameAgentsApartFromMessage } from "@/features/workspace/model/directory-agents";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { useText } from "@/shared/lib/text";
import { useChannel } from "./use-channels";

interface ChannelWaitRow {
  agentId: string;
  name: string;
  sentence: string;
  reason: string;
}

export interface ChannelWaits {
  rows: readonly ChannelWaitRow[];
  workingAgentIds: readonly string[];
}

const NO_WAITS: ChannelWaits = { rows: [], workingAgentIds: [] };

export function useChannelWaits(serverId: string, channelId: string): ChannelWaits {
  const { t, format } = useText();
  const agents = useMobileWorkspaceSelector((current) => current.agents, sameAgentsApartFromMessage);
  const online = useMobileWorkspaceSelector(
    (current) => current.servers.find((item) => item.id === serverId)?.state === "online",
  );
  const { page, summary } = useChannel(serverId, channelId);
  const archived = Boolean((summary ?? page?.channel)?.archived);
  const workspace = useMobileWorkspaceReader();
  const queryScope = useQueryScope();
  const canReadUsageLimits = useMobileWorkspaceSelector((current) => current.canReadAgentUsageLimits(serverId));
  const readsUsageLimits =
    online && !archived && canReadUsageLimits && (page?.tasks.some((task) => task.state === "queued") ?? false);
  const usageLimits = useQuery({
    queryKey: queryKeys.agentUsageLimits(queryScope, serverId),
    queryFn: () => workspace().loadAgentUsageLimits(serverId),
    enabled: readsUsageLimits,
    retry: false,
  });
  return useMemo(() => {
    if (archived || !online || !page) return NO_WAITS;
    const agentName = (id: string | undefined) =>
      id === undefined ? undefined : agents.find((agent) => agent.serverId === serverId && agent.id === id)?.name;
    const waitText = (wait: ChannelTaskWait, name: string): Omit<ChannelWaitRow, "agentId" | "name"> => {
      if (wait.reason === "agent-busy")
        return wait.channelId === channelId
          ? {
              sentence: t("mobile.channel.chat.waitHere", { name }),
              reason: t("mobile.channel.chat.waitReasonHere"),
            }
          : {
              sentence: t("mobile.channel.chat.waitBusy", { name, channel: wait.channelName }),
              reason: t("mobile.channel.chat.waitReasonElsewhere", { channel: wait.channelName }),
            };
      if (wait.reason === "agent-working")
        return {
          sentence: t("mobile.channel.chat.waitWork", { name }),
          reason: t("mobile.channel.chat.waitReasonWork"),
        };
      if (wait.reason === "queue-held") {
        if (wait.hold === "agent-busy" || wait.hold === "task-limit")
          return {
            sentence: t("mobile.channel.chat.waitWork", { name }),
            reason: t("mobile.channel.chat.waitReasonWork"),
          };
        if (wait.hold === "agent-restarting")
          return {
            sentence: t("mobile.channel.chat.waitRestart", { name }),
            reason: t("mobile.channel.chat.waitReasonRestart"),
          };
        if (wait.hold === "server-busy")
          return {
            sentence: t("mobile.channel.chat.waitServerBusy", { name }),
            reason: t("mobile.channel.chat.waitReasonServerBusy"),
          };
        if (wait.hold === "one-turn")
          return {
            sentence: t("mobile.channel.chat.waitOneTurn", { name }),
            reason: t("mobile.channel.chat.waitReasonOneTurn"),
          };
        return {
          sentence: t("mobile.channel.chat.waitStart", { name }),
          reason: t("mobile.channel.chat.waitReasonStart"),
        };
      }
      if (wait.reason === "resource") {
        const holder = agentName(wait.holderAgentId);
        if (holder && wait.resource === "browser")
          return {
            sentence: t("mobile.channel.chat.waitBrowser", { name, holder }),
            reason: t("mobile.channel.chat.waitReasonBrowser", { holder }),
          };
        if (holder && wait.folderName)
          return {
            sentence: t("mobile.channel.chat.waitFolder", { name, folder: wait.folderName, holder }),
            reason: t("mobile.channel.chat.waitReasonFolder", { folder: wait.folderName, holder }),
          };
        return {
          sentence: t("mobile.channel.chat.waitFull", { name }),
          reason: t("mobile.channel.chat.waitReasonFull"),
        };
      }
      const working = (wait.workingAgentIds ?? []).flatMap((id) => agentName(id) ?? []);
      return working.length
        ? {
            sentence: t("mobile.channel.chat.waitPlace", { name, working: format.list(working) }),
            reason: t("mobile.channel.chat.waitReasonPlace"),
          }
        : { sentence: t("mobile.channel.chat.waitFull", { name }), reason: t("mobile.channel.chat.waitReasonFull") };
    };
    const rows = new Map<string, ChannelWaitRow>();
    const add = (agentId: string, name: string, text: Omit<ChannelWaitRow, "agentId" | "name">) => {
      if (!rows.has(text.sentence)) rows.set(text.sentence, { agentId, name, ...text });
    };
    for (const wait of page.waits ?? []) {
      const name = agentName(wait.agentId);
      if (name) add(wait.agentId, name, waitText(wait, name));
    }
    if (readsUsageLimits && usageLimits.data) {
      const limits = new Map(usageLimits.data.usageLimits.map((limit) => [limit.agentId, limit.resetsAt]));
      for (const wait of channelLimitWaits(page, limits)) {
        const name = agentName(wait.agentId);
        if (!name) continue;
        const reset = planLimitResetDate(wait);
        const resetText = reset ? format.date(reset, PLAN_LIMIT_RESET_FORMAT) : null;
        add(
          wait.agentId,
          name,
          resetText
            ? {
                sentence: t("mobile.channel.chat.waitLimitReset", { name, reset: resetText }),
                reason: t("mobile.channel.chat.waitReasonLimitReset", { reset: resetText }),
              }
            : {
                sentence: t("mobile.channel.chat.waitLimit", { name }),
                reason: t("mobile.channel.chat.waitReasonLimit"),
              },
        );
      }
    }
    const workingAgentIds = [
      ...new Set(
        page.tasks.flatMap((task) => (task.state === "running" && task.ownerAgentId ? [task.ownerAgentId] : [])),
      ),
    ];
    return { rows: [...rows.values()], workingAgentIds };
  }, [archived, online, page, agents, serverId, channelId, readsUsageLimits, usageLimits.data, t, format]);
}

export function useChannelWaitSummary(waits: ChannelWaits): string | null {
  const { t } = useText();
  return useMemo(() => {
    if (waits.rows.length < 2) return null;
    const working = new Set(waits.workingAgentIds);
    const waitingCount = new Set(waits.rows.flatMap((row) => (working.has(row.agentId) ? [] : [row.agentId]))).size;
    const workingText = working.size ? t("mobile.channel.chat.workingCount", { count: working.size }) : null;
    const waitingText = waitingCount ? t("mobile.channel.chat.waitingCount", { count: waitingCount }) : null;
    if (workingText && waitingText)
      return t("mobile.channel.chat.waitSummary", { working: workingText, waiting: waitingText });
    return workingText ?? waitingText;
  }, [waits, t]);
}
