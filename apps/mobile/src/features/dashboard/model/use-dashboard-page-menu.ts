import type { DashboardPageAction, DashboardPageView } from "@openbot/contracts/ipc";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { copyToClipboard } from "@/features/chat/components/use-copy-message";
import type { MenuAction } from "@/shared/components/menu-view";
import { haptics } from "@/shared/lib/haptics";
import { showConfirmSheet } from "@/shared/lib/state-feedback";
import { useText } from "@/shared/lib/text";
import { leaveDashboardPage } from "./dashboard-selection";
import { publishAction, showDashboardPageFailure, useDashboardPageChange } from "./use-dashboard-pages";

export function useDashboardPageMenu({
  serverId,
  page,
  agentName,
  main,
  canPublish: publishAllowed,
  readOnly,
  onOpenChat,
}: {
  serverId: string;
  page: DashboardPageView | null;
  agentName: string | undefined;
  main: boolean;
  canPublish: boolean;
  readOnly: boolean;
  onOpenChat: () => void;
}): { actions: readonly MenuAction[]; onAction: (id: string) => void } {
  const { t } = useText();
  const change = useDashboardPageChange(serverId);
  const [publishing, setPublishing] = useState<string | null>(null);
  const busy = page !== null && publishing === page.id;
  const canPublish = publishAllowed && !readOnly && !busy;

  const actions = useMemo<MenuAction[]>(() => {
    if (!page) return [];
    const published = page.publicUrl !== undefined;
    return [
      ...(agentName
        ? [{ id: "chat", title: t("dashboard.doc.openChat", { agent: agentName }), image: "bubble.left" } as const]
        : []),
      ...(main || readOnly ? [] : [{ id: "main", title: t("dashboard.doc.makeMain"), image: "star" } as const]),
      ...(readOnly ? [] : [{ id: "icon", title: t("dashboard.doc.icon"), image: "square.grid.2x2" } as const]),
      ...(published ? [{ id: "copy", title: t("dashboard.doc.copyPublicLink"), image: "link" } as const] : []),
      ...(canPublish && !published
        ? [{ id: "publish", title: t("dashboard.doc.publish"), image: "globe" } as const]
        : []),
      ...(canPublish && page.publicOutdated
        ? [{ id: "update", title: t("dashboard.doc.updatePublic"), image: "arrow.clockwise" } as const]
        : []),
      ...(canPublish && published
        ? [
            {
              id: "password",
              title: page.protected ? t("dashboard.doc.password.change") : t("dashboard.doc.password.set"),
              image: "lock",
            } as const,
          ]
        : []),
      ...(readOnly || busy || !published
        ? []
        : [{ id: "unpublish", title: t("dashboard.doc.unpublish"), image: "eye.slash" } as const]),
      ...(readOnly
        ? []
        : [
            {
              id: "remove",
              title: t("dashboard.doc.remove"),
              image: "trash",
              attributes: { destructive: true },
            } as const,
          ]),
    ];
  }, [page, agentName, main, readOnly, canPublish, busy, t]);

  const run = async (action: DashboardPageAction): Promise<boolean> => {
    try {
      await change(action);
      void haptics.notification("success");
      return true;
    } catch (error) {
      showDashboardPageFailure(error);
      return false;
    }
  };
  const settle = async (pageId: string, action: DashboardPageAction) => {
    setPublishing(pageId);
    await run(action);
    setPublishing((current) => (current === pageId ? null : current));
  };
  const confirm = (title: string, message: string, label: string, onConfirm: () => void) =>
    showConfirmSheet(title, message, [
      { text: t("common.cancel"), style: "cancel" },
      { text: label, style: "destructive", onPress: onConfirm },
    ]);

  const onAction = (id: string) => {
    if (!page) return;
    const { id: pageId, title } = page;
    switch (id) {
      case "chat":
        onOpenChat();
        return;
      case "main":
        void run({ type: "set-main", pageId });
        return;
      case "icon":
        router.push({ pathname: "/dashboard-icon", params: { serverId, pageId } });
        return;
      case "copy":
        if (page.publicUrl) void copyToClipboard(page.publicUrl, "mobile.browser.notice.copyLinkFailed", t);
        return;
      case "publish":
      case "password":
        router.push({ pathname: "/dashboard-publish", params: { serverId, pageId } });
        return;
      case "update":
        void settle(pageId, publishAction(page));
        return;
      case "unpublish":
        confirm(
          t("dashboard.doc.unpublishConfirm.title", { title }),
          t("dashboard.doc.unpublishConfirm.text"),
          t("dashboard.doc.unpublish"),
          () => void settle(pageId, { type: "unpublish", pageId }),
        );
        return;
      case "remove":
        confirm(
          t("dashboard.doc.removeConfirm.title", { title }),
          t("dashboard.doc.removeConfirm.text"),
          t("common.delete"),
          () => {
            void run({ type: "remove", pageId }).then((removed) => {
              if (removed) leaveDashboardPage(serverId, pageId);
            });
          },
        );
        return;
    }
  };
  return { actions, onAction };
}
