import type { BillingCurrency, BillingInterval, BillingPlanId } from "@openbot/contracts/billing";
import { CANCEL_COMMENT_LIMIT, type CancelFeedback, type CancelReason } from "@openbot/contracts/cancel-feedback";
import type { parseConfiguredServer } from "@openbot/contracts/configured-server";
import type { LicenseTier } from "@openbot/contracts/license";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import type { BillingAction, PlanEndReason } from "./account-analytics";
import { billingCall } from "./billing-errors";
import { type StripeSubscription, subscriptionCancelFeedback, subscriptionPeriodEnd } from "./stripe-client";

const CLAIM_PREFIX = {
  started: "openbot_purchase:",
  ended: "openbot_purchase_end:",
  cancel: "openbot_purchase_cancel:",
  reason: "openbot_purchase_reason:",
} as const;

const LATE_CANCEL_REASON_MS = 24 * 60 * 60 * 1_000;

export type PurchaseEvent = "started" | "cancel_scheduled" | "cancel_reason_given" | "cancel_withdrawn" | "ended";

export function purchaseEvent(action: BillingAction | null): PurchaseEvent | null {
  if (action === "plan_started") return "started";
  if (action === "plan_ended") return "ended";
  return action === "cancel_scheduled" || action === "cancel_withdrawn" ? action : null;
}

interface PurchaseTerms {
  event: PurchaseEvent;
  periodEnd: number | null;
  cancelRequest: number | null;
  cancelFeedback?: CancelFeedback | null;
  endReason?: PlanEndReason;
  interval: BillingInterval;
  currency: BillingCurrency;
  amount: number | null;
  trial: boolean;
}

export type BillingPurchaseDetails =
  | (PurchaseTerms & {
      product: "server";
      plan: BillingPlanId;
      custom?: { serverId: string; order: NonNullable<ReturnType<typeof parseConfiguredServer>> };
    })
  | (PurchaseTerms & { product: "license"; tier: LicenseTier; users: number; bundle: boolean });

export type BillingPurchase = BillingPurchaseDetails & { email: string };

export interface CreditPurchase {
  email: string;
  credits: number;
  currency: BillingCurrency;
  amount: number | null;
  wallet: "personal" | "server";
  serverId: string | null;
}

export function subscriptionEnd(subscription: StripeSubscription): number | null {
  return typeof subscription.cancel_at === "number"
    ? subscription.cancel_at * 1_000
    : subscriptionPeriodEnd(subscription);
}

export function hasLateCancelReason(subscription: StripeSubscription, now: number): boolean {
  const cancelling = subscription.cancel_at_period_end || typeof subscription.cancel_at === "number";
  return (
    cancelling &&
    typeof subscription.canceled_at === "number" &&
    now - subscription.canceled_at * 1_000 < LATE_CANCEL_REASON_MS &&
    subscriptionCancelFeedback(subscription) !== null
  );
}

export interface PurchaseReport {
  database: D1Database;
  now: () => number;
  send: ((purchase: BillingPurchase) => void) | null;
}

export const reportPurchase = Effect.fn("reportPurchase")(
  function* (report: PurchaseReport, subscriptionId: string, userId: string, details: BillingPurchaseDetails) {
    const account = yield* billingCall(() =>
      report.database.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>(),
    );
    if (!account) {
      console.warn("billing: purchase message skipped: the account is gone");
      return null;
    }
    const claimed = yield* claimPurchase(report, subscriptionId, details);
    if (!claimed) return null;
    report.send?.({ ...claimed, email: account.email });
    return claimed.event;
  },
  (operation) =>
    operation.pipe(
      Effect.catch(() =>
        Effect.sync(() => {
          console.warn("billing: purchase message skipped: the database failed");
          return null;
        }),
      ),
    ),
);

const claimPurchase = Effect.fn("claimPurchase")(function* (
  report: PurchaseReport,
  subscriptionId: string,
  details: BillingPurchaseDetails,
) {
  const eventKey = claimKey(subscriptionId, details);
  const reasonKey = reasonClaimKey(subscriptionId, details);
  const keys = [eventKey, reasonKey].filter((key) => key !== null);
  if (keys.length === 0) return details;
  const results = yield* billingCall(() =>
    report.database.batch(
      keys.map((key) =>
        report.database
          .prepare("INSERT OR IGNORE INTO billing_webhook_events(event_id, type, received_at) VALUES (?, ?, ?)")
          .bind(key, "purchase", report.now()),
      ),
    ),
  );
  const won = keys.filter((_, index) => results[index]?.meta.changes === 1);
  const reasonIsNew = reasonKey !== null && won.includes(reasonKey);
  if (eventKey !== null && won.includes(eventKey)) {
    const event = details.event === "cancel_reason_given" ? ("cancel_scheduled" as const) : details.event;
    return { ...details, event, ...(reasonIsNew ? {} : { cancelFeedback: null }) };
  }
  return reasonIsNew ? { ...details, event: "cancel_reason_given" as const } : null;
});

function isCancel(event: PurchaseEvent): boolean {
  return event === "cancel_scheduled" || event === "cancel_reason_given";
}

