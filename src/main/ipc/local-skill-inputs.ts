import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { InstallLocalSkillInput, LocalSkillRevisionInput } from "@openbot/contracts/ipc";
import { z } from "zod";
import { installLocalSkillSchema, readSkillSchema } from "../../backend/agent/skill-tools";

const agentId = z.string().min(1).max(INPUT_LIMITS.identifier);
export const parseReadLocalSkill = (input: unknown): LocalSkillRevisionInput => {
  const { skillId, revision } = readSkillSchema.parse(input);
  return revision === undefined ? { skillId } : { skillId, revision };
};
export const parseInstallLocalSkill = (input: unknown): InstallLocalSkillInput =>
  installLocalSkillSchema.extend({ agentId }).parse(input);
