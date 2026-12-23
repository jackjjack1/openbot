import { adminRoute, empty, fields, identifier, list, nullable, type OptionalRouteCodec, string } from "./admin-wire";

export const CUSTOM_PROVIDER_UNREADABLE_CAPABILITY = "custom-provider-unreadable-v1";

export const CUSTOM_PROVIDER_UNREADABLE_ROUTES = {
  unreadableList: "/v1/admin/providers/custom-unreadable/list",
  unreadableRemove: "/v1/admin/providers/custom-unreadable/remove",
} as const;

const unreadable = list(fields({ key: identifier, name: nullable(string(80)) }), 256);

export const CUSTOM_PROVIDER_UNREADABLE_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [CUSTOM_PROVIDER_UNREADABLE_ROUTES.unreadableList, adminRoute(empty, unreadable)],
  [CUSTOM_PROVIDER_UNREADABLE_ROUTES.unreadableRemove, adminRoute(fields({ key: identifier }), unreadable)],
]);
