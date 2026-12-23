import { adminRoute, fields, identifier, nullable, type OptionalRouteCodec, string } from "./admin-wire";

export const WORKSPACE_PATH_FIND_CAPABILITY = "workspace-path-find-v1";
export const WORKSPACE_PATH_FIND_ROUTE = "/v1/workspace-path/find";

const path = string(4_096);

export const WORKSPACE_PATH_FIND_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [WORKSPACE_PATH_FIND_ROUTE, adminRoute(fields({ agentId: identifier, path }), fields({ path: nullable(path) }))],
]);
