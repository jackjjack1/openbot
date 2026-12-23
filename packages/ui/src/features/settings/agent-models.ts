import { isKnownAgentProvider } from "@openbot/contracts/agent-providers";
import {
  type AgentPendingRuntime,
  type AgentProviderId,
  type AgentReasoningEffort,
  type AgentStatus,
  agentNextProviderAccountId,
  type ClientAgentModelOption,
  type ClientAgentSummary,
  type CustomProviderSummary,
  DEFAULT_PROVIDER_ACCOUNT_ID,
  type UpdateAgentInput,
  workspaceAccessEnforced,
} from "@openbot/contracts/ipc";
import { findModelOption } from "../../components/provider-accounts";

export type AgentModelsAgent = Pick<
  ClientAgentSummary,
  | "id"
  | "name"
  | "title"
  | "avatarSeed"
  | "avatarHue"
  | "avatarUrl"
  | "provider"
  | "model"
  | "reasoningEffort"
  | "providerAccountId"
  | "pendingRuntime"
  | "access"
>;

export interface AgentModelsCatalog {
  models: ClientAgentModelOption[];
  status: AgentStatus;
  customProviders?: readonly CustomProviderSummary[] | undefined;
}

export interface AgentModelTarget {
  provider: AgentProviderId;
  model: string;
  reasoningEffort: AgentReasoningEffort;
}

export interface AgentModelGroup {
  key: string;
  name: string;
  agents: AgentModelsAgent[];
}

export type AgentModelChange = Pick<UpdateAgentInput, "agentId" | "reasoningEffort" | "providerAccountId"> &
  (Pick<AgentModelTarget, "provider" | "model"> | { provider?: never; model?: never });

export function nextAgentRuntime(agent: AgentModelsAgent) {
  return agent.pendingRuntime ?? agent;
}

export function agentModelKey(agent: AgentModelsAgent): string {
  const { provider, model } = nextAgentRuntime(agent);
  return `${provider}:${model}`;
}

export function agentRuntimeKey(agent: AgentModelsAgent): string {
  const { reasoningEffort, providerAccountId } = nextAgentRuntime(agent);
  return [agentModelKey(agent), reasoningEffort, providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID].join(":");
}

function agentTarget(agent: AgentModelsAgent): AgentModelTarget | null {
  const { provider, model, reasoningEffort } = nextAgentRuntime(agent);
  return isKnownAgentProvider(provider) ? { provider, model, reasoningEffort } : null;
}

export function modelOptionOf(catalog: AgentModelsCatalog, provider: string, model: string) {
  return findModelOption(catalog.models, catalog.status.providers, provider, model);
}

export function supportedEffort(
  option: ClientAgentModelOption | undefined,
  effort: AgentReasoningEffort,
): AgentReasoningEffort {
  if (!option || option.supportedReasoningEfforts.includes(effort)) return effort;
  return option.defaultReasoningEffort;
}

export function agentModelGroups(agents: readonly AgentModelsAgent[], catalog: AgentModelsCatalog): AgentModelGroup[] {
  const groups = new Map<string, AgentModelGroup>();
  for (const agent of agents) {
    const { provider, model } = nextAgentRuntime(agent);
    const key = agentModelKey(agent);
    const group = groups.get(key);
    if (group) group.agents.push(agent);
    else groups.set(key, { key, name: modelOptionOf(catalog, provider, model)?.name ?? model, agents: [agent] });
  }
  return [...groups.values()].sort((left, right) => right.agents.length - left.agents.length);
}

export function newestModelTarget(
  agents: readonly AgentModelsAgent[],
  catalog: AgentModelsCatalog,
): AgentModelTarget | null {
  const current = agents.map(agentTarget).find((target) => target !== null);
  if (!current) return null;
  const newest = catalog.models.find((option) => option.provider === current.provider && option.listing !== "kept");
  if (!newest) return current;
  return { ...current, model: newest.id, reasoningEffort: supportedEffort(newest, current.reasoningEffort) };
}

export function splitByTarget(
  agents: readonly AgentModelsAgent[],
  target: AgentModelTarget,
  catalog: AgentModelsCatalog,
) {
  const blocksFolderAgents = Boolean(modelOptionOf(catalog, target.provider, target.model)?.workspaceOnlyUnavailable);
  const changing: AgentModelsAgent[] = [];
  let unchanged = 0;
  let blocked = 0;
  for (const agent of agents) {
    const current = nextAgentRuntime(agent);
    if (usesTarget(agent, target)) unchanged++;
    else if (blocksFolderAgents && workspaceAccessEnforced(agent) && current.provider !== target.provider) blocked++;
    else changing.push(agent);
  }
  return { changing, unchanged, blocked };
}

export function restoreAgentModel(agent: AgentModelsAgent): AgentModelChange | null {
  const target = agentTarget(agent);
  if (!target) return null;
  const providerAccountId = agentNextProviderAccountId(agent) ?? (agent.providerAccountId ? null : undefined);
  return { agentId: agent.id, ...target, ...(providerAccountId === undefined ? {} : { providerAccountId }) };
}

export function usesTarget(agent: AgentModelsAgent, target: AgentModelTarget): boolean {
  const next = nextAgentRuntime(agent);
  return (
    next.provider === target.provider && next.model === target.model && next.reasoningEffort === target.reasoningEffort
  );
}

export function withAgentModelChange<Agent extends AgentModelsAgent>(agent: Agent, change: AgentModelChange): Agent {
  const current = agentTarget(agent);
  const provider = change.provider ?? current?.provider;
  if (!provider) return agent;
  const keptAccount = provider === current?.provider ? agentNextProviderAccountId(agent) : undefined;
  const account = change.providerAccountId === undefined ? keptAccount : change.providerAccountId;
  const pendingRuntime: AgentPendingRuntime = {
    provider,
    model: change.model ?? nextAgentRuntime(agent).model,
    reasoningEffort: change.reasoningEffort ?? nextAgentRuntime(agent).reasoningEffort,
    ...(account ? { providerAccountId: account } : {}),
  };
  return { ...agent, pendingRuntime };
}
