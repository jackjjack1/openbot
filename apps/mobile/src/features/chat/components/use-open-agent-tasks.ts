import type { AgentTask } from "@openbot/contracts/ipc";
import { isAgentTaskListed, isAgentTaskOpen } from "@openbot/team-client/agent-tasks";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceReader,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

const NO_TASKS: AgentTask[] = [];

function useAgentTasksQuery(serverId: string, agentId: string) {
  const queryScope = useQueryScope();
  const workspace = useMobileWorkspaceReader();
  const enabled = useMobileWorkspaceSelector(
    (current) =>
      current.servers.some((server) => server.id === serverId && server.state === "online") &&
      current.canUseTasks(serverId),
  );
  return useQuery({
    queryKey: queryKeys.agentTasks(queryScope, serverId, agentId),
    enabled,
    retry: false,
    queryFn: () => workspace().loadAgentTasks(agentId, serverId),
  });
}

function useOpenTasks(tasks: readonly AgentTask[] | undefined): AgentTask[] {
  return useMemo(() => {
    const listed = tasks?.filter((task) => isAgentTaskOpen(task) && isAgentTaskListed(task));
    return listed?.length ? listed : NO_TASKS;
  }, [tasks]);
}

export function useOpenAgentTasks(serverId: string, agentId: string): AgentTask[] {
  return useOpenTasks(useAgentTasksQuery(serverId, agentId).data?.tasks);
}

export function useOpenAgentTaskList(serverId: string, agentId: string): { tasks: AgentTask[]; settled: boolean } {
  const list = useAgentTasksQuery(serverId, agentId);
  return {
    tasks: useOpenTasks(list.data?.tasks),
    settled: !list.isFetching && (list.data !== undefined || list.isError),
  };
}
