import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BILLING_METADATA, billingLookupKey } from "@openbot/contracts/billing";
import { LICENSE_METADATA, LICENSE_METADATA_KIND, licenseLookupKey } from "@openbot/contracts/license";
import { Effect } from "effect";
import { createAccountAnalytics } from "../src/server/account-analytics";
import { BillingSales } from "../src/server/billing-sales";
import { BillingService } from "../src/server/billing-service";
import { sqliteD1 } from "./sqlite-d1";

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT = join(ROOT, ".openbot-build", "plan-end-first-payment-e2e");
const MIGRATIONS = join(ROOT, "apps", "auth-api", "migrations");
const WEBHOOK_SECRET = "whsec_e2e";
const NOW = Date.UTC(2026, 10, 15, 12);
const DAY_SECONDS = 86_400;
const NOW_SECONDS = NOW / 1_000;
const TRIAL_END = NOW_SECONDS - 5 * DAY_SECONDS;

interface PlanEndEvent {
  name?: string;
  properties?: { action?: string; end_reason?: string; before_first_payment?: boolean };
}

interface Step {
  status: string;
  periodEnd: number;
}

interface Case {
  name: string;
  product: "license" | "server";
  trialEnd: number | null;
  steps: readonly Step[];
  expected: { endReason: string; beforeFirstPayment: boolean };
}

const soon = NOW_SECONDS + 25 * DAY_SECONDS;
const later = NOW_SECONDS + 60 * DAY_SECONDS;
const CASES: readonly Case[] = [
  {
    name: "a license trial that the user cancels",
    product: "license",
    trialEnd: soon,
    steps: [
      { status: "trialing", periodEnd: soon },
      { status: "canceled", periodEnd: soon },
    ],
    expected: { endReason: "canceled", beforeFirstPayment: true },
  },
  {
    name: "a license trial whose first payment fails",
    product: "license",
    trialEnd: TRIAL_END,
    steps: [
      { status: "trialing", periodEnd: TRIAL_END },
      { status: "past_due", periodEnd: soon },
      { status: "canceled", periodEnd: soon },
    ],
    expected: { endReason: "unpaid", beforeFirstPayment: true },
  },
  {
    name: "a paid license that the user cancels",
    product: "license",
    trialEnd: TRIAL_END,
    steps: [
      { status: "active", periodEnd: soon },
      { status: "canceled", periodEnd: soon },
    ],
    expected: { endReason: "canceled", beforeFirstPayment: false },
  },
  {
    name: "a paid license whose renewal fails",
    product: "license",
    trialEnd: TRIAL_END,
    steps: [
      { status: "active", periodEnd: soon },
      { status: "past_due", periodEnd: later },
      { status: "canceled", periodEnd: later },
    ],
    expected: { endReason: "unpaid", beforeFirstPayment: false },
  },
  {
    name: "a server trial that the user cancels",
    product: "server",
    trialEnd: soon,
    steps: [
      { status: "trialing", periodEnd: soon },
      { status: "canceled", periodEnd: soon },
    ],
    expected: { endReason: "canceled", beforeFirstPayment: true },
  },
  {
    name: "a server trial whose first payment fails",
    product: "server",
    trialEnd: TRIAL_END,
    steps: [
      { status: "trialing", periodEnd: TRIAL_END },
      { status: "past_due", periodEnd: soon },
      { status: "canceled", periodEnd: soon },
    ],
    expected: { endReason: "unpaid", beforeFirstPayment: true },
  },
  {
    name: "a paid server whose renewal fails",
    product: "server",
    trialEnd: null,
    steps: [
      { status: "active", periodEnd: soon },
      { status: "past_due", periodEnd: later },
      { status: "canceled", periodEnd: later },
    ],
    expected: { endReason: "unpaid", beforeFirstPayment: false },
  },
];

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

