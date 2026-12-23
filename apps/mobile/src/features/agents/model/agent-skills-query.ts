import type { InstalledSkill } from "@openbot/contracts/ipc";
import { type QueryScope, queryKeys } from "../../workspace/model/query-keys";

type LoadAgentSkills = (agentId: string, serverId: string, manage?: boolean) => Promise<InstalledSkill[] | null>;

function userAssignedSkills(skills: InstalledSkill[]): InstalledSkill[] {
  return skills
    .filter(
      (skill) =>
        skill.origin !== "managed" && skill.slug !== "openbot-site-hosting" && skill.skillId !== "openbot-site-hosting",
    )
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function agentSkillsQuery(
  scope: QueryScope,
  serverId: string,
  agentId: string,
  manage: boolean,
  loadAgentSkills: LoadAgentSkills,
) {
  return {
    queryKey: queryKeys.agentSkills(scope, serverId, agentId, manage),
    queryFn: async () => {
      const installed = await loadAgentSkills(agentId, serverId, manage);
      return installed && userAssignedSkills(installed);
    },
  };
}

export function chatSkillsQuery(
  scope: QueryScope,
  serverId: string,
  agentId: string,
  loadAgentSkills: LoadAgentSkills,
) {
  return agentSkillsQuery(scope, serverId, agentId, false, loadAgentSkills);
}
