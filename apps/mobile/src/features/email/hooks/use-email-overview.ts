import type { EmailOverview } from "@openbot/contracts/ipc";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { type QueryScope, queryKeys } from "@/features/workspace/model/query-keys";
import { useEmailHost } from "./use-email-host";

export function refreshEmailOverview(queryClient: QueryClient, scope: QueryScope, serverId: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: queryKeys.emailOverview(scope, serverId), exact: true });
}

export function emailInboxUnread(overview: EmailOverview): number {
  return overview.folders.reduce((total, folder) => (folder.role === "inbox" ? total + folder.unread : total), 0);
}

export function useEmailOverview(serverId: string, options?: { enabled?: boolean }) {
  const host = useEmailHost(serverId);
  const queryScope = useQueryScope();
  return useQuery({
    queryKey: queryKeys.emailOverview(queryScope, serverId),
    enabled: host !== null && options?.enabled !== false,
    retry: false,
    staleTime: 15_000,
    queryFn: () => {
      if (!host) throw new Error("Email is not available.");
      return host.overview();
    },
  });
}
