import type { McpSignInAppState } from "@openbot/contracts/ipc";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

interface LoadedSignInApp extends McpSignInAppState {
  changes: number;
}

export function useMcpSignInApp(serverId: string, mcpServerId: string | undefined) {
  const available = useMobileWorkspaceSelector((workspace) => workspace.canSetMcpSignInApp(serverId));
  const { loadMcpSignInApp } = useMobileWorkspaceActions();
  const queryScope = useQueryScope();
  const queryClient = useQueryClient();
  const key = queryKeys.mcpSignInApp(queryScope, serverId, mcpServerId ?? "");
  const changes = () => queryClient.getQueryData<LoadedSignInApp>(key)?.changes ?? 0;
  const loaded = useQuery({
    queryKey: key,
    enabled: available && mcpServerId !== undefined,
    retry: false,
    staleTime: 0,
    queryFn: async (): Promise<LoadedSignInApp> => ({
      ...(await loadMcpSignInApp(mcpServerId ?? "", serverId)),
      changes: changes(),
    }),
  });
  return {
    available,
    loaded,
    async setChanged(state: McpSignInAppState): Promise<void> {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData<LoadedSignInApp>(key, { ...state, changes: changes() + 1 });
      void queryClient.invalidateQueries({ queryKey: queryKeys.mcpSignIns(queryScope, serverId), exact: true });
    },
  };
}
