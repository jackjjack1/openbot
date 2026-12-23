import { createContext, useContext, useMemo } from "react";
import { openDashboardPage } from "@/features/dashboard/model/dashboard-selection";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";

export type OpenDashboardPage = (pageId: string) => void;

export interface MarkdownActions {
  disabled: boolean;
  state: (action: string) => "chosen" | "other" | null;
  choose: (action: string, label: string) => void;
}

export const DashboardPageLinkContext = createContext<OpenDashboardPage | undefined>(undefined);
export const MarkdownActionsContext = createContext<MarkdownActions | undefined>(undefined);

export function useDashboardPageLink(): OpenDashboardPage | undefined {
  return useContext(DashboardPageLinkContext);
}

export function useMarkdownActions(): MarkdownActions | undefined {
  return useContext(MarkdownActionsContext);
}

export function useDashboardPageOpener(serverId: string): OpenDashboardPage | undefined {
  const supported = useMobileWorkspaceSelector((workspace) => workspace.canUseDashboardPages(serverId));
  return useMemo(
    () => (supported ? (pageId: string) => openDashboardPage(serverId, pageId) : undefined),
    [serverId, supported],
  );
}
