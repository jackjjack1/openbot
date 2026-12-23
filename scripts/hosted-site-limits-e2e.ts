import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { siteLimitForPlan } from "@openbot/contracts/billing";
import {
  HOSTED_SITE_HOST_ID_HEADER,
  HOSTED_SITE_HOST_TOKEN_HEADER,
  HOSTED_SITE_RELEASE_ON_FAILURE_HEADER,
  HOSTED_SITE_SHARED_FREE_LIMIT,
  HOSTED_SITE_UNLINKED_LIMIT,
} from "@openbot/contracts/hosted-sites";
import { TRANSLATED_LOCALES } from "@openbot/i18n/locale";
import { sourceText, sourceTranslateFor } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import { z } from "zod";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { HostedSiteCoordinator, toHostedSiteOperationFailed } from "../src/backend/agent/hosted-site-coordinator";
import type { HostedSiteMutationTool } from "../src/backend/agent/hosted-site-events";
import type { AgentClient } from "../src/backend/agent-client";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import type { AppServerNotification, AppServerRequest, RequestId } from "../src/backend/protocol";
import { ProviderClientOperationError } from "../src/backend/provider-client-effects";
import { CentralAuthOperationError } from "../src/main/central-auth-effects";
import { AuthApiError } from "../src/main/central-auth-manager";
import { type HostedSiteAuthClient, HostedSiteDesktopService } from "../src/main/hosted-site-service";
import { readAppsD1Truth, requireAppsD1TruthOnMain } from "./apps-d1-truth";
import { developmentChildEnvironment } from "./development-environment";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPORT = join(ROOT, ".openbot-build", "hosted-site-limits-e2e.json");
const DAY = 86_400_000;
const FREE = HOSTED_SITE_SHARED_FREE_LIMIT;
const STARTER = siteLimitForPlan("starter");
const FREE_POOL_FULL = `share ${FREE} active sites`;
const SCENARIOS = [
  "free-pool",
  "license-pool",
  "server-plan",
  "custom-limit",
  "race",
  "account-cap",
  "replace-retry",
  "idle-new-upload",
  "failed-new-upload",
  "leaked-claim",
  "desktop-recovery",
  "own-site-recovery",
] as const;
type Scenario = (typeof SCENARIOS)[number];

const d1ResultSchema = z.array(z.object({ results: z.array(z.unknown()) }));
const listSchema = z.object({
  sites: z.array(z.object({ id: z.string(), status: z.string(), serverId: z.string().nullable() })),
  limit: z.number(),
  used: z.number(),
  limitReason: z.enum(["shared", "account"]).optional(),
});
const uploadSchema = z.object({ uploadId: z.string(), site: z.object({ id: z.string() }) });
const registrationSchema = z.object({ machineToken: z.string() });
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

