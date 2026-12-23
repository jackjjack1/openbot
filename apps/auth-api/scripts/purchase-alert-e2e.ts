import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CREDIT_METADATA, CREDIT_METADATA_KIND } from "@openbot/contracts/credits";
import { licensePeriodAmount } from "@openbot/contracts/license";
import { Effect } from "effect";
import { createHostedBilling } from "../src/server/hosted-billing";
import { sqliteD1 } from "./sqlite-d1";

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT = join(ROOT, ".openbot-build", "purchase-alert-e2e");
const MIGRATIONS = join(ROOT, "apps", "auth-api", "migrations");
const ALERT_URL = "https://alerts.example/webhook";
const TRACK_URL = "https://analytics.openbot.run/api/track";
const WEBHOOK_SECRET = "whsec_test";
const SERVER_BUYER = { id: "server-buyer", email: "server.buyer@example.test" };
const LICENSE_BUYER = { id: "license-buyer", email: "license.buyer@example.test" };
const CREDIT_BUYER = { id: "credit-buyer", email: "credit.buyer@example.test" };
const CLAIM_QUERY = "INSERT OR IGNORE INTO billing_webhook_events";
const SERVER_ID = "0b0f6f0e-6f0f-4a55-9a51-2f5a4e7b8c01";

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

function migratedDatabase(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const name of readdirSync(MIGRATIONS).sort()) database.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
  for (const user of [SERVER_BUYER, LICENSE_BUYER, CREDIT_BUYER]) {
    database
      .prepare("INSERT INTO users(id, identity_key, email, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .run(user.id, `email:${user.email}`, user.email);
  }
  return database;
}

function subscriptions(periodEnd: number) {
  return new Map<string, { id: string; [key: string]: unknown }>(
    Object.entries({
      sub_server: {
        id: "sub_server",
        customer: "cus_server",
        status: "active",
        currency: "usd",
        cancel_at_period_end: false,
        metadata: { openbot_user_id: SERVER_BUYER.id, openbot_server_id: SERVER_ID },
        items: {
          data: [
            {
              id: "si_server",
              current_period_end: periodEnd,
              price: {
                id: "price_standard",
                lookup_key: "openbot_standard_month",
                metadata: {},
                currency: "usd",
                unit_amount: 3500,
              },
            },
          ],
        },
      },
      sub_license: {
        id: "sub_license",
        customer: "cus_license",
        status: "active",
        currency: "pln",
        cancel_at_period_end: false,
        metadata: { openbot_user_id: LICENSE_BUYER.id },
        items: {
          data: [
            {
              id: "si_license",
              current_period_end: periodEnd,
              quantity: 7,
              price: {
                id: "price_license_year",
                lookup_key: "openbot_license_year",
                metadata: {},
                currency: "pln",
                unit_amount: null,
              },
            },
          ],
        },
      },
    }),
  );
}

interface TrackedAction {
  action?: string;
  [key: string]: unknown;
}

