import { type VaultCardLimit, vaultCardLimitValid } from "./ipc-vault";

export interface VaultCardLimitDraft {
  payment: string;
  day: string;
}

export interface VaultCardLimitDraftErrors {
  payment: "invalid" | "underPayment" | "overDay" | null;
  day: "invalid" | null;
}

export const VAULT_CARD_AMOUNT_LENGTH = 9;
const DEFAULT_LIMIT: VaultCardLimit = { paymentCents: 5_000, dayCents: 10_000 };
const AMOUNT = /^(\d{1,6})(?:[.,](\d{1,2}))?$/u;

const amountText = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

function amountCents(text: string): number | null {
  const match = AMOUNT.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

export function vaultCardLimitDraft(limit: VaultCardLimit | undefined, atLeastCents = 0): VaultCardLimitDraft {
  const { paymentCents, dayCents } = limit ?? DEFAULT_LIMIT;
  return {
    payment: amountText(Math.max(paymentCents, atLeastCents)),
    day: amountText(Math.max(dayCents, atLeastCents)),
  };
}

export function vaultCardLimitOf(draft: VaultCardLimitDraft, atLeastCents = 0): VaultCardLimit | null {
  const paymentCents = amountCents(draft.payment);
  const dayCents = amountCents(draft.day);
  if (paymentCents === null || dayCents === null || paymentCents < atLeastCents) return null;
  const limit = { paymentCents, dayCents };
  return vaultCardLimitValid(limit) ? limit : null;
}

export function vaultCardLimitErrors(draft: VaultCardLimitDraft, atLeastCents = 0): VaultCardLimitDraftErrors {
  const payment = amountCents(draft.payment);
  const day = amountCents(draft.day);
  const paymentError = () => {
    if (payment === null) return "invalid";
    if (payment < atLeastCents) return "underPayment";
    return day !== null && payment > day ? "overDay" : null;
  };
  return { payment: paymentError(), day: day === null ? "invalid" : null };
}
