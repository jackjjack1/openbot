import { isDynamicRecord } from "../runtime-values";
import { TEAM_API_ROUTES } from "../team-api-routes";
import { teamRoutePathname } from "./route-pathname";

export const AGENT_QUIET_START_CAPABILITY = "agent-quiet-start-v1";

export function decodeAgentQuietStart(method: string, path: string, source: unknown): { quietStart?: true } {
  if (method !== "POST" || teamRoutePathname(path) !== TEAM_API_ROUTES.agents.all) return {};
  if (!isDynamicRecord(source) || source.quietStart === undefined) return {};
  if (source.quietStart !== true) throw new Error("Invalid quiet start.");
  return { quietStart: true };
}
