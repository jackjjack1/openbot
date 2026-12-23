import { readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import { BACKEND_TEAM_ROLE_ID } from "../src/server/hosted-pool-alert";
import { HostedServerService } from "../src/server/hosted-server-service";
import { sqliteD1 } from "./sqlite-d1";

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT = join(ROOT, ".openbot-build", "hosted-late-move-alert-e2e");
const MIGRATIONS = join(ROOT, "apps", "auth-api", "migrations");
const WEBHOOK = "https://discord.com/api/webhooks/1/test";
const MINUTE = 60_000;

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

async function run() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const name of readdirSync(MIGRATIONS).sort()) database.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
  const t0 = Date.UTC(2026, 11, 22, 9);
  const clock = { now: t0 };
  database
    .prepare("INSERT INTO users(id, identity_key, email, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
    .run("owner", "email:owner@example.test", "owner@example.test");
  const server = (
    id: string,
    values: { requestedAt?: number; startedAt?: number; observed?: string; deletionAt?: number },
  ) =>
    database
      .prepare(
        `INSERT INTO hosted_servers(
           server_id, owner_user_id, name, provider_sandbox_id, size, plan, billing_interval, currency,
           desired_state, observed_state, idempotency_key, last_active_at, move_requested_at, move_started_at,
           deletion_scheduled_at, created_at, updated_at
         ) VALUES (?, 'owner', 'Cloud server', ?, 'small', 'standard', 'month', 'eur',
           'running', ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        `bx_${id}`,
        values.observed ?? "running",
        `key-${id}`,
        t0 + 600 * MINUTE,
        values.requestedAt ?? null,
        values.startedAt ?? null,
        values.deletionAt ?? null,
        t0,
      );
  server("waiting0-server", { requestedAt: t0 });
  server("started0-server", { startedAt: t0 });
  server("ordinary-server", {});
  server("deleting-server", { requestedAt: t0, deletionAt: t0 + 9_000 * MINUTE });

  const alerts: string[] = [];
  const moveMentions: unknown[] = [];
  const work: Promise<void>[] = [];
  const service = new HostedServerService(
    {
      DB: sqliteD1(database),
      HOSTED_SERVERS_ENABLED: "true",
      BOAT_API_KEY: "boat-key",
      HOSTED_POOL_ALERT_WEBHOOK_URL: WEBHOOK,
    },
    {
      fetch: async (input: string, init: RequestInit) => {
        if (input.startsWith(WEBHOOK)) {
          const message = JSON.parse(String(init.body));
          alerts.push(String(message.content));
          if (String(message.content).includes("**Move ")) moveMentions.push(message.allowed_mentions);
          return new Response(null, { status: 204 });
        }
        return Response.json({ ok: true, sandbox: { id: "sandbox", state: "running" } });
      },
      now: () => clock.now,
      schedule: (effect) => work.push(Effect.runPromise(effect)),
    },
  );
  const tick = async (minute: number) => {
    alerts.splice(0);
    clock.now = t0 + minute * MINUTE;
    await Effect.runPromise(service.tick(clock.now));
    await Promise.all(work.splice(0));
    return alerts.filter((text) => text.includes("**Move "));
  };

  const sent = new Map<number, string[]>();
  for (let minute = 5; minute <= 130; minute += 5) sent.set(minute, await tick(minute));
  const minutesWith = (text: string) =>
    [...sent].filter(([, texts]) => texts.some((item) => item.includes(text))).map(([minute]) => minute);

  check(
    "a requested move that does not start gives an alert at 15 minutes, then one each hour",
    JSON.stringify(minutesWith("waiting0")) === "[15,75]",
    minutesWith("waiting0"),
  );
  check(
    "a started move that does not end gives an alert at 60 minutes, then one each hour",
    JSON.stringify(minutesWith("started0")) === "[60,120]",
    minutesWith("started0"),
  );
  check(
    "the alert tells the state and the time",
    sent.get(15)?.[0]?.includes("not started") === true &&
      sent.get(15)?.[0]?.includes("requested 15 min ago") === true &&
      sent.get(60)?.[0]?.includes("not finished") === true,
    [sent.get(15), sent.get(60)],
  );
  check(
    "each alert tags the backend team",
    [...sent.values()].flat().every((text) => text.startsWith(`<@&${BACKEND_TEAM_ROLE_ID}> `)) &&
      moveMentions.length === 4 &&
      moveMentions.every((item) => isDeepStrictEqual(item, { parse: [], roles: [BACKEND_TEAM_ROLE_ID] })),
    moveMentions,
  );
  check(
    "a server with no move and a server with a planned deletion give no alert",
    minutesWith("ordinary").length === 0 && minutesWith("deleting").length === 0,
  );
  database.exec("UPDATE hosted_servers SET move_requested_at = NULL, move_started_at = NULL");
  check("no alert after the moves end", (await tick(135)).length === 0 && (await tick(180)).length === 0);

  const passed = checks.every((item) => item.passed);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
  for (const item of checks) console.log(`${item.passed ? "ok  " : "FAIL"} ${item.name}`);
  if (!passed) {
    console.error(
      JSON.stringify(
        checks.filter((item) => !item.passed),
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

await run();
