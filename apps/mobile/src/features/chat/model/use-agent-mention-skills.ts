import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { chatSkillsQuery } from "@/features/agents/model/agent-skills-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { useMcpServerList } from "@/features/servers/model/use-server-mcp";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { type MentionSkill, mentionSkillsFrom } from "./mention-skills";

const NO_SKILLS: readonly MentionSkill[] = [];

export function useAgentMentionSkills(agentId: string, serverId: string, online: boolean): readonly MentionSkill[] {
  const { loadAgentSkills } = useMobileWorkspaceActions();
  const queryScope = useQueryScope();
  const { list: apps } = useMcpServerList(serverId);
  const skills = useQuery({
    ...chatSkillsQuery(queryScope, serverId, agentId, loadAgentSkills),
    enabled: online,
    staleTime: 60_000,
    retry: false,
  });
  return useMemo(() => {
    const tools = mentionSkillsFrom(skills.data ?? [], apps.data ?? []);
    return tools.length > 0 ? tools : NO_SKILLS;
  }, [skills.data, apps.data]);
}
