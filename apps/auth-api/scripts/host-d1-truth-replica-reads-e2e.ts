import { readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type HostD1Mode, hostD1WriteTruth, resolveHostD1Truth, withHostD1Truth } from "../src/server/host-d1";
import { sqliteD1 } from "./sqlite-d1";

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT = join(ROOT, ".openbot-build", "host-d1-truth-replica-reads");
const HOST_MIGRATIONS = join(ROOT, "apps", "auth-api", "migrations-hosts");
const NOW = 1_800_000_000_000;

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
  console.log(`${passed ? "PASS" : "FAIL"} ${name}`);
  if (!passed && detail !== undefined) console.error(JSON.stringify(detail, null, 2));
}

interface StateValues {
  readonly truth: "main" | "host";
  readonly closed: number;
  readonly reverse: number;
  readonly hold: string | null;
  readonly synced: boolean;
}

const HOST_SETTLED: StateValues = { truth: "host", closed: 0, reverse: 1, hold: null, synced: true };
const MAIN_SETTLED: StateValues = { truth: "main", closed: 0, reverse: 0, hold: null, synced: true };

function stateDatabase(values: StateValues): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  for (const name of readdirSync(HOST_MIGRATIONS)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    database.exec(readFileSync(join(HOST_MIGRATIONS, name), "utf8"));
  }
  database
    .prepare(
      "UPDATE host_d1_state SET truth = ?, closed = ?, reverse = ?, hold = ?, updated_at = ?, synced_at = ? WHERE id = 1",
    )
    .run(values.truth, values.closed, values.reverse, values.hold, NOW, values.synced ? NOW : null);
  return database;
}

interface FakeHostD1 {
  readonly binding: D1Database;
  readonly reads: string[];
}

function replicatedHostD1(
  primary: StateValues,
  replica: StateValues,
  options?: { replicaFails?: boolean },
): FakeHostD1 {
  const primaryD1 = sqliteD1(stateDatabase(primary));
  const replicaD1 = sqliteD1(stateDatabase(replica));
  const reads: string[] = [];
  const counted = (target: string, source: D1Database) => (query: string) => {
    if (/FROM\s+host_d1_state\b/i.test(query)) reads.push(target);
    if (target === "replica" && options?.replicaFails) throw new Error("D1_ERROR: replica unavailable");
    return source.prepare(query);
  };
  const binding: D1Database = {
    prepare: counted("primary", primaryD1),
    batch: (statements) => primaryD1.batch(statements),
    exec: (query) => primaryD1.exec(query),
    dump: () => primaryD1.dump(),
    withSession: (constraint) => {
      const start = String(constraint ?? "first-unconstrained");
      const target = start === "first-primary" ? "primary" : "replica";
      return {
        prepare: counted(target, target === "primary" ? primaryD1 : replicaD1),
        batch: (statements) => (target === "primary" ? primaryD1 : replicaD1).batch(statements),
        getBookmark: () => null,
      };
    },
  };
  return { binding, reads };
}

function bindings(fake: FakeHostD1, mode: HostD1Mode) {
  return { HOST_DB: fake.binding, HOST_D1_MODE: mode };
}

const settledWrite = replicatedHostD1(HOST_SETTLED, HOST_SETTLED);
const settledWriteTruth = await resolveHostD1Truth(bindings(settledWrite, "write"));
const settledWriteCached = await resolveHostD1Truth(bindings(settledWrite, "write"));
check(
  "write mode: a settled host truth comes from a HOST_DB replica, then from the 60 s cache, with no primary read",
  settledWriteTruth === "host" && settledWriteCached === "host" && settledWrite.reads.join(",") === "replica",
  { settledWriteTruth, settledWriteCached, reads: settledWrite.reads },
);

const settledRead = replicatedHostD1(MAIN_SETTLED, MAIN_SETTLED);
const settledReadTruth = await resolveHostD1Truth(bindings(settledRead, "read"));
check(
  "read mode: a settled main truth comes from a HOST_DB replica with no primary read",
  settledReadTruth === "main" && settledRead.reads.join(",") === "replica",
  { settledReadTruth, reads: settledRead.reads },
);

