import type { AgentProviderId } from "@openbot/contracts/agent-providers";
import { isFixedSourceText, matchingSourceKeys, sourceText } from "@openbot/i18n/source";
import { AgentSettingsRefused } from "./agent-settings-refused";
import { providerLabel } from "./thread-items";

export const PROVIDER_MISSING_KEYS: ReadonlySet<string> = new Set([
  "error.provider.codexMissing",
  "error.provider.claudeMissing",
  "error.provider.grokMissing",
  "error.provider.opencodeMissing",
  "error.provider.antigravityMissing",
  "error.provider.cursorMissing",
  "error.provider.clineMissing",
  "error.provider.kimiMissing",
  "error.provider.hermesMissing",
  "error.provider.nativeMissing",
]);

const PROVIDER_CANNOT_RUN_KEYS: ReadonlySet<string> = new Set([
  ...PROVIDER_MISSING_KEYS,
  "error.provider.off",
  "error.provider.noModelNamed",
  "error.agent.noStartingModelInSettings",
]);

export function newAgentRefusal(
  cause: unknown,
  signedOutProvider: AgentProviderId | null,
): AgentSettingsRefused | null {
  const reason = cause instanceof Error ? cause.message : "";
  const providerCannotRun = matchingSourceKeys(reason).some((key) => PROVIDER_CANNOT_RUN_KEYS.has(key));
  if (providerCannotRun || (signedOutProvider !== null && isFixedSourceText(reason)))
    return new AgentSettingsRefused(reason);
  if (signedOutProvider !== null)
    return new AgentSettingsRefused(
      sourceText("error.agent.providerNotConnected", { provider: providerLabel(signedOutProvider) }),
    );
  return null;
}
