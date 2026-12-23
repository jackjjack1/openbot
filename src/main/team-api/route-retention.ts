import { parseRetentionPolicy } from "@openbot/contracts/ipc";
import { RETENTION_CAPABILITY, RETENTION_ROUTES } from "@openbot/contracts/team-protocol/retention-v1";
import { sourceText } from "@openbot/i18n/source";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { TeamApiAdmin } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin } from "./request-helpers";

const PATHS: ReadonlySet<string> = new Set(Object.values(RETENTION_ROUTES));

export async function routeRetention(
  context: TeamApiRequestContext,
  admin: TeamApiAdmin | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST" || !PATHS.has(url.pathname)) return "unmatched";
  const setting = admin?.retention;
  if (!setting || !capabilities.has(RETENTION_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.retentionUnsupported"));
  requireAdmin(member);
  const body = await readJson(request);
  if (url.pathname === RETENTION_ROUTES.settings) return json(200, setting.get());
  const policy = parseRetentionPolicy(body);
  if (!policy) throw new HttpError(400, "Data retention settings are required.");
  if (url.pathname === RETENTION_ROUTES.preview) return json(200, await runCauseEffect(setting.preview(policy)));
  return json(200, await runCauseEffect(setting.set(policy)));
}
