import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { accountScope } from "@/shared/lib/account-scope";
import type { ShortcutTarget } from "./shortcut-target";

type AgentChoice = ShortcutTarget & { startVoice?: boolean };

export const useShortcutAgent = create<{
  account: string | null;
  target: AgentChoice | null;
  saving: boolean;
  failed: boolean;
}>(() => ({ account: null, target: null, saving: false, failed: false }));

export function shortcutAccountKey(apiUrl: string, userId: string): string {
  return `openbot.shortcut-agent.v1.${accountScope(apiUrl, userId)}`;
}

let loading: string | null = null;

export function resetShortcutAgent(): void {
  loading = null;
  useShortcutAgent.setState({ account: null, target: null, saving: false, failed: false });
}

export async function loadShortcutAgent(apiUrl: string, userId: string): Promise<void> {
  const account = shortcutAccountKey(apiUrl, userId);
  if (useShortcutAgent.getState().account === account || loading === account) return;
  resetShortcutAgent();
  loading = account;
  let target: AgentChoice | null = null;
  try {
    const value = JSON.parse((await SecureStore.getItemAsync(account)) ?? "null");
    if (isDynamicRecord(value) && isString(value.serverId) && isString(value.agentId))
      target = { serverId: value.serverId, agentId: value.agentId, startVoice: value.startVoice === true };
  } catch {}
  if (loading !== account) return;
  loading = null;
  useShortcutAgent.setState({ account, target, failed: false });
}

export async function saveShortcutAgent(apiUrl: string, userId: string, target: AgentChoice | null): Promise<void> {
  const account = shortcutAccountKey(apiUrl, userId);
  const previous = useShortcutAgent.getState();
  if (previous.account !== account || previous.saving) return;
  const before = previous.target;
  useShortcutAgent.setState({ account, target, saving: true, failed: false });
  try {
    if (target) await SecureStore.setItemAsync(account, JSON.stringify(target));
    else await SecureStore.deleteItemAsync(account);
    if (useShortcutAgent.getState().account === account) useShortcutAgent.setState({ saving: false });
  } catch (error) {
    if (useShortcutAgent.getState().account === account) {
      useShortcutAgent.setState({ target: before, saving: false, failed: true });
    }
    throw error;
  }
}