function stripeSubscription(entry: Case, step: Step) {
  const interval = "month";
  const price =
    entry.product === "license"
      ? {
          lookup_key: licenseLookupKey({ tier: "team", interval, bundle: false }),
          metadata: {
            [LICENSE_METADATA.kind]: LICENSE_METADATA_KIND,
            [LICENSE_METADATA.tier]: "team",
            [LICENSE_METADATA.interval]: interval,
          },
          unit_amount: null,
        }
      : { lookup_key: billingLookupKey("standard", interval), metadata: {}, unit_amount: 2_900 };
  return {
    id: "sub_case",
    status: step.status,
    currency: "usd",
    customer: "cus_case",
    created: NOW_SECONDS - 40 * DAY_SECONDS,
    start_date: NOW_SECONDS - 40 * DAY_SECONDS,
    trial_end: entry.trialEnd,
    cancel_at: null,
    cancel_at_period_end: false,
    canceled_at: null,
    metadata: { [BILLING_METADATA.userId]: "owner" },
    latest_invoice: null,
    discounts: [],
    items: {
      data: [
        {
          id: "si_case",
          quantity: entry.product === "license" ? 7 : 1,
          current_period_end: step.periodEnd,
          price: { id: "price_case", currency: "usd", active: true, recurring: { interval }, ...price },
        },
      ],
    },
  };
}

async function planEnd(entry: Case) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const name of readdirSync(MIGRATIONS).sort()) database.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
  database
    .prepare("INSERT INTO users(id, identity_key, email, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
    .run("owner", "email:owner@example.test", "owner@example.test");
  let now = NOW;
  let step = entry.steps[0];
  const sent: PlanEndEvent[] = [];
  const work: Promise<void>[] = [];
  const openPanel = async (_input: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.type === "track") sent.push(body.payload);
    return new Response("{}", { status: 200 });
  };
  const credentials = { clientId: "client", clientSecret: "secret", fetch: openPanel };
  const d1 = sqliteD1(database);
  const billing = new BillingService({
    database: d1,
    billing: d1,
    secretKey: "sk_test_e2e",
    webhookSecret: WEBHOOK_SECRET,
    now: () => now,
    fetch: async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/v1/subscriptions/sub_case" && step) return Response.json(stripeSubscription(entry, step));
      return Response.json({ error: { type: "invalid_request_error" } }, { status: 404 });
    },
    analytics: createAccountAnalytics({
      ...credentials,
      schedule: (send) => work.push(Effect.runPromise(send)),
      database: d1,
    }),
    sales: new BillingSales({ ...credentials, database: d1, now: () => now }),
  });
  for (const [index, next] of entry.steps.entries()) {
    step = next;
    now = NOW + index * 60_000;
    const created = Math.floor(now / 1_000);
    const payload = JSON.stringify({
      id: `evt_${index}`,
      type: next.status === "canceled" ? "customer.subscription.deleted" : "customer.subscription.updated",
      created,
      data: { object: { id: "sub_case", object: "subscription" } },
    });
    const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${created}.${payload}`).digest("hex");
    await Effect.runPromise(billing.handleWebhook(payload, `t=${created},v1=${signature}`));
  }
  await Promise.all(work);
  const action = sent.filter((event) => event.name === "billing_action" && event.properties?.action === "plan_ended");
  const history = database
    .prepare("SELECT properties_json FROM billing_analytics_events WHERE event_name = 'billing_history'")
    .all()
    .map((row) => JSON.parse(String(row.properties_json)))
    .filter((properties) => properties.action === "plan_ended");
  return { action: action.map((event) => event.properties), history };
}

for (const entry of CASES) {
  const { action, history } = await planEnd(entry);
  const { endReason, beforeFirstPayment } = entry.expected;
  check(
    `${entry.name}: billing_action`,
    action.length === 1 &&
      action[0]?.end_reason === endReason &&
      action[0]?.before_first_payment === beforeFirstPayment,
    action,
  );
  check(
    `${entry.name}: billing_history`,
    history.length === 1 &&
      history[0]?.end_reason === endReason &&
      history[0]?.before_first_payment === String(beforeFirstPayment),
    history,
  );
}

const passed = checks.every((item) => item.passed);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
for (const item of checks) console.log(`${item.passed ? "ok  " : "FAIL"} ${item.name}`);
console.log(`Report: ${join(OUT, "report.json")}`);
if (!passed) process.exit(1);
