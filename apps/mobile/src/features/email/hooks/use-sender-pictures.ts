import { runTeamEffect } from "@openbot/team-client";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useMobileSession, useQueryScope } from "@/features/auth/context/mobile-session-context";
import { type SenderPictures, senderPictures } from "@/features/email/model/email-model";
import { useRemoteChatContent } from "@/features/servers/model/use-remote-chat-content";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

const MEMBERS_FRESH_MS = 10 * 60_000;

function absoluteUrl(path: string, base: string | undefined): string | null {
  if (!base) return null;
  try {
    return new URL(path, base).toString();
  } catch {
    return null;
  }
}

export function useSenderPictures(serverId: string): SenderPictures {
  const remoteContent = useRemoteChatContent(serverId);
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl;
  const queryScope = useQueryScope();
  const { teamDirectory } = useMobileWorkspaceActions();
  const joined = useMobileWorkspaceSelector((workspace) => workspace.servers.some((server) => server.id === serverId));
  const members = useQuery({
    queryKey: queryKeys.serverMembers(queryScope, serverId),
    enabled: joined,
    retry: false,
    staleTime: MEMBERS_FRESH_MS,
    queryFn: () => runTeamEffect(teamDirectory.listMembers(serverId)),
  });
  return useMemo(() => {
    const avatars = new Map<string, string>();
    for (const member of members.data ?? []) {
      if (member.status !== "active" || !member.avatarUrl) continue;
      const url = absoluteUrl(member.avatarUrl, apiUrl);
      if (url) avatars.set(member.email.trim().toLowerCase(), url);
    }
    return senderPictures(avatars, remoteContent);
  }, [members.data, apiUrl, remoteContent]);
}
