import { avatarHeadColor } from "../../bloub-avatar";
import type { AgentProfile } from "../../data";

type TintedAgent = Pick<AgentProfile, "avatarSeed" | "avatarHue"> &
  Partial<Pick<AgentProfile, "avatarColor" | "avatarUrl">>;

export function agentTint(agent: TintedAgent): string | undefined {
  return agent.avatarUrl ? undefined : avatarHeadColor(agent.avatarSeed, agent.avatarHue, agent.avatarColor ?? null);
}
