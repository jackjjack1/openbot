import { agentMentionRank } from "@openbot/contracts/agent-mention-rank";
import { type InstalledSkill, isHomeSkillId } from "@openbot/contracts/ipc";

const MENTION_ROWS = 8;

export interface MentionSkill {
  kind: "skill" | "mcp";
  id: string;
  name: string;
  description: string;
}

export function mentionSkillsFrom(
  skills: readonly InstalledSkill[],
  apps: readonly { id: string; name: string; enabled: boolean }[],
): MentionSkill[] {
  return [
    ...skills
      .filter((skill) => skill.enabled !== false && skill.state !== "needs-repair" && skill.problem === undefined)
      .map((skill) => ({
        kind: "skill" as const,
        id: skill.skillId,
        name: skill.name,
        description: skill.description ?? "",
      })),
    ...apps
      .filter((app) => app.enabled)
      .map((app) => ({ kind: "mcp" as const, id: app.id, name: app.name, description: "" })),
  ];
}

export function suggestMentionSkills(skills: readonly MentionSkill[], query: string): MentionSkill[] {
  const ranked = skills
    .flatMap((skill) => {
      const rank = agentMentionRank({ name: skill.name, title: "", description: skill.description }, query);
      return rank === null ? [] : [{ skill, rank, home: isHomeSkillId(skill.id) ? 1 : 0 }];
    })
    .sort((left, right) => left.rank - right.rank || left.home - right.home)
    .map(({ skill }) => skill);
  const rows = (kind: MentionSkill["kind"]) => ranked.filter((skill) => skill.kind === kind).slice(0, MENTION_ROWS);
  return [...rows("skill"), ...rows("mcp")];
}
