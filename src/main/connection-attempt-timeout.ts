import { getDefaultAutoSelectFamilyAttemptTimeout, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

const SLOW_NETWORK_ATTEMPT_TIMEOUT_MS = 1_000;

export function allowSlowConnectionAttempts(): void {
  if (getDefaultAutoSelectFamilyAttemptTimeout() >= SLOW_NETWORK_ATTEMPT_TIMEOUT_MS) return;
  setDefaultAutoSelectFamilyAttemptTimeout(SLOW_NETWORK_ATTEMPT_TIMEOUT_MS);
}
