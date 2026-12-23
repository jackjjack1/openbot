import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { useQuery } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { clearEmailMailbox } from "@/features/email/model/email-mailbox-store";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { serverRowState } from "@/features/workspace/model/server-row-state";
import { showsOnline } from "@/features/workspace/model/server-status";

export interface EmailAccess {
  available: boolean;
  disabled: boolean;
  multipleAccounts: boolean;
  online: boolean;
  canManage: boolean;
  suggest: boolean;
  files: boolean;
  templates: boolean;
  drafts: boolean;
  order: boolean;
  sync: boolean;
  bcc: boolean;
  cards: boolean;
}

export function canConnectAccount(access: EmailAccess, count: number) {
  return access.canManage && (count === 0 || (access.multipleAccounts && count < EMAIL_LIMITS.accounts));
}

function useEmailSettings(serverId: string) {
  const { emailHost } = useMobileWorkspaceActions();
  const scope = useQueryScope();
  const row = useMobileWorkspaceSelector((workspace) =>
    serverRowState(workspace, serverId, (checks) => checks.canUseEmail(serverId)),
  );
  const settings = useQuery({
    queryKey: queryKeys.emailSettings(scope, serverId),
    enabled: row === "enabled",
    staleTime: 15_000,
    retry: false,
    queryFn: async ({ client, signal }) => {
      const result = await emailHost(serverId).settings();
      if (!result.enabled && !signal.aborted) {
        clearEmailMailbox(scope.map(String).join("\u001f"), serverId);
        for (const queryKey of [
          queryKeys.emailOverview(scope, serverId),
          queryKeys.emailTemplates(scope, serverId),
          queryKeys.emailSignatureCards(scope, serverId),
          queryKeys.emailComposeThread(scope, serverId),
        ])
          client.removeQueries({ queryKey });
      }
      return result;
    },
  });
  return { row, enabled: settings.isError ? undefined : settings.data?.enabled };
}

export function useEmailEntry(serverId: string) {
  const { row, enabled } = useEmailSettings(serverId);
  return enabled ? row : "hidden";
}

export function useEmailAccess(serverId: string): EmailAccess {
  const online = useMobileWorkspaceSelector((workspace) =>
    showsOnline(workspace.servers.find((server) => server.id === serverId)),
  );
  const { row, enabled } = useEmailSettings(serverId);
  const multipleAccounts = useMobileWorkspaceSelector((workspace) => workspace.canAddEmailAccounts(serverId));
  const canManage = useMobileWorkspaceSelector((workspace) => workspace.canManageEmail(serverId));
  const suggest = useMobileWorkspaceSelector((workspace) => workspace.canSuggestEmailReplies(serverId));
  const files = useMobileWorkspaceSelector((workspace) => workspace.canAttachEmailFiles(serverId));
  const templates = useMobileWorkspaceSelector((workspace) => workspace.canUseEmailTemplates(serverId));
  const drafts = useMobileWorkspaceSelector((workspace) => workspace.canUseEmailDrafts(serverId));
  const order = useMobileWorkspaceSelector((workspace) => workspace.canOrderEmail(serverId));
  const sync = useMobileWorkspaceSelector((workspace) => workspace.canFollowEmailSync(serverId));
  const bcc = useMobileWorkspaceSelector((workspace) => workspace.canSendEmailBcc(serverId));
  const cards = useMobileWorkspaceSelector((workspace) => workspace.canUseEmailSignatureCards(serverId));
  return {
    available: row === "enabled" && enabled === true,
    disabled: enabled === false,
    multipleAccounts,
    online,
    canManage,
    suggest,
    files,
    templates,
    drafts,
    order,
    sync,
    bcc,
    cards,
  };
}
