import { type AgentProviderRef, isAgentProviderRef } from "@openbot/contracts/ipc";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export interface CleanupModelChoice {
  provider: AgentProviderRef;
  model: string;
}

interface CleanupPreference {
  enabled: boolean;
  choice: CleanupModelChoice | null;
  ready: boolean;
}

const KEY = "openbot.mobile.email-dictation-cleanup.v1";

export const useDictationCleanup = create<CleanupPreference>(() => ({ enabled: false, choice: null, ready: false }));

function choiceOf(value: unknown): CleanupModelChoice | null {
  if (typeof value !== "object" || value === null) return null;
  const provider = "provider" in value ? value.provider : null;
  const model = "model" in value ? value.model : null;
  return isAgentProviderRef(provider) && typeof model === "string" && model.length > 0 ? { provider, model } : null;
}

function savedPreference(value: unknown): Omit<CleanupPreference, "ready"> {
  if (typeof value !== "object" || value === null) return { enabled: false, choice: null };
  return { enabled: "enabled" in value && value.enabled === true, choice: choiceOf(value) };
}

function preferenceOf(stored: string | null): Omit<CleanupPreference, "ready"> {
  try {
    return savedPreference(JSON.parse(stored ?? "null"));
  } catch {
    return { enabled: false, choice: null };
  }
}

export async function loadDictationCleanup(): Promise<void> {
  if (useDictationCleanup.getState().ready) return;
  try {
    const stored = await SecureStore.getItemAsync(KEY);
    if (!useDictationCleanup.getState().ready) useDictationCleanup.setState(preferenceOf(stored));
  } finally {
    useDictationCleanup.setState({ ready: true });
  }
}

function persist(): void {
  const { enabled, choice } = useDictationCleanup.getState();
  void SecureStore.setItemAsync(
    KEY,
    JSON.stringify({ enabled, provider: choice?.provider ?? null, model: choice?.model ?? null }),
  ).catch(() => undefined);
}

export function setDictationCleanup(enabled: boolean): void {
  useDictationCleanup.setState({ enabled, ready: true });
  persist();
}

export function setDictationCleanupModel(choice: CleanupModelChoice | null): void {
  useDictationCleanup.setState({ choice, ready: true });
  persist();
}
