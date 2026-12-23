import { useMemo } from "react";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { useEmailEntry } from "./use-email-access";

export function useEmailHost(serverId: string): MobileEmailHost | null {
  const { emailHost } = useMobileWorkspaceActions();
  const available = useEmailEntry(serverId) === "enabled";
  return useMemo(() => (available ? emailHost(serverId) : null), [available, emailHost, serverId]);
}