function reasonClaimKey(subscriptionId: string, details: BillingPurchaseDetails): string | null {
  return isCancel(details.event) && details.cancelFeedback && details.cancelRequest !== null
    ? `${CLAIM_PREFIX.reason}${subscriptionId}:${details.cancelRequest}`
    : null;
}

function claimKey(subscriptionId: string, details: BillingPurchaseDetails): string | null {
  if (details.event === "started") return `${CLAIM_PREFIX.started}${subscriptionId}`;
  if (details.event === "ended") return `${CLAIM_PREFIX.ended}${subscriptionId}`;
  if (isCancel(details.event) && details.cancelRequest !== null)
    return `${CLAIM_PREFIX.cancel}${subscriptionId}:${details.cancelRequest}`;
  return null;
}

const EVENT_TEXT = {
  started: "🆕 **New**",
  cancel_scheduled: "🚪 **Cancelled**",
  cancel_reason_given: "💬 **Cancel reason**",
  cancel_withdrawn: "🔄 **Resumed**",
  ended: "⛔ **Ended**",
} as const satisfies Record<PurchaseEvent, string>;

const CANCEL_REASON_TEXT = {
  too_expensive: "It costs too much",
  unused: "I do not use it enough",
  missing_features: "A feature I need is missing",
  low_quality: "It was slow or did not work well",
  too_complex: "It is too hard to use",
  switched_service: "I moved to another tool",
  other: "Another reason",
} as const satisfies Record<CancelReason, string>;

const DISCORD_MARKUP = /[\\`*_~|<>[\]()#]/gu;

function cancelReasonLines(feedback: CancelFeedback | null | undefined): string {
  if (!feedback) return "";
  const comment = redactText(feedback.comment ?? "")
    .slice(0, CANCEL_COMMENT_LIMIT)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `\n> ${line.replace(DISCORD_MARKUP, "\\$&")}`);
  return [`\n**Why:** ${CANCEL_REASON_TEXT[feedback.reason]}`, ...comment].join("");
}

export function purchaseAlertText(purchase: BillingPurchase): string {
  return `${purchaseLine(purchase)}${cancelReasonLines(purchase.cancelFeedback)}`;
}

function purchaseLine(purchase: BillingPurchase): string {
  const event = purchase.event === "started" && purchase.trial ? "🧪 **Trial**" : EVENT_TEXT[purchase.event];
  if (purchase.product === "server" && purchase.custom) {
    const { serverId, order } = purchase.custom;
    return alertLine(`${event} custom server`, [
      alertCode(purchase.email),
      order.location.code,
      order.machine.product,
      `${order.machine.cpu} vCPU`,
      `${order.machine.ram} GB RAM`,
      `${order.storageGb} GB NVMe (+${order.disk} GB)`,
      alertAmount(purchase.amount, purchase.currency, purchase.interval),
      alertCode(serverId),
      ...purchaseNote(purchase),
    ]);
  }
  const plan =
    purchase.product === "server"
      ? [purchase.plan]
      : [purchase.tier, alertUsers(purchase.users), ...(purchase.bundle ? ["bundle"] : [])];
  return alertLine(`${event} ${purchase.product}`, [
    alertCode(purchase.email),
    ...plan,
    alertAmount(purchase.amount, purchase.currency, purchase.interval),
    ...purchaseNote(purchase),
  ]);
}

export function creditPurchaseAlertText(purchase: CreditPurchase): string {
  return alertLine("💳 **Credits purchased**", [
    alertCode(purchase.email),
    `${purchase.credits} credits`,
    alertAmount(purchase.amount, purchase.currency),
    purchase.wallet === "server" ? `server ${alertCode(purchase.serverId ?? "unknown")}` : "personal wallet",
  ]);
}

function purchaseNote(purchase: BillingPurchase): string[] {
  if (purchase.event === "cancel_scheduled")
    return purchase.periodEnd === null ? [] : [`ends ${new Date(purchase.periodEnd).toISOString().slice(0, 10)}`];
  if (purchase.event === "ended") return [purchase.endReason === "unpaid" ? "not paid" : "cancelled"];
  return [];
}

export function alertLine(head: string, parts: readonly string[]): string {
  return [head, ...parts].join(" · ");
}

export function alertUsers(users: number): string {
  return `${users} user${users === 1 ? "" : "s"}`;
}

const INTERVAL_TEXT = { month: "/mo", year: "/yr" } as const satisfies Record<BillingInterval, string>;

export function alertAmount(amount: number | null, currency: BillingCurrency, interval?: BillingInterval): string {
  const code = currency.toUpperCase();
  if (amount === null) return `amount not known (${code})`;
  const value = new Intl.NumberFormat("en", {
    style: "currency",
    currency: code,
    trailingZeroDisplay: "stripIfInteger",
  })
    .format(amount / 100)
    .replace("\u00a0", " ");
  return interval ? `${value}${INTERVAL_TEXT[interval]}` : value;
}

export function alertCode(value: string): string {
  return `\`${value.replaceAll("`", "'")}\``;
}
