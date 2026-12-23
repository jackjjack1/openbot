import { EMAIL_EMPTY_TEMPLATE_LIBRARY, type EmailSignatureCardEntry } from "@openbot/contracts/ipc";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { subscribeEmailEvents } from "@/features/email/model/email-events";
import { type QueryScope, queryKeys } from "@/features/workspace/model/query-keys";
import { useEmailAccess } from "./use-email-access";
import { useEmailHost } from "./use-email-host";

const NO_CARDS: readonly EmailSignatureCardEntry[] = [];

async function refreshEmailTemplates(queryClient: QueryClient, scope: QueryScope, serverId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.emailTemplates(scope, serverId), exact: true }),
    queryClient.invalidateQueries({ queryKey: queryKeys.emailSignatureCards(scope, serverId), exact: true }),
  ]);
}

export function useEmailTemplates(serverId: string) {
  const host = useEmailHost(serverId);
  const { templates, cards } = useEmailAccess(serverId);
  const queryScope = useQueryScope();
  const queryClient = useQueryClient();
  const enabled = host !== null && templates;
  const query = useQuery({
    queryKey: queryKeys.emailTemplates(queryScope, serverId),
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: () => {
      if (!host) throw new Error("Email is not available.");
      return host.templates();
    },
  });
  const cardsEnabled = enabled && cards;
  const cardsQuery = useQuery({
    queryKey: queryKeys.emailSignatureCards(queryScope, serverId),
    enabled: cardsEnabled,
    retry: false,
    staleTime: 60_000,
    queryFn: () => {
      if (!host) throw new Error("Email is not available.");
      return host.signatureCards();
    },
  });
  useEffect(
    () =>
      subscribeEmailEvents((eventServerId, event) => {
        if (eventServerId !== serverId) return;
        if (event.type === "templates" || event.type === "resync")
          void refreshEmailTemplates(queryClient, queryScope, serverId);
      }),
    [queryClient, queryScope, serverId],
  );
  return {
    ...query,
    library: enabled ? (query.data ?? EMAIL_EMPTY_TEMPLATE_LIBRARY) : EMAIL_EMPTY_TEMPLATE_LIBRARY,
    signatureCards: cardsEnabled ? (cardsQuery.data?.cards ?? NO_CARDS) : NO_CARDS,
  };
}
