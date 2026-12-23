import { isDynamicRecord } from "../runtime-values";
import { PROVIDER_ACCOUNTS_ROUTES } from "./provider-accounts-v1";
import { teamRoutePathname } from "./route-pathname";
import { withUsageGroups } from "./usage-groups-v1";
import { withUsageReadFailedReason } from "./usage-read-failed-reason-v1";
import { withUsageReadFailed } from "./usage-read-failed-v1";
import { withUsageTertiary } from "./usage-tertiary-v1";
import type { TeamProtocolV8BaseJsonValue } from "./v8-base";

export const PROVIDER_ACCOUNT_USAGE_CAPABILITY = "provider-account-usage-v1";

export type ProviderAccountUsageMode = "send" | "receive" | "off";

export function providerAccountUsageSendMode(peerHasCapability: boolean): ProviderAccountUsageMode {
  return peerHasCapability ? "send" : "off";
}

export function isProviderAccountUsageRoute(path: string): boolean {
  return teamRoutePathname(path) === PROVIDER_ACCOUNTS_ROUTES.usage;
}

function requireReadFailedReasons(decoded: TeamProtocolV8BaseJsonValue, source: unknown): void {
  if (!isDynamicRecord(decoded) || !Array.isArray(decoded.limits)) return;
  if (!isDynamicRecord(source) || !Array.isArray(source.limits)) return;
  const sourceLimits: unknown[] = source.limits;
  decoded.limits.forEach((limit, index) => {
    const from = sourceLimits[index];
    if (!isDynamicRecord(from) || from.readFailedReason === undefined) return;
    if (isDynamicRecord(limit) && limit.readFailed === true && typeof from.readFailedReason === "string") return;
    throw new Error("Invalid usage read state.");
  });
}

export function withProviderAccountUsage(
  projected: TeamProtocolV8BaseJsonValue,
  source: unknown,
  mode: ProviderAccountUsageMode,
): TeamProtocolV8BaseJsonValue {
  if (mode === "off") return projected;
  const sending = mode === "send";
  const usage = withUsageReadFailed(
    withUsageGroups(withUsageTertiary(projected, source, sending), source, sending),
    source,
    sending,
  );
  if (!sending) requireReadFailedReasons(usage, source);
  return withUsageReadFailedReason(usage, source);
}
