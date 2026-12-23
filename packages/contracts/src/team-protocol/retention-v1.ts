import { adminRoute, boolean, count, empty, fields, list, type OptionalRouteCodec, string } from "./admin-wire";

export const RETENTION_CAPABILITY = "retention-v1";

export const RETENTION_ROUTES = {
  settings: "/v1/admin/host/retention",
  update: "/v1/admin/host/retention/update",
  preview: "/v1/admin/host/retention/preview",
} as const;

const policy = fields({
  enabled: boolean,
  kinds: list(string(64), 16),
  archiveDays: count,
  deleteDays: count,
  files: boolean,
});
const counts = fields({ threads: count, memories: count, main: count, channels: count, runs: count });
const preview = fields({ archive: counts, delete: counts, files: count, fileBytes: count });

export const RETENTION_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [RETENTION_ROUTES.settings, adminRoute(empty, policy)],
  [RETENTION_ROUTES.update, adminRoute(policy, policy)],
  [RETENTION_ROUTES.preview, adminRoute(policy, preview)],
]);
