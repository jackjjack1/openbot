import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  WORKSPACE_DIRECTORY_CAPABILITY,
  WORKSPACE_DIRECTORY_ROUTES,
} from "@openbot/contracts/team-protocol/workspace-directory-v1";
import {
  WORKSPACE_PATH_FIND_CAPABILITY,
  WORKSPACE_PATH_FIND_ROUTE,
} from "@openbot/contracts/team-protocol/workspace-path-find-v1";
import { sourceText } from "@openbot/i18n/source";
import { runCauseEffect } from "../../backend/effect-boundary";
import { WorkspacePathRefused } from "../../backend/workspace-paths";
import type { TeamApiAgents } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, stringField } from "./request-helpers";

const REFUSED_STATUS = { missing: 404, outside: 404, "not-file": 400, "not-directory": 400 } as const;

export function rethrowWorkspacePathError(error: unknown): never {
  throw error instanceof WorkspacePathRefused
    ? new HttpError(REFUSED_STATUS[error.reason], error.memberMessage)
    : error;
}

export async function routeWorkspaceDirectory(
  context: TeamApiRequestContext,
  agents: Pick<TeamApiAgents, "listWorkspaceDirectory" | "listAgents">,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json } = context;
  if (method !== "POST" || url.pathname !== WORKSPACE_DIRECTORY_ROUTES.list) return "unmatched";
  if (!capabilities.has(WORKSPACE_DIRECTORY_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.workspaceDirectoryUnsupported"));
  const { agentId, path } = await readWorkspacePath(request, agents, hiddenAgentIds);
  try {
    return json(200, await runCauseEffect(agents.listWorkspaceDirectory(agentId, path)));
  } catch (error) {
    rethrowWorkspacePathError(error);
  }
}

export async function routeWorkspacePathFind(
  context: TeamApiRequestContext,
  agents: Pick<TeamApiAgents, "findWorkspacePath" | "listAgents">,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json } = context;
  if (
    method !== "POST" ||
    url.pathname !== WORKSPACE_PATH_FIND_ROUTE ||
    !capabilities.has(WORKSPACE_PATH_FIND_CAPABILITY)
  )
    return "unmatched";
  const { agentId, path } = await readWorkspacePath(request, agents, hiddenAgentIds);
  return json(200, { path: await runCauseEffect(agents.findWorkspacePath(agentId, path)) });
}

async function readWorkspacePath(
  request: TeamApiRequestContext["request"],
  agents: Pick<TeamApiAgents, "listAgents">,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<{ agentId: string; path: string }> {
  const body = await readJson(request);
  const agentId = stringField(body, "agentId");
  const path = stringField(body, "path", false, INPUT_LIMITS.path);
  if (hiddenAgentIds.has(agentId) || !agents.listAgents().some((agent) => agent.id === agentId))
    throw new HttpError(404, sourceText("error.team.agentNotFound"));
  return { agentId, path };
}
