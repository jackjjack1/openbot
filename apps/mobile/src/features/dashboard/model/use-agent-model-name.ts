import { useQuery } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

export function useAgentModelName(serverId: string, agentId: string | null): string | null {
  const queryScope = useQueryScope();
  const { loadAgentModels } = useMobileWorkspaceActions();
  const model = useMobileWorkspaceSelector(
    (workspace) => workspace.agents.find((agent) => agent.serverId === serverId && agent.id === agentId)?.model,
  );
  const models = useQuery({
    queryKey: queryKeys.agentModels(queryScope, serverId),
    queryFn: () => loadAgentModels(serverId),
    enabled: model !== undefined,
    retry: false,
  });
  return models.data?.find((option) => option.id === model)?.name ?? model ?? null;
}
