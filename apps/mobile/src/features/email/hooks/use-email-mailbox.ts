import { useQueryClient } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { useToast } from "heroui-native";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useStore } from "zustand";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  type EmailMailbox,
  emailMailbox,
  type MailboxState,
  type MailboxToaster,
  visibleThreads,
} from "@/features/email/model/email-mailbox-store";
import type { EmailListItem } from "@/features/email/model/email-model";
import { useEmailAccess } from "./use-email-access";
import { useEmailHost } from "./use-email-host";
import { refreshEmailOverview, useEmailOverview } from "./use-email-overview";

export function useEmailMailbox(serverId: string, { live = false }: { live?: boolean } = {}) {
  const scope = useQueryScope();
  const scopeKey = scope.map(String).join("\u001f");
  const mailbox = useMemo(() => emailMailbox(scopeKey, serverId), [scopeKey, serverId]);
  const host = useEmailHost(serverId);
  const access = useEmailAccess(serverId);
  const overview = useEmailOverview(serverId);
  const focused = useIsFocused();
  useEffect(() => {
    if (focused && access.disabled && router.canGoBack()) router.back();
  }, [access.disabled, focused]);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const latest = useRef({ queryClient, scope });
  useLayoutEffect(() => {
    latest.current = { queryClient, scope };
  });
  const toaster = useMemo<MailboxToaster>(
    () => ({
      show: (id, content) => {
        toast.show({
          id,
          label: content.label,
          ...(content.description === undefined ? {} : { description: content.description }),
          variant: content.variant ?? "default",
          ...(content.duration === undefined ? {} : { duration: content.duration }),
        });
      },
      hide: (id) => toast.hide(id),
    }),
    [toast],
  );
  useEffect(() => {
    mailbox.link({
      host,
      drafts: access.drafts,
      sync: access.sync,
      toaster,
      refreshOverview: () => {
        void refreshEmailOverview(latest.current.queryClient, latest.current.scope, serverId);
      },
    });
  }, [mailbox, host, access.drafts, access.sync, toaster, serverId]);
  useEffect(() => {
    if (host) mailbox.receiveOverview(overview.data);
  }, [mailbox, host, overview.data]);
  useEffect(() => (live && host ? mailbox.retain() : undefined), [mailbox, live, host]);
  return { mailbox, access, host, overviewQuery: overview };
}

export function useMailboxState<T>(mailbox: EmailMailbox, selector: (state: MailboxState) => T): T {
  return useStore(mailbox.store, selector);
}

export function useVisibleThreads(mailbox: EmailMailbox): EmailListItem[] {
  const threads = useMailboxState(mailbox, (state) => state.threads);
  const filter = useMailboxState(mailbox, (state) => state.filter);
  const sender = useMailboxState(mailbox, (state) => state.sender);
  const keptUnread = useMailboxState(mailbox, (state) => state.keptUnread);
  return useMemo(
    () => visibleThreads({ ...mailbox.store.getState(), threads, filter, sender, keptUnread }),
    [mailbox, threads, filter, sender, keptUnread],
  );
}