const laggingCutover = replicatedHostD1(HOST_SETTLED, MAIN_SETTLED);
const laggingCutoverTruth = await resolveHostD1Truth(bindings(laggingCutover, "write"));
check(
  "write mode: a replica that still shows main truth after the cutover is not trusted, and the primary gives host",
  laggingCutoverTruth === "host" && laggingCutover.reads.join(",") === "replica,primary",
  { laggingCutoverTruth, reads: laggingCutover.reads },
);

for (const [label, replica] of [
  ["closed", { ...HOST_SETTLED, closed: 1 }],
  ["held", { ...HOST_SETTLED, hold: "cutover:interrupted" }],
  ["unsynced", { ...HOST_SETTLED, synced: false }],
] as const) {
  const fake = replicatedHostD1(HOST_SETTLED, replica);
  const truth = await resolveHostD1Truth(bindings(fake, "write"));
  check(
    `write mode: a ${label} replica state is not trusted, and the truth comes from the primary`,
    truth === "host" && fake.reads.join(",") === "replica,primary",
    { truth, reads: fake.reads },
  );
}

const replicaFault = { replicaFails: true };
const failingReplica = replicatedHostD1(HOST_SETTLED, HOST_SETTLED, replicaFault);
const failingReplicaError = await resolveHostD1Truth(bindings(failingReplica, "write")).then(
  () => null,
  (error: unknown) => (error instanceof Error ? error.message : String(error)),
);
replicaFault.replicaFails = false;
const recoveredTruth = await resolveHostD1Truth(bindings(failingReplica, "write"));
check(
  "write mode: a failing replica read fails the truth lookup as a failing primary read does, caches nothing, and the next lookup reads again",
  failingReplicaError?.includes("replica unavailable") === true &&
    recoveredTruth === "host" &&
    failingReplica.reads.join(",") === "replica,replica",
  { failingReplicaError, recoveredTruth, reads: failingReplica.reads },
);

const staleSettled = replicatedHostD1({ ...MAIN_SETTLED, reverse: 1 }, MAIN_SETTLED);
const staleBindings = bindings(staleSettled, "read");
const attempts: { attempt: number; truth: string }[] = [];
await withHostD1Truth(staleBindings, async (attempt) => {
  attempts.push({ attempt, truth: hostD1WriteTruth(staleBindings) ? "host" : "main" });
  if (attempt === 1) throw new Error("D1_ERROR: host_d1_moved");
  return "done";
});
check(
  "a retry after host_d1_moved reads the truth from the primary, not the replica",
  attempts.length === 2 && staleSettled.reads.join(",") === "replica,primary",
  { attempts, reads: staleSettled.reads },
);

const movedPrimary = replicatedHostD1(MAIN_SETTLED, HOST_SETTLED);
const movedBindings = bindings(movedPrimary, "write");
const movedAttempts: { attempt: number; truth: string }[] = [];
await withHostD1Truth(movedBindings, async (attempt) => {
  const truth = hostD1WriteTruth(movedBindings) ? "host" : "main";
  movedAttempts.push({ attempt, truth });
  if (truth === "host") throw new Error("D1_ERROR: host_d1_moved");
  return "done";
});
check(
  "write mode: a stale settled replica truth that sends a write to the moved side is corrected by the primary on retry",
  movedAttempts.map((entry) => entry.truth).join(",") === "host,main" &&
    movedPrimary.reads.join(",") === "replica,primary",
  { movedAttempts, reads: movedPrimary.reads },
);

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "summary.json"), `${JSON.stringify({ checks }, null, 2)}\n`);
const failed = checks.filter((entry) => !entry.passed);
console.log(`${checks.length - failed.length}/${checks.length} passed`);
if (failed.length > 0) process.exit(1);
