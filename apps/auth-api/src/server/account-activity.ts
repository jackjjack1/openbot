import { type DynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect, Schema } from "effect";
import type { AccountEventDelivery } from "./account-analytics";

export const ACCOUNT_ACTIVITY_TIME_ZONE = "Europe/Warsaw";
export const MAX_REPORTED_ACCOUNTS = 50;
const SNAPSHOT_DELAY_MS = 15 * 60_000;
const MAX_ROW_AGE_MS = 7 * 24 * 60 * 60_000;
const DELETE_CHUNK_ROWS = 10_000;
const DELETE_CHUNKS_PER_RUN = 20;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: ACCOUNT_ACTIVITY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

class AccountActivityError extends Schema.TaggedError<AccountActivityError>()("AccountActivityError", {}) {}

export function accountActivityDay(now: number): string {
  return DAY_FORMAT.format(new Date(now));
}

export function readReportedAccounts(body: DynamicRecord): string[] | null {
  const accounts = body.accounts;
  if (!Array.isArray(accounts) || accounts.length === 0 || accounts.length > MAX_REPORTED_ACCOUNTS) return null;
  const valid = accounts.filter((account): account is string => isString(account) && ACCOUNT_ID_PATTERN.test(account));
  return valid.length === accounts.length ? [...new Set(valid)] : null;
}

const ownedMembers = Effect.fn("AccountActivity.ownedMembers")(function* (
  database: D1Database,
  ownerId: string,
  accounts: readonly string[],
) {
  if (accounts.length === 0) return new Set<string>();
  const rows = yield* Effect.tryPromise({
    try: () =>
      database
        .prepare(
          `SELECT DISTINCT m.user_id FROM remote_memberships m
           JOIN remote_hosts h ON h.host_id = m.host_id
           WHERE h.owner_user_id = ? AND m.status = 'active' AND m.removed_at IS NULL
             AND m.user_id IN (${accounts.map(() => "?").join(", ")})`,
        )
        .bind(ownerId, ...accounts)
        .all<{ user_id: string }>(),
    catch: () => new AccountActivityError({}),
  });
  return new Set(rows.results.map((row) => row.user_id));
});

export const recordAccountActivity = Effect.fn("AccountActivity.record")(function* (
  database: D1Database,
  callerId: string,
  accounts: readonly string[],
  now: number,
) {
  const members = yield* ownedMembers(
    database,
    callerId,
    accounts.filter((account) => account !== callerId),
  );
  const recorded = accounts.filter((account) => account === callerId || members.has(account));
  if (recorded.length === 0) return { recorded: 0 };
  const day = accountActivityDay(now);
  const insertCaller = database.prepare(
    `INSERT OR IGNORE INTO account_active_days(day, account_id)
     SELECT ?, id FROM users WHERE id = ? AND analytics_enabled IS NOT 0`,
  );
  const insertMember = database.prepare(
    `INSERT OR IGNORE INTO account_active_days(day, account_id)
     SELECT ?, id FROM users WHERE id = ? AND analytics_enabled = 1`,
  );
  yield* Effect.tryPromise({
    try: () =>
      database.batch(
        recorded.map((account) => (account === callerId ? insertCaller : insertMember).bind(day, account)),
      ),
    catch: () => new AccountActivityError({}),
  });
  return { recorded: recorded.length };
});

const deleteDay = Effect.fn("AccountActivity.deleteDay")(function* (
  database: D1Database,
  day: string,
  maxChunks: number,
) {
  for (let chunk = 1; chunk <= maxChunks; chunk += 1) {
    const deleted = yield* Effect.tryPromise({
      try: () =>
        database
          .prepare(
            `DELETE FROM account_active_days WHERE rowid IN (
               SELECT rowid FROM account_active_days WHERE day = ? LIMIT ?
             )`,
          )
          .bind(day, DELETE_CHUNK_ROWS)
          .run(),
      catch: () => new AccountActivityError({}),
    });
    if (deleted.meta.changes < DELETE_CHUNK_ROWS) return chunk;
  }
  return maxChunks;
});

export const sendAccountActivitySnapshots = Effect.fn("AccountActivity.sendSnapshots")(function* (
  database: D1Database,
  deliver: AccountEventDelivery,
  now: number,
) {
  const oldestDay = accountActivityDay(now - MAX_ROW_AGE_MS);
  const closedBefore = accountActivityDay(now - SNAPSHOT_DELAY_MS);
  let chunks = DELETE_CHUNKS_PER_RUN;
  let after = "";
  while (chunks > 0) {
    const next = yield* Effect.tryPromise({
      try: () =>
        database
          .prepare(
            `SELECT day, EXISTS (SELECT 1 FROM account_activity_sent_days s WHERE s.day = d.day) AS sent
               FROM account_active_days d WHERE day > ? AND day < ? ORDER BY day LIMIT 1`,
          )
          .bind(after, closedBefore)
          .first<{ day: string; sent: number }>(),
      catch: () => new AccountActivityError({}),
    });
    if (!next) break;
    const { day } = next;
    after = day;
    if (day >= oldestDay && next.sent === 0) {
      const counted = yield* Effect.tryPromise({
        try: () =>
          database
            .prepare(
              `SELECT COUNT(*) AS total, EXISTS (SELECT 1 FROM account_activity_sent_days WHERE day = ?1) AS sent
                 FROM account_active_days WHERE day = ?1`,
            )
            .bind(day)
            .first<{ total: number; sent: number }>(),
        catch: () => new AccountActivityError({}),
      });
      if (!counted || counted.total === 0) continue;
      if (counted.sent === 0) {
        const delivered = yield* deliver({ name: "account_activity_snapshot", day, activeAccounts: counted.total });
        if (!delivered) continue;
        yield* Effect.tryPromise({
          try: () =>
            database.prepare("INSERT OR IGNORE INTO account_activity_sent_days(day) VALUES (?)").bind(day).run(),
          catch: () => new AccountActivityError({}),
        });
      }
    }
    chunks -= yield* deleteDay(database, day, chunks);
  }
  yield* Effect.tryPromise({
    try: () => database.prepare("DELETE FROM account_activity_sent_days WHERE day < ?").bind(oldestDay).run(),
    catch: () => new AccountActivityError({}),
  });
});
