import type { DashboardPageAction, DashboardPageList, DashboardPageView } from "@openbot/contracts/ipc";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { showFailureAlert } from "@/features/analytics/failure-reports";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { showsOnline } from "@/features/workspace/model/server-status";
import { currentText } from "@/shared/lib/text";

function useDashboardPagesAccess(serverId: string): { supported: boolean; online: boolean } {
  const supported = useMobileWorkspaceSelector((workspace) => workspace.canUseDashboardPages(serverId));
  const online = useMobileWorkspaceSelector((workspace) =>
    showsOnline(workspace.servers.find((server) => server.id === serverId)),
  );
  return { supported, online };
}

export function useDashboardPageList(serverId: string) {
  const queryScope = useQueryScope();
  const { loadDashboardPages } = useMobileWorkspaceActions();
  const { supported, online } = useDashboardPagesAccess(serverId);
  const query = useQuery({
    queryKey: queryKeys.serverDashboardPageList(queryScope, serverId),
    queryFn: () => loadDashboardPages(serverId),
    enabled: online && supported,
    retry: false,
    staleTime: 0,
  });
  return { supported, query };
}

export function useDashboardPage(serverId: string, pageId: string | null) {
  const queryScope = useQueryScope();
  const queryClient = useQueryClient();
  const { loadDashboardPage } = useMobileWorkspaceActions();
  const { supported, online } = useDashboardPagesAccess(serverId);
  const query = useQuery({
    queryKey: queryKeys.serverDashboardPage(queryScope, serverId, pageId ?? ""),
    queryFn: () => loadDashboardPage(pageId ?? "", serverId),
    enabled: online && supported && pageId !== null,
    retry: false,
    staleTime: 0,
  });
  const missing = pageId !== null && query.data === null;
  useEffect(() => {
    if (!missing) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.serverDashboardPageList(queryScope, serverId) });
  }, [missing, queryClient, queryScope, serverId]);
  return query;
}

export function useDashboardPageChange(serverId: string) {
  const queryScope = useQueryScope();
  const queryClient = useQueryClient();
  const { changeDashboardPages } = useMobileWorkspaceActions();
  return useCallback(
    async (action: DashboardPageAction): Promise<DashboardPageList> => {
      const listKey = queryKeys.serverDashboardPageList(queryScope, serverId);
      await queryClient.cancelQueries({ queryKey: listKey, exact: true });
      const before = queryClient.getQueryData<DashboardPageList>(listKey);
      if (before) queryClient.setQueryData(listKey, withPendingChange(before, action));
      try {
        const list = await changeDashboardPages(action, serverId);
        queryClient.setQueryData<DashboardPageList>(listKey, (current) =>
          current && current.revision > list.revision ? current : list,
        );
        if (action.type !== "remove")
          void queryClient.invalidateQueries({
            queryKey: queryKeys.serverDashboardPage(queryScope, serverId, action.pageId),
          });
        return list;
      } catch (error) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.serverDashboardPages(queryScope, serverId) });
        throw error;
      }
    },
    [changeDashboardPages, queryClient, queryScope, serverId],
  );
}

function withPendingChange(list: DashboardPageList, action: DashboardPageAction): DashboardPageList {
  if (action.type === "set-main") return { ...list, mainPageId: action.pageId };
  if (action.type !== "set-icon") return list;
  return {
    ...list,
    pages: list.pages.map((page) => {
      if (page.id !== action.pageId) return page;
      const { icon: _previous, ...rest } = page;
      return action.icon === null ? rest : { ...rest, icon: action.icon };
    }),
  };
}

export function publishAction(page: DashboardPageView, password?: string | null): DashboardPageAction {
  return {
    type: "publish",
    pageId: page.id,
    expectedUpdatedAt: page.updatedAt,
    expectedPublishedAt: page.publishedAt ?? null,
    ...(password === undefined ? {} : { password }),
  };
}

export function showDashboardPageFailure(error: unknown): void {
  const { t, errorMessage } = currentText();
  showFailureAlert(error, "other", t("dashboard.error.change"), errorMessage(error, t("dashboard.error.tryAgain")));
}
