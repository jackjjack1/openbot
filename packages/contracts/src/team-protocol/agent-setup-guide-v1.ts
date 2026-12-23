import { isDynamicRecord } from "../runtime-values";
import { TEAM_API_ROUTES } from "../team-api-routes";
import { teamRoutePathname } from "./route-pathname";
import type { TeamProtocolV8BaseJsonValue } from "./v8-base";

export const AGENT_SETUP_GUIDE_CAPABILITY = "agent-setup-guide-v1";

export function isAgentSummaryRoute(method: string, path: string): boolean {
  const route = teamRoutePathname(path);
  if (route === TEAM_API_ROUTES.agents.all) return method === "GET" || method === "POST";
  if (method === "PATCH") return /^\/v1\/agents\/[^/]+$/u.test(route);
  return (method === "PUT" || method === "DELETE") && /^\/v1\/agents\/[^/]+\/avatar$/u.test(route);
}

function withSetupGuide(agent: TeamProtocolV8BaseJsonValue, source: unknown): TeamProtocolV8BaseJsonValue {
  if (!isDynamicRecord(agent) || !isDynamicRecord(source) || source.id !== agent.id || source.setupGuide === undefined)
    return agent;
  if (source.setupGuide !== true) throw new Error("Invalid setup agent.");
  return { ...agent, setupGuide: true };
}

export function withAgentSetupGuide(
  projected: TeamProtocolV8BaseJsonValue,
  source: unknown,
): TeamProtocolV8BaseJsonValue {
  if (!Array.isArray(projected) || !Array.isArray(source)) return withSetupGuide(projected, source);
  const agents: unknown[] = source;
  return projected.map((agent, index) => withSetupGuide(agent, agents[index]));
}

export function withEventAgentSetupGuide(
  projected: TeamProtocolV8BaseJsonValue,
  source: unknown,
): TeamProtocolV8BaseJsonValue {
  if (!isDynamicRecord(projected) || !isDynamicRecord(source)) return projected;
  const key = projected.type === "bots-changed" ? "bots" : projected.type === "agents-changed" ? "agents" : null;
  if (!key || !Array.isArray(projected[key])) return projected;
  return { ...projected, [key]: withAgentSetupGuide(projected[key], source.bots ?? source.agents) };
}
