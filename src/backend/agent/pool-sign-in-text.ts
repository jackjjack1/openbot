import type { AgentProviderId } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { redactText } from "@openbot/logging";
import { providerLabel } from "./thread-items";

export type PoolAccountBlock = "left-out" | "usage-limit" | "other";

const ACCOUNT_NAME_LIMIT = 40;

export function poolSignInText(input: {
  provider: AgentProviderId;
  label: string | null;
  blocks: readonly PoolAccountBlock[];
  limitEndsAt: number | null;
}): string {
  const provider = providerLabel(input.provider);
  const reason = blockReason(input.blocks, input.limitEndsAt);
  const account = shortName(input.label);
  return account
    ? sourceText("error.provider.poolSignedOutNamed", { provider, account, reason })
    : sourceText("error.provider.poolSignedOut", { provider, reason });
}

function blockReason(blocks: readonly PoolAccountBlock[], limitEndsAt: number | null): string {
  if (blocks.length === 0 || blocks.includes("other")) return sourceText("error.provider.poolNoneReady");
  if (!blocks.includes("usage-limit")) return sourceText("error.provider.poolLeftOut");
  if (blocks.includes("left-out")) return sourceText("error.provider.poolLeftOutOrLimited");
  return limitEndsAt === null
    ? sourceText("error.provider.poolLimited")
    : sourceText("error.provider.poolLimitedUntil", { time: utcMinute(limitEndsAt) });
}

function utcMinute(at: number): string {
  const minute = new Date(Math.ceil(at / 60_000) * 60_000).toISOString();
  return `${minute.slice(0, 10)} ${minute.slice(11, 16)} UTC`;
}

function shortName(label: string | null): string | null {
  const name = Array.from((label ?? "").trim().replace(/\s+/gu, " "));
  if (name.length === 0 || redactText(name.join("")) !== name.join("")) return null;
  return name.length > ACCOUNT_NAME_LIMIT ? `${name.slice(0, ACCOUNT_NAME_LIMIT - 1).join("")}…` : name.join("");
}