function d1<T>(sql: string, schema: z.ZodType<T>): T[] {
  const result = spawnSync(
    join(ROOT, "node_modules/.bin/wrangler"),
    ["d1", "execute", "openbot-auth", "--local", "--json", "--command", sql],
    { cwd: join(ROOT, "apps/auth-api"), encoding: "utf8", env: developmentChildEnvironment(process.env, "app") },
  );
  if (result.status !== 0) {
    const detail = result.stderr?.slice(0, 400) || result.error?.message || `exit ${String(result.status)}`;
    throw new Error(`D1 failed: ${detail}`);
  }
  return d1ResultSchema
    .parse(JSON.parse(result.stdout))
    .flatMap((entry) => entry.results)
    .map((row) => schema.parse(row));
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");

interface Step {
  scenario: Scenario;
  step: string;
  result: "pass" | "fail";
  detail: string;
}
const steps: Step[] = [];

function print(line: string) {
  process.stdout.write(`${line}\n`);
}

function record(scenario: Scenario, step: string, passed: boolean, detail: string) {
  steps.push({ scenario, step, result: passed ? "pass" : "fail", detail });
  print(`${passed ? "PASS" : "FAIL"} ${scenario}: ${step} (${detail})`);
}

interface Server {
  id: string;
  token: string;
}

type Publish = { ok: true; siteId: string } | { ok: false; status: number; code: string; message: string };

class Account {
  readonly token = randomBytes(24).toString("base64url");
  readonly id: string;

  constructor(
    readonly scenario: Scenario,
    readonly api: string,
  ) {
    this.id = `e2e-site-limits-${scenario}`;
  }

  setUp(): this {
    this.clear();
    const now = Date.now();
    const id = quote(this.id);
    d1(
      [
        `INSERT INTO users(id, identity_key, email, name, created_at, updated_at)
         VALUES (${id}, ${quote(`e2e:${this.id}`)}, ${quote(`${this.id}@example.com`)}, 'Site limits e2e', ${now}, ${now})`,
        `INSERT INTO auth_sessions(id, user_id, token_hash, expires_at, created_at, last_used_at)
         VALUES (${quote(crypto.randomUUID())}, ${id}, ${quote(hash(this.token))}, ${now + DAY}, ${now}, ${now})`,
      ].join("; "),
      z.unknown(),
    );
    return this;
  }

  clear() {
    const id = quote(this.id);
    d1(
      [
        `DELETE FROM site_hostname_reservations WHERE hostname IN (SELECT hostname FROM hosted_sites WHERE user_id = ${id})`,
        `DELETE FROM site_deployments WHERE user_id = ${id}`,
        `DELETE FROM hosted_sites WHERE user_id = ${id}`,
        `DELETE FROM site_creation_events WHERE user_id = ${id}`,
        `DELETE FROM server_site_limits WHERE owner_user_id = ${id}`,
        `DELETE FROM billing_subscriptions WHERE user_id = ${id}`,
        `DELETE FROM licenses WHERE user_id = ${id}`,
        `DELETE FROM remote_memberships WHERE user_id = ${id}`,
        `DELETE FROM remote_hosts WHERE owner_user_id = ${id}`,
        `DELETE FROM auth_sessions WHERE user_id = ${id}`,
        `DELETE FROM users WHERE id = ${id}`,
      ].join("; "),
      z.unknown(),
    );
  }

  addServer(name: string): Server {
    const now = Date.now();
    const server = { id: `${this.id}-${name}`, token: randomBytes(24).toString("base64url") };
    d1(
      `INSERT INTO remote_hosts(host_id, owner_user_id, name, machine_token_hash, created_at, updated_at)
       VALUES (${quote(server.id)}, ${quote(this.id)}, ${quote(name)}, ${quote(hash(server.token))}, ${now}, ${now})`,
      z.unknown(),
    );
    return server;
  }

  setLicense(users: number, status: "active" | "past_due" | "canceled", periodEnd: number) {
    const now = Date.now();
    d1(
      `DELETE FROM licenses WHERE user_id = ${quote(this.id)};
       INSERT INTO licenses(stripe_subscription_id, user_id, stripe_customer_id, users, currency, status,
         current_period_end, updated_at, tier, billing_interval)
       VALUES (${quote(`sub_${this.id}`)}, ${quote(this.id)}, ${quote(`cus_${this.id}`)}, ${users}, 'eur',
         ${quote(status)}, ${periodEnd}, ${now}, 'team', 'month')`,
      z.unknown(),
    );
  }

  setPlan(server: Server, plan: "starter" | "standard" | "pro") {
    const now = Date.now();
    d1(
      `INSERT INTO billing_subscriptions(stripe_subscription_id, user_id, stripe_customer_id, server_id, plan,
         interval, currency, amount, status, current_period_end, updated_at)
       VALUES (${quote(`sub_${server.id}`)}, ${quote(this.id)}, ${quote(`cus_${this.id}`)}, ${quote(server.id)},
         ${quote(plan)}, 'month', 'eur', 1000, 'active', ${now + 30 * DAY}, ${now})`,
      z.unknown(),
    );
  }

  setCustomLimit(server: Server, limit: number) {
    const now = Date.now();
    d1(
      `INSERT INTO server_site_limits(server_id, owner_user_id, site_limit, created_at, updated_at)
       VALUES (${quote(server.id)}, ${quote(this.id)}, ${limit}, ${now}, ${now})
       ON CONFLICT(server_id) DO UPDATE SET site_limit = excluded.site_limit, updated_at = excluded.updated_at`,
      z.unknown(),
    );
  }

  insertActiveSites(server: Server, count: number) {
    const now = Date.now();
    const rows = Array.from({ length: count }, (_, index) => {
      const siteId = crypto.randomUUID();
      return `(${quote(siteId)}, ${quote(this.id)}, ${quote(server.id)}, ${quote(`e2e-cap-${index}-${siteId.slice(0, 8)}`)},
        'Filler', '', 'vanilla', 0, 'active', ${now}, ${now})`;
    });
    for (let start = 0; start < rows.length; start += 100) {
      d1(
        `INSERT INTO hosted_sites(id, user_id, server_id, hostname, title, description, framework, spa_fallback,
           status, created_at, updated_at) VALUES ${rows.slice(start, start + 100).join(", ")}`,
        z.unknown(),
      );
    }
  }

  backdateUploads(ms: number, files: boolean) {
    const id = quote(this.id);
    d1(
      [
        `UPDATE site_deployments SET created_at = created_at - ${ms} WHERE user_id = ${id} AND status = 'uploading'`,
        ...(files
          ? [
              `UPDATE site_upload_files SET uploaded_at = uploaded_at - ${ms}
               WHERE deployment_id IN (SELECT id FROM site_deployments WHERE user_id = ${id})`,
            ]
          : []),
      ].join("; "),
      z.unknown(),
    );
  }

  leakClaim(uploadId: string, claimedAgoMs: number | null) {
    const claimedAt = claimedAgoMs === null ? "NULL" : String(Date.now() - claimedAgoMs);
    d1(
      `UPDATE site_deployments SET in_flight_uploads = 1, last_upload_claim_at = ${claimedAt}
       WHERE id = ${quote(uploadId)} AND user_id = ${quote(this.id)}`,
      z.unknown(),
    );
  }

  desktop(server: Server, fault: () => Fault | null) {
    return new HostedSiteDesktopService(this.client(fault), () => ({
      hostId: server.id,
      machineToken: server.token,
    }));
  }

  client(fault: () => Fault | null): HostedSiteAuthClient {
    const client: HostedSiteAuthClient = {
      requestAuthorized: (path, init, decoder) =>
        Effect.gen({ self: this }, function* () {
          const current = fault();
          const step = requestStep(path, init);
          const broken = current !== null && (current.step === step || current.step === "all") ? current.kind : null;
          if (broken === "offline") throw new TypeError("fetch failed");
          const send = () =>
            fetch(`${this.api}${path}`, {
              ...init,
              headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${this.token}` },
            });
          const answer = broken === "not-sent" ? null : yield* Effect.promise(send);
          if (broken === "connection-lost") throw new TypeError("fetch failed");
          const response =
            broken === null && answer
              ? answer
              : Response.json(
                  { error: { code: "site_storage_unavailable", message: STORAGE_MESSAGE } },
                  { status: 503 },
                );
          if (!response.ok) return yield* Effect.fail(yield* AuthApiError.fromResponseEffect(response));
          return decoder(yield* Effect.promise(() => response.json()));
        }).pipe(
          Effect.catchDefect((defect) => Effect.fail(defect)),
          Effect.mapError((cause) => new CentralAuthOperationError({ cause })),
        ),
    };
    return client;
  }

  async registerHost(hostId: string): Promise<string> {
    const response = await this.post("/v2/remote/hosts/register", {
      hostId,
      name: "Own site recovery",
      ownerMembershipId: `${hostId}-owner`,
      devicePublicKey: null,
      rotateCredential: true,
      automatic: true,
    });
    if (!response.ok) throw await Effect.runPromise(AuthApiError.fromResponseEffect(response));
    return registrationSchema.parse(await response.json()).machineToken;
  }

  async revokeHost(server: Server) {
    const response = await this.post(`/v2/remote/hosts/${server.id}/revoke-credential`, { machineToken: server.token });
    if (!response.ok) throw new Error(`The credential was not revoked: ${response.status} ${await response.text()}`);
  }

  removeHostMembership(hostId: string) {
    d1(`DELETE FROM remote_memberships WHERE host_id = ${quote(hostId)}`, z.unknown());
  }

  moveSite(siteId: string, hostId: string) {
    d1(`UPDATE hosted_sites SET server_id = ${quote(hostId)} WHERE id = ${quote(siteId)}`, z.unknown());
  }

  expireSite(siteId: string) {
    d1(`UPDATE hosted_sites SET expires_at = ${Date.now() - DAY} WHERE id = ${quote(siteId)}`, z.unknown());
  }

  private post(path: string, body: Record<string, string | boolean | null>) {
    return fetch(`${this.api}${path}`, {
      method: "POST",
      headers: this.headers(null, { "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    });
  }

  private headers(server: Server | null, extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}`, ...extra };
    if (server) {
      headers[HOSTED_SITE_HOST_ID_HEADER] = server.id;
      headers[HOSTED_SITE_HOST_TOKEN_HEADER] = server.token;
    }
    return headers;
  }

  async list(server: Server | null) {
    const response = await fetch(`${this.api}/v1/sites/${server ? "" : "?scope=unlinked"}`, {
      headers: this.headers(server),
    });
    if (!response.ok) throw new Error(`The list failed: ${response.status} ${await response.text()}`);
    return listSchema.parse(await response.json());
  }

  async start(server: Server | null, siteId: string | null = null) {
    const body = "<!doctype html><title>e2e</title>";
    const uploadKey = `e2e-${crypto.randomUUID()}`;
    const response = await fetch(`${this.api}/v1/sites/`, {
      method: "POST",
      headers: this.headers(server, {
        "Content-Type": "application/json",
        "Idempotency-Key": uploadKey,
      }),
      body: JSON.stringify({
        title: "Site limits e2e",
        description: "A site that checks the limits",
        framework: "vanilla",
        spaFallback: false,
        siteId,
        files: [{ path: "index.html", size: Buffer.byteLength(body), mimeType: "text/html" }],
      }),
    });
    const json = z.unknown().parse(await response.json());
    if (response.status === 201) return { ok: true as const, upload: uploadSchema.parse(json), body, uploadKey };
    const { error } = errorSchema.parse(json);
    return { ok: false as const, status: response.status, code: error.code, message: error.message };
  }

  put(upload: z.infer<typeof uploadSchema>, body: string) {
    return fetch(`${this.api}/v1/sites/uploads/${upload.uploadId}/file?path=index.html`, {
      method: "PUT",
      headers: this.headers(null, { "Content-Type": "text/html", "Content-Length": String(Buffer.byteLength(body)) }),
      body,
    });
  }

  async finish(upload: z.infer<typeof uploadSchema>, body: string): Promise<Publish> {
    const put = await this.put(upload, body);
    if (!put.ok) throw new Error(`The file upload failed: ${put.status} ${await put.text()}`);
    return this.activate(upload);
  }

  async activate(upload: z.infer<typeof uploadSchema>, releaseKey?: string): Promise<Publish> {
    const activate = await fetch(`${this.api}/v1/sites/uploads/${upload.uploadId}/activate`, {
      method: "POST",
      headers: this.headers(null, {
        "Idempotency-Key": `e2e-${crypto.randomUUID()}`,
        ...(releaseKey ? { [HOSTED_SITE_RELEASE_ON_FAILURE_HEADER]: releaseKey } : {}),
      }),
    });
    if (activate.ok) return { ok: true, siteId: upload.site.id };
    const { error } = errorSchema.parse(await activate.json());
    return { ok: false, status: activate.status, code: error.code, message: error.message };
  }

  async publish(server: Server | null): Promise<Publish> {
    const started = await this.start(server);
    if (!started.ok) return started;
    return this.finish(started.upload, started.body);
  }

  async publishMany(server: Server | null, count: number) {
    for (let index = 0; index < count; index += 1) {
      const result = await this.publish(server);
      if (!result.ok) throw new Error(`Site ${index + 1} of ${count} was refused: ${result.code} ${result.message}`);
    }
  }
}

interface Fault {
  step: "create" | "activate" | "account-list" | "all";
  kind: "answer-lost" | "connection-lost" | "not-sent" | "offline";
}

function requestStep(path: string, init: RequestInit): "create" | "activate" | "account-list" | "other" {
  if (path.endsWith("/activate")) return "activate";
  if (path === "/v1/sites/" && init.method === "GET" && !new Headers(init.headers).has(HOSTED_SITE_HOST_ID_HEADER))
    return "account-list";
  return init.method === "POST" ? "create" : "other";
}

const HIDDEN_FALLBACK = "Try again.";
const STORAGE_MESSAGE =
  "Site storage did not answer for a short time. A site that is online stays online. Try again in about 1 minute.";

function expectUploadInProgress(scenario: Scenario, step: string, result: Publish) {
  record(
    scenario,
    step,
    !result.ok && result.status === 409 && result.code === "upload_in_progress",
    result.ok ? "the site went live" : `${result.status} ${result.code}: ${result.message}`,
  );
}

function expectRefused(scenario: Scenario, step: string, result: Publish, text: string) {
  const passed = !result.ok && result.status === 409 && result.code === "site_limit" && result.message.includes(text);
  record(
    scenario,
    step,
    passed,
    result.ok ? "a site was published" : `${result.status} ${result.code}: ${result.message}`,
  );
}

function expectPublished(scenario: Scenario, step: string, result: Publish) {
  record(scenario, step, result.ok, result.ok ? result.siteId : `${result.status} ${result.code}: ${result.message}`);
}

async function expectList(
  scenario: Scenario,
  step: string,
  account: Account,
  server: Server | null,
  expected: { limit: number; used: number; reason: "shared" | "account" | null; sites?: number },
) {
  const list = await account.list(server);
  const sites = list.sites.filter((site) => site.status === "active").length;
  const reason = list.limitReason ?? null;
  record(
    scenario,
    step,
    list.limit === expected.limit &&
      list.used === expected.used &&
      reason === expected.reason &&
      (expected.sites === undefined || sites === expected.sites),
    `limit ${list.limit}, used ${list.used}, reason ${reason}, active sites ${sites}`,
  );
}

const scenarios: Record<Scenario, (account: Account) => Promise<void>> = {
  "own-site-recovery": recoverOwnSite,
  async "free-pool"(account) {
    const first = account.addServer("first");
    const second = account.addServer("second");
    await account.publishMany(first, FREE);
    record("free-pool", "the first server gets the free sites", true, `${FREE} published`);
    expectRefused("free-pool", "the second server shares it", await account.publish(second), FREE_POOL_FULL);
    await expectList("free-pool", "the first server shows its sites", account, first, {
      limit: FREE,
      used: FREE,
      reason: "shared",
      sites: FREE,
    });
    await expectList("free-pool", "the second server shows no free slot", account, second, {
      limit: 0,
      used: 0,
      reason: "shared",
      sites: 0,
    });
    await account.publishMany(null, HOSTED_SITE_UNLINKED_LIMIT);
    record("free-pool", "the unlinked bucket stays separate", true, `${HOSTED_SITE_UNLINKED_LIMIT} published`);
    expectRefused(
      "free-pool",
      "the unlinked bucket stops at its limit",
      await account.publish(null),
      `limit of ${HOSTED_SITE_UNLINKED_LIMIT} active sites`,
    );
  },

  async "license-pool"(account) {
    const first = account.addServer("first");
    const second = account.addServer("second");
    account.setLicense(2, "active", Date.now() + 30 * DAY);
    await account.publishMany(first, 4);
    await account.publishMany(second, 2);
    record("license-pool", "2 users give 6 sites on two servers", true, "4 + 2 published");
    expectRefused("license-pool", "the 7th site is refused", await account.publish(first), "share 6 active sites");
    await expectList("license-pool", "the list shows the effective limit", account, first, {
      limit: 4,
      used: 4,
      reason: "shared",
      sites: 4,
    });
    account.setLicense(3, "active", Date.now() + 30 * DAY);
    expectPublished("license-pool", "a third user gives a 7th site", await account.publish(second));
    await expectList("license-pool", "the second server gets the free slots", account, second, {
      limit: 5,
      used: 3,
      reason: "shared",
      sites: 3,
    });
    account.setLicense(3, "past_due", Date.now() - DAY);
    expectRefused("license-pool", "a lapsed license gives the free pool", await account.publish(first), FREE_POOL_FULL);
    await expectList("license-pool", "a lapsed license deletes no site", account, first, {
      limit: FREE,
      used: 4,
      reason: "shared",
      sites: 4,
    });
    account.setLicense(3, "canceled", Date.now() + 30 * DAY);
    expectRefused(
      "license-pool",
      "an ended license gives the free pool",
      await account.publish(second),
      FREE_POOL_FULL,
    );
  },

  async "server-plan"(account) {
    const pool = account.addServer("pool");
    const paid = account.addServer("paid");
    account.setLicense(1, "active", Date.now() + 30 * DAY);
    account.setPlan(paid, "starter");
    await account.publishMany(pool, 3);
    expectRefused("server-plan", "the pool of 1 user holds 3 sites", await account.publish(pool), "share 3");
    await account.publishMany(paid, STARTER);
    record("server-plan", "the Starter server has its own sites", true, `${STARTER} published with a full pool`);
    expectRefused(
      "server-plan",
      "the Starter server stops at its limit",
      await account.publish(paid),
      `${STARTER} active sites`,
    );
    await expectList("server-plan", "the Starter list shows its plan", account, paid, {
      limit: STARTER,
      used: STARTER,
      reason: null,
      sites: STARTER,
    });
  },

  async "custom-limit"(account) {
    const pool = account.addServer("pool");
    const custom = account.addServer("custom");
    account.setCustomLimit(custom, 2);
    await account.publishMany(pool, FREE);
    await account.publishMany(custom, 2);
    record("custom-limit", "the custom server gets 2 sites with a full pool", true, "2 published");
    expectRefused("custom-limit", "the custom server stops at 2", await account.publish(custom), "2 active sites");
    account.setCustomLimit(custom, 3);
    expectPublished("custom-limit", "a higher custom limit gives a site", await account.publish(custom));
    await expectList("custom-limit", "the custom list shows its limit", account, custom, {
      limit: 3,
      used: 3,
      reason: null,
      sites: 3,
    });
  },

  async race(account) {
    const first = account.addServer("first");
    const second = account.addServer("second");
    await account.publishMany(first, FREE - 1);
    const results = await Promise.all([account.start(first), account.start(second)]);
    const accepted = results.filter((result) => result.ok).length;
    const refused = results.filter((result) => !result.ok && result.code === "site_limit").length;
    record("race", "one of two creates gets the last slot", accepted === 1 && refused === 1, `${accepted} accepted`);
    for (const result of results) if (result.ok) await account.finish(result.upload, result.body);
    const lists = await Promise.all([account.list(first), account.list(second)]);
    const used = lists.reduce((sum, list) => sum + list.used, 0);
    record("race", "the pool holds only its limit", used === FREE, `${used} used`);
  },

  async "account-cap"(account) {
    const pool = account.addServer("pool");
    const custom = account.addServer("custom");
    account.setLicense(200, "active", Date.now() + 30 * DAY);
    account.setCustomLimit(custom, 1);
    account.insertActiveSites(pool, 300);
    expectRefused("account-cap", "the 301st site is refused", await account.publish(pool), "limit of 300");
    await expectList("account-cap", "the list stops at the cap", account, pool, {
      limit: 300,
      used: 300,
      reason: "account",
    });
    await expectList("account-cap", "the unlinked bucket stops at the cap", account, null, {
      limit: 0,
      used: 0,
      reason: "account",
    });
    expectPublished("account-cap", "a custom server is outside the cap", await account.publish(custom));
  },

  async "replace-retry"(account) {
    const published = await account.publish(null);
    if (!published.ok) throw new Error(`The site was refused: ${published.code} ${published.message}`);
    const failed = [await account.start(null, published.siteId), await account.start(null, published.siteId)];
    record(
      "replace-retry",
      "two replaces start",
      failed.every((result) => result.ok),
      "2 sessions",
    );
    const retry = await account.start(null, published.siteId);
    record(
      "replace-retry",
      "a third replace of the site gets a slot",
      retry.ok,
      retry.ok ? retry.upload.uploadId : `${retry.status} ${retry.code}: ${retry.message}`,
    );
    const [stale, newer] = failed;
    if (stale?.ok) {
      const put = await account.put(stale.upload, stale.body);
      const code = put.ok ? "accepted" : errorSchema.parse(await put.json()).error.code;
      record("replace-retry", "the oldest replace is closed", code === "upload_expired", code);
    }
    if (newer?.ok) {
      const put = await account.put(newer.upload, newer.body);
      record("replace-retry", "the newer replace stays open", put.ok, String(put.status));
    }
    if (retry.ok) {
      expectPublished("replace-retry", "the third replace publishes", await account.finish(retry.upload, retry.body));
    }
    const server = account.addServer("roomy");
    account.setCustomLimit(server, 3);
    const fresh = [await account.start(server), await account.start(server)];
    record(
      "replace-retry",
      "two new sites start",
      fresh.every((result) => result.ok),
      "2 sessions",
    );
    const refused = await account.start(null, published.siteId);
    record(
      "replace-retry",
      "a replace keeps the uploads of new sites",
      !refused.ok && refused.code === "upload_session_limit",
      refused.ok ? "a slot was freed" : refused.code,
    );
  },

  async "idle-new-upload"(account) {
    const pool = account.addServer("pool");
    await account.publishMany(pool, FREE - 1);
    const stopped = await account.start(pool);
    if (!stopped.ok) throw new Error(`The upload was refused: ${stopped.code} ${stopped.message}`);
    await expectList("idle-new-upload", "the stopped upload holds the slot, not shown", account, pool, {
      limit: FREE,
      used: FREE,
      reason: "shared",
      sites: FREE - 1,
    });
    expectRefused("idle-new-upload", "a live upload keeps the slot", await account.publish(pool), FREE_POOL_FULL);
    const put = await account.put(stopped.upload, stopped.body);
    record("idle-new-upload", "the stopped upload sends its file", put.ok, String(put.status));
    account.backdateUploads(61_000, false);
    expectRefused(
      "idle-new-upload",
      "a recent file upload keeps the slot",
      await account.publish(pool),
      FREE_POOL_FULL,
    );
    account.backdateUploads(61_000, true);
    expectPublished("idle-new-upload", "a new site takes the slot of the idle upload", await account.publish(pool));
    const late = await account.put(stopped.upload, stopped.body);
    const code = late.ok ? "accepted" : errorSchema.parse(await late.json()).error.code;
    record("idle-new-upload", "the idle upload is closed", code === "upload_expired", code);
    await expectList("idle-new-upload", "the pool holds only its limit", account, pool, {
      limit: FREE,
      used: FREE,
      reason: "shared",
      sites: FREE,
    });
  },

  async "failed-new-upload"(account) {
    const server = account.addServer("pool");
    await account.publishMany(server, FREE - 1);
    const started = await account.start(server);
    if (!started.ok) throw new Error(`The upload was refused: ${started.code} ${started.message}`);
    const { upload, uploadKey } = started;
    async function check(step: string, key: string | undefined, expected: string) {
      const result = await account.activate(upload, key);
      const code = result.ok ? "published" : result.code;
      record("failed-new-upload", step, code === expected, code);
    }
    await check("an older client can still send the missing file", undefined, "upload_incomplete");
    await check("another upload key cannot free the slot", crypto.randomUUID(), "upload_incomplete");
    account.leakClaim(upload.uploadId, 0);
    await check("an active file upload keeps its slot", uploadKey, "upload_incomplete");
    account.leakClaim(upload.uploadId, 91_000);
    await check("the failed upload releases the slot", uploadKey, "upload_released");
    await expectList("failed-new-upload", "the list has a free slot", account, server, {
      limit: FREE,
      used: FREE - 1,
      reason: "shared",
      sites: FREE - 1,
    });
    expectPublished("failed-new-upload", "the next publish starts immediately", await account.publish(server));
  },

  async "leaked-claim"(account) {
    const published = await account.publish(null);
    if (!published.ok) throw new Error(`The site was refused: ${published.code} ${published.message}`);
    const replace = await account.start(null, published.siteId);
    if (!replace.ok) throw new Error(`The replace was refused: ${replace.code} ${replace.message}`);
    const put = await account.put(replace.upload, replace.body);
    record("leaked-claim", "the replace sends its file", put.ok, String(put.status));
    account.leakClaim(replace.upload.uploadId, null);
    expectUploadInProgress(
      "leaked-claim",
      "a claim of the old Worker keeps the replace waiting",
      await account.activate(replace.upload),
    );
    account.leakClaim(replace.upload.uploadId, 0);
    expectUploadInProgress(
      "leaked-claim",
      "a recent claim keeps the replace waiting",
      await account.activate(replace.upload),
    );
    account.leakClaim(replace.upload.uploadId, 91_000);
    expectPublished(
      "leaked-claim",
      "a stopped file upload does not block the replace after its lease",
      await account.activate(replace.upload),
    );

    const pool = account.addServer("pool");
    await account.publishMany(pool, FREE - 1);
    const stopped = await account.start(pool);
    if (!stopped.ok) throw new Error(`The upload was refused: ${stopped.code} ${stopped.message}`);
    const sent = await account.put(stopped.upload, stopped.body);
    record("leaked-claim", "the new site sends its file", sent.ok, String(sent.status));
    account.backdateUploads(61_000, true);
    account.leakClaim(stopped.upload.uploadId, 0);
    expectRefused(
      "leaked-claim",
      "a recent claim keeps the slot of the new site",
      await account.publish(pool),
      FREE_POOL_FULL,
    );
    account.leakClaim(stopped.upload.uploadId, 91_000);
    expectPublished(
      "leaked-claim",
      "a new site takes the slot of a stopped upload after its lease",
      await account.publish(pool),
    );
    const late = await account.put(stopped.upload, stopped.body);
    const code = late.ok ? "accepted" : errorSchema.parse(await late.json()).error.code;
    record("leaked-claim", "the stopped upload is closed", code === "upload_expired", code);
  },

  async "desktop-recovery"(account) {
    const server = account.addServer("pool");
    await account.publishMany(server, FREE - 1);
    const sourcePath = mkdtempSync(join(tmpdir(), "openbot-site-e2e-"));
    writeFileSync(join(sourcePath, "index.html"), "<!doctype html><title>e2e</title>");
    let fault: Fault | null = null;
    const desktop = account.desktop(server, () => fault);
    const limitText = sourceText("error.site.sharedLimit");
    async function publish(title: string, next: Fault | null = null) {
      fault = next;
      const input = { sourcePath, title, description: "A site that checks the recovery" };
      const result = await Effect.runPromise(
        desktop.publish(input).pipe(
          Effect.map((site) => ({ siteId: site.id, shown: "published" })),
          Effect.catch((failure) =>
            Effect.succeed({ siteId: null, shown: userErrorMessage(failure.cause, HIDDEN_FALLBACK) }),
          ),
        ),
      );
      fault = null;
      return result;
    }
    const check = (step: string, passed: boolean, detail: string) => record("desktop-recovery", step, passed, detail);
    const asksToRetry = (shown: string) => shown.startsWith("Check the site list.");
    const namesHiddenUpload = (shown: string) =>
      shown.startsWith("An unfinished upload holds a slot") && shown.endsWith(limitText);
    async function remove(siteId: string | null) {
      if (siteId) await Effect.runPromise(desktop.delete(siteId));
    }
    async function expectLimitOnly(step: string, title: string) {
      const { shown } = await publish(title);
      check(step, shown === limitText, shown);
    }
    try {
      const now = Date.now;
      Date.now = () => now() - 14 * 60_000;
      const offline = await publish("First", { step: "all", kind: "offline" }).finally(() => {
        Date.now = now;
      });
      check("an offline publish keeps the network message", /connect/iu.test(offline.shown), offline.shown);
      const lostCreate = await publish("First", { step: "create", kind: "answer-lost" });
      check("a lost create answer says how to recover", asksToRetry(lostCreate.shown), lostCreate.shown);
      check("the time starts at the last attempt", lostCreate.shown.includes("up to 15 min"), lostCreate.shown);
      const list = { limit: FREE, reason: "shared" as const };
      await expectList("desktop-recovery", "the hidden upload holds the slot", account, server, {
        ...list,
        used: FREE,
        sites: FREE - 1,
      });
      const other = await publish("Second");
      check("another publish names the hidden upload and the limit", namesHiddenUpload(other.shown), other.shown);
      const resumed = await publish("First");
      check("the same publish finishes the upload", resumed.siteId !== null, resumed.shown);
      await expectLimitOnly("a visible site gives only the limit", "Second");
      await remove(resumed.siteId);

      const unsent = await publish("Unsent", { step: "create", kind: "not-sent" });
      check("a create that took no slot gives no hint", !asksToRetry(unsent.shown), unsent.shown);

      const lostActivation = await publish("Third", { step: "activate", kind: "connection-lost" });
      check("a lost connection says to check the list", asksToRetry(lostActivation.shown), lostActivation.shown);
      check(
        "a lost connection gives a readable reason",
        !/fetch failed/iu.test(lostActivation.shown),
        lostActivation.shown,
      );
      await expectList("desktop-recovery", "the site is live", account, server, { ...list, used: FREE, sites: FREE });
      await expectLimitOnly("a live site with a lost answer gives only the limit", "Second");
      const replayed = await publish("Third");
      check("the same publish returns the live site", replayed.siteId !== null, replayed.shown);
      await remove(replayed.siteId);

      const failed = await publish("Fourth", { step: "activate", kind: "not-sent" });
      check("an unsent activation says how to recover", asksToRetry(failed.shown), failed.shown);
      account.backdateUploads(120_000, true);
      const taker = await publish("Fifth");
      check("another site takes the idle slot", taker.siteId !== null, taker.shown);
      await expectLimitOnly("a slot that another site took gives only the limit", "Sixth");
      await remove(taker.siteId);
      const restarted = await publish("Fourth");
      check("the failed publish starts again", restarted.siteId !== null, restarted.shown);
      await remove(restarted.siteId);

      const limits = [
        limitText,
        sourceText("error.site.serverLimit", { count: 1000 }),
        sourceText("error.site.unlinkedLimit", { count: 1000 }),
        sourceText("error.site.accountLimit", { count: 1000 }),
      ];
      const reasons = [
        STORAGE_MESSAGE,
        sourceText("error.auth.serviceError"),
        sourceText("error.kind.network"),
        sourceText("error.kind.timeout"),
      ];
      for (const locale of TRANSLATED_LOCALES) {
        const hiddenReasons = reasons.filter((reason) => {
          const cause = new Error(sourceText("error.site.uploadUnconfirmed", { minutes: 15, reason }));
          const shown = userErrorMessage(cause, HIDDEN_FALLBACK, locale);
          const own = sourceTranslateFor(locale)("error.site.uploadUnconfirmed", { minutes: 15, reason: "" }).trim();
          return !shown.startsWith(own);
        });
        check(
          `the app shows the recovery text with each reason (${locale})`,
          hiddenReasons.length === 0,
          `${hiddenReasons.length} hidden`,
        );
        const hidden = limits.filter((reason) => {
          const cause = new Error(sourceText("error.site.hiddenUploadLimit", { minutes: 15, reason }));
          const shown = userErrorMessage(cause, HIDDEN_FALLBACK, locale);
          const own = sourceTranslateFor(locale)("error.site.hiddenUploadLimit", { minutes: 15, reason: "" }).trim();
          return !shown.startsWith(own);
        });
        check(
          `the app shows the hint with each limit text (${locale})`,
          hidden.length === 0,
          `${hidden.length} hidden`,
        );
      }
    } finally {
      rmSync(sourcePath, { recursive: true, force: true });
    }
  },
};

interface ClientEvents {
  notification: [AppServerNotification];
  request: [AppServerRequest];
  diagnostic: [string];
  exit: [Error | null];
}

class ToolCaller extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = "codex" as const;
  readonly running = true;
  answer: string | null = null;

  start(): void {}

  stop() {
    return Effect.void;
  }

  request<T>(): Effect.Effect<T, ProviderClientOperationError> {
    return Effect.fail(new ProviderClientOperationError({ cause: new Error("This client makes no requests.") }));
  }

  notify(): void {}

  respond(_id: RequestId, result: unknown): void {
    this.answer = JSON.stringify(result);
  }

  respondError(_id: RequestId, error: { code: number; message: string }): void {
    this.answer = error.message;
  }
}

async function recoverOwnSite(account: Account) {
  const root = mkdtempSync(join(tmpdir(), "openbot-site-recovery-"));
  const hostId = `${account.id}-own`;
  const otherId = account.addServer("other").id;
  let token: string | null = await account.registerHost(hostId);
  let fault: Fault | null = null;
  let registrations = 0;
  const warnings: string[] = [];
  const service = new HostedSiteDesktopService(
    account.client(() => fault),
    () => (token ? { hostId, machineToken: token } : null),
    undefined,
    {
      hostId: () => hostId,
      register: () =>
        Effect.tryPromise({
          try: async () => {
            registrations += 1;
            token = await account.registerHost(hostId);
          },
          catch: (cause) => new CentralAuthOperationError({ cause }),
        }),
      warn: (_message, cause) => warnings.push(cause instanceof Error ? cause.message : String(cause)),
    },
  );
  const database = new OpenBotDatabase(join(root, "state"));
  const store = new AgentStore(join(root, "state"), join(root, "home"), database);
  const conversation = new ConversationRuntime(
    store,
    () => {},
    () => store.list(),
  );
  const check = (step: string, passed: boolean, detail: string) => record("own-site-recovery", step, passed, detail);
  try {
    await runCauseEffect(store.initialize());
    const agent = await runCauseEffect(
      store.createAgent({ name: "Sites", description: "Publishes sites", avatarSeed: "sites", avatarHue: null }),
    );
    const threadId = store.ensureThreadIdNow(agent.id);
    conversation.bindThread(threadId, agent.id, threadId);
    const sourcePath = join(agent.workspacePath, "site");
    mkdirSync(sourcePath, { recursive: true });
    const coordinator = new HostedSiteCoordinator({
      store,
      conversation,
      hostedSites: {
        list: () => service.list().pipe(toHostedSiteOperationFailed),
        publish: (input, roots) => service.publish(input, roots).pipe(toHostedSiteOperationFailed),
        replace: (input, roots) => service.replace(input, roots).pipe(toHostedSiteOperationFailed),
        delete: (siteId) => service.delete(siteId).pipe(toHostedSiteOperationFailed),
      },
      emitError: () => {},
      reportFailure: () => {},
      isStopping: () => false,
      redact: (text) => text,
    });
    const call = async (tool: HostedSiteMutationTool, siteId: string | null, title: string) => {
      writeFileSync(join(sourcePath, "index.html"), `<!doctype html><title>${title}</title>`);
      const client = new ToolCaller();
      const id = crypto.randomUUID();
      const args = { sourcePath, title, description: "A site that checks the recovery", ...(siteId ? { siteId } : {}) };
      const params = { threadId, turnId: `turn-${id}`, callId: id, namespace: null, tool, arguments: args };
      const request = { method: "item/tool/call", id, params };
      const prepared = await Effect.runPromise(coordinator.prepareApproval(client, request, params, tool));
      if (prepared) {
        await Effect.runPromise(
          coordinator.resolveApproval(prepared.mutation, { client, id, agentId: agent.id }, "accept"),
        );
      }
      return { asked: prepared !== null, answer: client.answer ?? "" };
    };
    const signOut = async () => {
      if (token) await account.revokeHost({ id: hostId, token });
      token = null;
      registrations = 0;
    };
    const refusal = sourceText("error.site.notListedHere");
    const refused = (result: { asked: boolean; answer: string }) => !result.asked && result.answer.includes(refusal);

    await call("publish_site", null, "First");
    const [site] = (await Effect.runPromise(service.list())).sites;
    if (!site) throw new Error("The site was not published.");
    check("the site belongs to this server", site.serverId === hostId, String(site.serverId));

    await signOut();
    const listed = await Effect.runPromise(service.list());
    check(
      "the list shows the site at the same address with no credential",
      listed.sites.length === 1 && listed.sites[0]?.url === site.url && listed.used === 1,
      `${listed.sites.length} listed, used ${listed.used}`,
    );
    check("the list registers the host once", registrations === 1, String(registrations));

    await signOut();
    const replaced = await call("replace_site", site.id, "Second");
    const [after] = (await Effect.runPromise(service.list())).sites;
    check(
      "replace_site keeps the address with no credential",
      replaced.asked && after?.id === site.id && after.url === site.url && after.title === "Second",
      `${after?.title} at ${after?.url}`,
    );
    check("the host registers once", registrations === 1, String(registrations));

    await call("publish_site", null, "Extra");
    const extra = (await Effect.runPromise(service.list())).sites.find((entry) => entry.title === "Extra");
    if (!extra) throw new Error("The extra site was not published.");
    await signOut();
    const deleted = await call("delete_site", extra.id, "Extra");
    const left = (await Effect.runPromise(service.list())).sites.map((entry) => entry.id);
    check(
      "delete_site removes the site with no credential",
      deleted.asked && left.length === 1 && left[0] === site.id,
      deleted.answer,
    );

    await signOut();
    account.moveSite(site.id, otherId);
    const other = await call("replace_site", site.id, "Third");
    check("a site of another server is refused", refused(other), other.answer);
    check("the refusal does not name the other server", !other.answer.includes(otherId), other.answer);
    check("a site of another server does not register the host", registrations === 0, String(registrations));

    account.moveSite(site.id, hostId);
    fault = { step: "account-list", kind: "not-sent" };
    const failedLookup = await Effect.runPromise(service.list());
    fault = null;
    check(
      "a failed lookup lists the unlinked sites",
      failedLookup.sites.length === 0 && registrations === 0 && warnings.length === 1,
      warnings.join("; "),
    );

    account.removeHostMembership(hostId);
    const removed = await call("replace_site", site.id, "Fourth");
    check("a removed server stays removed", refused(removed) && token === null, warnings.at(-1) ?? "no warning");

    account.expireSite(site.id);
    registrations = 0;
    const expired = await call("replace_site", site.id, "Fifth");
    check("an expired site is refused", refused(expired) && registrations === 0, expired.answer);
  } finally {
    database.close();
    rmSync(root, { recursive: true, force: true });
  }

  for (const locale of TRANSLATED_LOCALES) {
    const shown = userErrorMessage(new Error(sourceText("error.site.notListedHere")), HIDDEN_FALLBACK, locale);
    const own = sourceTranslateFor(locale)("error.site.notListedHere");
    check(`the app shows the refusal (${locale})`, shown === own && own.length <= 300, `${own.length} characters`);
  }
}

async function main(args: string[]) {
  requireAppsD1TruthOnMain(
    readAppsD1Truth({
      wrangler: join(ROOT, "node_modules/.bin/wrangler"),
      cwd: join(ROOT, "apps/auth-api"),
      location: "--local",
      env: developmentChildEnvironment(process.env, "app"),
    }),
    "The hosted site limits E2E",
  );
  const api = args[args.indexOf("--api") + 1];
  if (!args.includes("--api") || !api) throw new Error("Pass --api <Worker origin>.");
  const chosen = SCENARIOS.filter((scenario) => args.includes(scenario));
  for (const scenario of chosen.length > 0 ? chosen : SCENARIOS) {
    const account = new Account(scenario, api);
    try {
      await scenarios[scenario](account.setUp());
    } catch (error) {
      record(scenario, "scenario finished", false, error instanceof Error ? error.message : String(error));
    } finally {
      account.clear();
    }
  }
  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify({ run: new Date().toISOString(), api, steps }, null, 2)}\n`);
  print(`Report: ${REPORT}`);
  if (steps.some((step) => step.result === "fail")) process.exitCode = 1;
}

await main(process.argv.slice(2));