async function run(alertUrl: string | undefined, analytics = false) {
  const database = migratedDatabase();
  const clock = { now: Date.UTC(2026, 10, 15, 12) };
  const stored = subscriptions(Math.floor(clock.now / 1000) + 30 * 24 * 3600);
  const alerts: string[] = [];
  const tracked: TrackedAction[] = [];
  const forms: Record<string, string>[] = [];
  const work: Promise<void>[] = [];
  const gate: { reads: number; waiting: (() => void)[] } = { reads: 0, waiting: [] };
  const report: { hold: boolean; held: PromiseWithResolvers<void>; resume: PromiseWithResolvers<void> } = {
    hold: false,
    held: Promise.withResolvers<void>(),
    resume: Promise.withResolvers<void>(),
  };
  const { billing } = createHostedBilling(
    {
      DB: sqliteD1(database, async (query) => {
        if (!report.hold || !query.startsWith(CLAIM_QUERY)) return;
        report.hold = false;
        report.held.resolve();
        await report.resume.promise;
      }),
      STRIPE_SECRET_KEY: "sk_test_none",
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      ...(analytics ? { OPENPANEL_CLIENT_ID: "client", OPENPANEL_CLIENT_SECRET: "secret" } : {}),
      ...(alertUrl ? { HOSTED_POOL_ALERT_WEBHOOK_URL: alertUrl } : {}),
    },
    {
      removeHost: () => Effect.void,
      planChanged: () => Effect.void,
      licenseChanged: () => Effect.void,
      schedule: (effect) => work.push(Effect.runPromise(effect)),
      now: () => clock.now,
      fetch: async (input, init) => {
        if (input === ALERT_URL) {
          const message = JSON.parse(String(init.body));
          assert.deepEqual(message.allowed_mentions, { parse: [] });
          alerts.push(String(message.content));
          return new Response(null, { status: 204 });
        }
        if (input === TRACK_URL) {
          const event = JSON.parse(String(init.body));
          if (event.payload.name === "billing_action") tracked.push(event.payload.properties);
          return new Response(null, { status: 202 });
        }
        const url = new URL(input);
        const subscription = stored.get(decodeURIComponent(url.pathname.replace("/v1/subscriptions/", "")));
        if ((init.method ?? "GET") === "GET" && subscription) {
          if (gate.reads > 0) {
            const read = Promise.withResolvers<void>();
            gate.waiting.push(read.resolve);
            if (gate.waiting.length === gate.reads) {
              gate.reads = 0;
              for (const release of gate.waiting.splice(0)) release();
            }
            await read.promise;
          }
          return Response.json(subscription);
        }
        if (init.method === "POST" && subscription) {
          const form = Object.fromEntries(new URLSearchParams(String(init.body)));
          forms.push(form);
          const cancel = form.cancel_at_period_end === "true";
          const updated = {
            ...subscription,
            cancel_at_period_end: cancel,
            canceled_at: cancel ? Math.floor(clock.now / 1000) : null,
            cancellation_details: {
              feedback: form["cancellation_details[feedback]"] ?? null,
              comment: form["cancellation_details[comment]"] ?? null,
            },
          };
          stored.set(updated.id, updated);
          return Response.json(updated);
        }
        return Response.json({ error: { type: "api_error" } }, { status: 500 });
      },
    },
  );
  if (!billing) throw new Error("Billing is off.");
  let sent = 0;
  const deliver = async (type: string, object: { id: string; [key: string]: unknown }, eventId?: string) => {
    sent += 1;
    const created = Math.floor(clock.now / 1000);
    const payload = JSON.stringify({ id: eventId ?? `evt_${sent}`, type, created, data: { object } });
    const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${created}.${payload}`).digest("hex");
    await Effect.runPromise(billing.handleWebhook(payload, `t=${created},v1=${signature}`));
    await Promise.all(work.splice(0));
  };
  const change = (
    id: string,
    patch: {
      cancel_at_period_end?: boolean;
      cancel_at?: number;
      canceled_at?: number;
      status?: string;
      cancellation_details?: { feedback: string | null; comment: string | null };
    },
  ) => stored.set(id, { ...stored.get(id), ...patch, id });
  const deliverTogether = (events: Parameters<typeof deliver>[]) => {
    gate.reads = events.length;
    return Promise.all(events.map((event) => deliver(...event)));
  };
  const settle = async <A>(call: Promise<A>) => {
    const result = await call;
    await Promise.all(work.splice(0));
    return result;
  };
  return { database, billing, clock, report, alerts, tracked, forms, settle, deliver, deliverTogether, change };
}

const FIRST_CANCEL = 1_790_000_000;
const SECOND_CANCEL = 1_790_000_100;
const LICENSE_CANCEL = 1_790_000_200;

async function purchasesAlertTheOperator() {
  const { database, alerts, deliver, deliverTogether, change } = await run(ALERT_URL);

  await deliver("customer.subscription.created", { id: "sub_server" }, "evt_server_created");
  const serverText = `🆕 **New** server · \`${SERVER_BUYER.email}\` · standard · $35/mo`;
  check(
    "a new server plan sends one message with the email, the plan, the amount and the period",
    alerts.length === 1 && alerts[0] === serverText,
    alerts,
  );

  await deliver("customer.subscription.created", { id: "sub_server" }, "evt_server_created");
  await deliver("customer.subscription.updated", { id: "sub_server" });
  await deliver("invoice.paid", { id: "in_1", subscription: "sub_server", amount_paid: 3500, currency: "usd" });
  check("a repeated event, an update and a renewal of that plan send no message", alerts.length === 1, alerts);

  await deliver("customer.subscription.created", { id: "sub_license" });
  const amount = new Intl.NumberFormat("en", {
    style: "currency",
    currency: "PLN",
    trailingZeroDisplay: "stripIfInteger",
  })
    .format(licensePeriodAmount({ tier: "team", interval: "year", bundle: false }, 7, "pln") / 100)
    .replace("\u00a0", " ");
  const licenseText = `🆕 **New** license · \`${LICENSE_BUYER.email}\` · team · 7 users · ${amount}/yr`;
  check(
    "a new license sends one message with the email, the tier, the users, the amount and the period",
    alerts.length === 2 && alerts[1] === licenseText,
    alerts,
  );

  await deliver("customer.subscription.updated", { id: "sub_license" });
  check("a second event of the license sends no message", alerts.length === 2, alerts);
  const licenseGrants = database
    .prepare(
      "SELECT credits_tenths / 10.0 AS credits, remaining_tenths / 10.0 AS remaining, starts_at, expires_at FROM credit_grants WHERE user_id = ?",
    )
    .all(LICENSE_BUYER.id);
  const licenseGrant = licenseGrants[0];
  check(
    "a paid yearly Team license with 7 users gives its owner 400 free credits for the current month at once, one time",
    licenseGrants.length === 1 &&
      licenseGrant?.credits === 400 &&
      licenseGrant.remaining === 400 &&
      Number(licenseGrant.expires_at) - Number(licenseGrant.starts_at) <= 31 * 24 * 3600 * 1000,
    licenseGrants,
  );

  const serverTerms = `server · \`${SERVER_BUYER.email}\` · standard · $35/mo`;
  change("sub_server", { cancel_at_period_end: true, canceled_at: FIRST_CANCEL });
  await deliverTogether([
    ["customer.subscription.updated", { id: "sub_server" }],
    ["customer.subscription.updated", { id: "sub_server" }],
  ]);
  check(
    "a cancelled renewal of a server plan sends one message with the last day, also for two events at the same time",
    alerts.length === 3 && alerts[2] === `🚪 **Cancelled** ${serverTerms} · ends 2026-12-15`,
    alerts,
  );
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check("a second event of the cancelled renewal sends no message", alerts.length === 3, alerts);

  change("sub_server", { cancel_at_period_end: false });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check(
    "a resumed renewal sends one message",
    alerts.length === 4 && alerts[3] === `🔄 **Resumed** ${serverTerms}`,
    alerts,
  );

  change("sub_server", { cancel_at_period_end: true, canceled_at: SECOND_CANCEL });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  change("sub_server", { cancel_at_period_end: false });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check(
    "a second cancel and resume of the same renewal each send one message again",
    alerts.length === 6 &&
      alerts[4] === `🚪 **Cancelled** ${serverTerms} · ends 2026-12-15` &&
      alerts[5] === `🔄 **Resumed** ${serverTerms}`,
    alerts,
  );

  change("sub_server", { status: "canceled" });
  await deliver("customer.subscription.deleted", { id: "sub_server" });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check(
    "an ended server plan sends one message with the reason",
    alerts.length === 7 && alerts[6] === `⛔ **Ended** ${serverTerms} · cancelled`,
    alerts,
  );

  const licenseTerms = `license · \`${LICENSE_BUYER.email}\` · team · 7 users · ${amount}/yr`;
  change("sub_license", { cancel_at: Date.UTC(2027, 0, 31) / 1000, canceled_at: LICENSE_CANCEL });
  await deliver("customer.subscription.updated", { id: "sub_license" });
  change("sub_license", { status: "past_due" });
  await deliver("customer.subscription.updated", { id: "sub_license" });
  change("sub_license", { status: "canceled" });
  await deliver("customer.subscription.deleted", { id: "sub_license" });
  check(
    "a license sends one message for its cancel date and one for its end after a failed payment",
    alerts.length === 9 &&
      alerts[7] === `🚪 **Cancelled** ${licenseTerms} · ends 2027-01-31` &&
      alerts[8] === `⛔ **Ended** ${licenseTerms} · not paid`,
    alerts,
  );

  await deliver(
    "checkout.session.completed",
    {
      id: "cs_credit",
      mode: "payment",
      payment_status: "paid",
      payment_intent: "pi_credit",
      amount_total: 1000,
      currency: "eur",
      metadata: {
        [CREDIT_METADATA.kind]: CREDIT_METADATA_KIND,
        [CREDIT_METADATA.userId]: CREDIT_BUYER.id,
        [CREDIT_METADATA.credits]: "167",
      },
    },
    "evt_credit_purchase",
  );
  check(
    "a credit purchase sends one message with the email, credits and amount",
    alerts.length === 10 &&
      alerts[9] === `💳 **Credits purchased** · \`${CREDIT_BUYER.email}\` · 167 credits · €10 · personal wallet`,
    alerts,
  );

  const claims = database
    .prepare("SELECT event_id FROM billing_webhook_events WHERE type = 'purchase' ORDER BY event_id")
    .all();
  check(
    "each subscription has one start claim, one end claim, and one claim for each cancel request",
    claims.map((claim) => claim.event_id).join() ===
      [
        "openbot_purchase:sub_license",
        "openbot_purchase:sub_server",
        `openbot_purchase_cancel:sub_license:${LICENSE_CANCEL}`,
        `openbot_purchase_cancel:sub_server:${FIRST_CANCEL}`,
        `openbot_purchase_cancel:sub_server:${SECOND_CANCEL}`,
        "openbot_purchase_end:sub_license",
        "openbot_purchase_end:sub_server",
      ].join(),
    claims,
  );
}

async function noWebhookUrlSendsNothing() {
  const { database, alerts, deliver } = await run(undefined);
  await deliver("customer.subscription.created", { id: "sub_server" });
  const plan = database
    .prepare("SELECT plan, status FROM billing_subscriptions WHERE stripe_subscription_id = 'sub_server'")
    .get();
  check(
    "with no webhook URL the plan is stored and no message goes out",
    alerts.length === 0 && plan?.plan === "standard" && plan?.status === "active",
    { alerts, plan },
  );
}

const SECRET = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";

async function appCancelSendsTheReason() {
  const { billing, alerts, tracked, forms, settle, deliver } = await run(ALERT_URL, true);
  await deliver("customer.subscription.created", { id: "sub_server" });
  await deliver("customer.subscription.created", { id: "sub_license" });
  alerts.splice(0);
  tracked.splice(0);

  await settle(
    Effect.runPromise(
      billing.setServerRenewal(SERVER_BUYER.id, SERVER_ID, true, undefined, {
        reason: "missing_features",
        comment: `I need *SSO*.\n\n[link](https://example.test) ${SECRET}`,
      }),
    ),
  );
  await deliver("customer.subscription.updated", { id: "sub_server" });
  const message = alerts[0] ?? "";
  check(
    "a server cancel in the app sends one message with the reason and the comment as plain quoted text",
    alerts.length === 1 &&
      message.startsWith(
        `🚪 **Cancelled** server · \`${SERVER_BUYER.email}\` · standard · $35/mo · ends 2026-12-15\n`,
      ) &&
      message.includes(
        "\n**Why:** A feature I need is missing\n> I need \\*SSO\\*.\n> \\[link\\]\\(https://example.test\\)",
      ),
    alerts,
  );
  check(
    "a key in the comment does not go to Discord or to Stripe",
    !message.includes(SECRET) && forms.length === 1 && !JSON.stringify(forms).includes(SECRET),
    { message, forms },
  );
  check(
    "Stripe gets the cancel, the reason and the comment in one request",
    forms[0]?.cancel_at_period_end === "true" &&
      forms[0]["cancellation_details[feedback]"] === "missing_features" &&
      Boolean(forms[0]["cancellation_details[comment]"]?.startsWith("I need *SSO*.")),
    forms,
  );
  check(
    "OpenPanel gets the reason and that a comment was written, and not its text",
    tracked.length === 1 &&
      tracked[0]?.action === "cancel_scheduled" &&
      tracked[0].cancel_reason === "missing_features" &&
      tracked[0].cancel_comment === true &&
      !JSON.stringify(tracked).includes("SSO"),
    tracked,
  );

  await settle(Effect.runPromise(billing.setServerRenewal(SERVER_BUYER.id, SERVER_ID, false)));
  check(
    "a resumed renewal sends one message without the old reason, and sends no reason to Stripe",
    alerts.length === 2 &&
      alerts[1] === `🔄 **Resumed** server · \`${SERVER_BUYER.email}\` · standard · $35/mo` &&
      !JSON.stringify(forms[1]).includes("cancellation_details"),
    { alerts, forms },
  );

  await settle(Effect.runPromise(billing.license.setRenewal(LICENSE_BUYER.id, true, { reason: "too_expensive" })));
  await deliver("customer.subscription.updated", { id: "sub_license" });
  const last = tracked.at(-1);
  check(
    "a license cancel in the app sends one message with the reason",
    alerts.length === 3 &&
      Boolean(alerts[2]?.startsWith(`🚪 **Cancelled** license · \`${LICENSE_BUYER.email}\``)) &&
      Boolean(alerts[2]?.endsWith("\n**Why:** It costs too much")) &&
      last?.product === "license" &&
      last.action === "cancel_scheduled" &&
      last.cancel_reason === "too_expensive" &&
      last.cancel_comment === false,
    { alerts, last },
  );
}

async function appCancelWithoutReason() {
  const { billing, alerts, tracked, forms, settle, deliver } = await run(ALERT_URL, true);
  await deliver("customer.subscription.created", { id: "sub_server" });
  await settle(Effect.runPromise(billing.setServerRenewal(SERVER_BUYER.id, SERVER_ID, true)));
  const last = tracked.at(-1);
  check(
    "a cancel without a reason works, sends the short message, and counts as not given",
    alerts.length === 2 &&
      alerts[1] === `🚪 **Cancelled** server · \`${SERVER_BUYER.email}\` · standard · $35/mo · ends 2026-12-15` &&
      last?.cancel_reason === "not_given" &&
      last.cancel_comment === false &&
      !JSON.stringify(forms).includes("cancellation_details"),
    { alerts, last, forms },
  );
}

async function portalReasonArrivesLater(id: "sub_server" | "sub_license") {
  const { alerts, tracked, clock, deliver, deliverTogether, change } = await run(ALERT_URL, true);
  const product = id === "sub_server" ? "server" : "license";
  await deliver("customer.subscription.created", { id });
  alerts.splice(0);
  tracked.splice(0);
  change(id, { cancel_at_period_end: true, canceled_at: Math.floor(clock.now / 1000) });
  await deliver("customer.subscription.updated", { id });
  clock.now += 1000;
  change(id, { cancellation_details: { feedback: "other", comment: "Probe comment" } });
  await deliverTogether([
    ["customer.subscription.updated", { id }],
    ["customer.subscription.updated", { id }],
  ]);
  await deliver("customer.subscription.updated", { id });
  check(
    `a ${product} reason that Stripe sends after the cancel gives one more message, also for repeated events`,
    alerts.length === 2 &&
      Boolean(alerts[0]?.startsWith(`🚪 **Cancelled** ${product}`)) &&
      !alerts[0]?.includes("Why") &&
      Boolean(alerts[1]?.startsWith(`💬 **Cancel reason** ${product}`)) &&
      Boolean(alerts[1]?.endsWith("\n**Why:** Another reason\n> Probe comment")),
    alerts,
  );
  check(
    `OpenPanel gets one cancel and one later reason for the ${product}`,
    tracked.map((event) => `${event.action}:${event.cancel_reason}:${event.cancel_comment}`).join() ===
      "cancel_scheduled:not_given:false,cancel_reason_given:other:true",
    tracked,
  );
}

async function webhookOvertakesTheAppCancel(id: "sub_server" | "sub_license") {
  const { billing, report, alerts, tracked, settle, deliver } = await run(ALERT_URL, true);
  const product = id === "sub_server" ? "server" : "license";
  await deliver("customer.subscription.created", { id });
  alerts.splice(0);
  tracked.splice(0);
  report.hold = true;
  const feedback = { reason: "unused", comment: "Probe comment" } as const;
  const cancel = Effect.runPromise(
    id === "sub_server"
      ? billing.setServerRenewal(SERVER_BUYER.id, SERVER_ID, true, undefined, feedback).pipe(Effect.asVoid)
      : billing.license.setRenewal(LICENSE_BUYER.id, true, feedback).pipe(Effect.asVoid),
  );
  await Promise.race([report.held.promise, cancel]);
  await deliver("customer.subscription.updated", { id });
  report.resume.resolve();
  await settle(cancel);
  check(
    `a Stripe event that overtakes the ${product} cancel in the app gives one cancel message with the reason`,
    !report.hold &&
      alerts.length === 1 &&
      Boolean(alerts[0]?.startsWith(`🚪 **Cancelled** ${product}`)) &&
      Boolean(alerts[0]?.endsWith("\n**Why:** I do not use it enough\n> Probe comment")),
    alerts,
  );
  check(
    `OpenPanel counts the reason of that ${product} cancel one time`,
    tracked.map((event) => `${event.action}:${event.cancel_reason}`).join() === "cancel_scheduled:unused",
    tracked,
  );
}

async function lateReasonWithoutDiscord() {
  const { alerts, tracked, clock, deliver, change } = await run(undefined, true);
  await deliver("customer.subscription.created", { id: "sub_server" });
  tracked.splice(0);
  change("sub_server", { cancel_at_period_end: true, canceled_at: Math.floor(clock.now / 1000) });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  clock.now += 1000;
  change("sub_server", { cancellation_details: { feedback: "unused", comment: null } });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check(
    "with no webhook URL OpenPanel still gets the later reason one time",
    alerts.length === 0 &&
      tracked.map((event) => `${event.action}:${event.cancel_reason}`).join() ===
        "cancel_scheduled:not_given,cancel_reason_given:unused",
    { alerts, tracked },
  );
}

async function oldReasonSendsNothing() {
  const { alerts, clock, deliver, change } = await run(ALERT_URL);
  await deliver("customer.subscription.created", { id: "sub_server" });
  change("sub_server", { cancel_at_period_end: true, canceled_at: Math.floor(clock.now / 1000) - 3 * 24 * 3600 });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  change("sub_server", { cancellation_details: { feedback: "unused", comment: null } });
  await deliver("customer.subscription.updated", { id: "sub_server" });
  check("a reason for a cancel that is older than one day sends no message", alerts.length === 2, alerts);
}

let passed = false;
try {
  await purchasesAlertTheOperator();
  await noWebhookUrlSendsNothing();
  await appCancelSendsTheReason();
  await appCancelWithoutReason();
  await portalReasonArrivesLater("sub_server");
  await portalReasonArrivesLater("sub_license");
  await webhookOvertakesTheAppCancel("sub_server");
  await webhookOvertakesTheAppCancel("sub_license");
  await lateReasonWithoutDiscord();
  await oldReasonSendsNothing();
  passed = checks.every((item) => item.passed);
} finally {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
}
for (const item of checks) console.log(`${item.passed ? "ok  " : "FAIL"} ${item.name}`);
console.log(`Report: ${join(OUT, "report.json")}`);
if (!passed) process.exit(1);
