import { agentProviderName, type ClientAgentModelOption, isAgentProvider } from "@openbot/contracts/ipc";
import { useQuery } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import type { CleanupModelChoice } from "./dictation-cleanup";

export interface ProviderModels {
  name: string;
  models: ClientAgentModelOption[];
}

export function sameChoice(choice: CleanupModelChoice | null, model: ClientAgentModelOption): boolean {
  return choice !== null && choice.provider === model.provider && choice.model === model.id;
}

export function providerModels(
  models: readonly ClientAgentModelOption[],
  choice: CleanupModelChoice | null,
): ProviderModels[] {
  const grouped = new Map<string, ClientAgentModelOption[]>();
  for (const model of models) {
    if (!isAgentProvider(model.provider)) continue;
    const listed = model.listing !== "kept" && model.listing !== "older";
    if (!listed && !sameChoice(choice, model)) continue;
    const group = grouped.get(model.provider) ?? [];
    if (!group.some((entry) => entry.id === model.id)) group.push(model);
    grouped.set(model.provider, group);
  }
  return [...grouped].map(([provider, list]) => ({
    name: isAgentProvider(provider) ? agentProviderName(provider) : provider,
    models: list,
  }));
}

export function matchingModels(groups: readonly ProviderModels[], search: string): ProviderModels[] {
  const words = search.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...groups];
  return groups.flatMap((group) => {
    const models = group.models.filter((model) => {
      const text = `${model.name} ${model.id} ${group.name}`.toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    });
    return models.length > 0 ? [{ name: group.name, models }] : [];
  });
}

export function useCleanupModels(serverId: string | undefined) {
  const workspace = useMobileWorkspaceActions();
  const queryScope = useQueryScope();
  return useQuery({
    queryKey: queryKeys.agentModels(queryScope, serverId ?? ""),
    queryFn: () => workspace.loadAgentModels(serverId ?? ""),
    enabled: Boolean(serverId),
    retry: false,
  });
}
