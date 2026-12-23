import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import type { AgentDatabaseHostMessage } from "../src/backend/agent-data/agent-database-protocol";
import { isDamagedDatabaseCode } from "../src/backend/database/database-check-worker";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build/database-check-read-ahead-e2e");
const HOST = join(ROOT, "src/backend/agent-data/agent-database-host.ts");
const PAGE_BYTES = 4_096;
const ROWS = 40_000;

type CheckResult = { problems: string[]; code: number | null };

function checkInHost(databasePath: string): Promise<CheckResult> {
  return new Promise((done, fail) => {
    const host = spawn("node", [HOST], { stdio: ["pipe", "pipe", "inherit"] });
    host.once("error", fail);
    host.once("exit", () => fail(new Error("The check process stopped before the check ended.")));
    createInterface({ input: host.stdout }).on("line", (line) => {
      const message: AgentDatabaseHostMessage = JSON.parse(line);
      if ("kind" in message) {
        host.stdin.write(`${JSON.stringify({ kind: "integrity-check", id: 1, databasePath })}\n`);
        return;
      }
      done(
        message.ok
          ? { problems: message.result.rows.map((row) => String(row[0])), code: null }
          : { problems: [], code: message.failure.sqliteCode ?? null },
      );
      host.kill("SIGKILL");
    });
  });
}

function build(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA wal_autocheckpoint = 0");
  db.exec("CREATE TABLE rows (id TEXT PRIMARY KEY, body TEXT NOT NULL) WITHOUT ROWID");
  db.prepare(
    "WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ?) INSERT INTO rows SELECT hex(randomblob(12)), hex(randomblob(900)) FROM seq",
  ).run(ROWS);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  return db;
}

function damage(path: string): void {
  const file = openSync(path, "r+");
  const noise = Buffer.alloc(PAGE_BYTES, 0x5a);
  const pages = Math.floor(statSync(path).size / PAGE_BYTES);
  for (let page = Math.floor(pages / 2); page < Math.floor(pages / 2) + 8; page++)
    writeSync(file, noise, 0, PAGE_BYTES, page * PAGE_BYTES);
  closeSync(file);
}

const isDamaged = (result: CheckResult) =>
  isDamagedDatabaseCode(result.code ?? 0) || (result.problems.length > 0 && result.problems[0] !== "ok");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const path = join(OUT, "openbot.db");
const checks: Record<string, boolean> = {};

const open = build(path);
open.prepare("INSERT INTO rows VALUES ('only-in-the-log', 'x')").run();
const fileBytes = statSync(path).size;
const healthy = await checkInHost(path);
checks.healthyFilePasses = healthy.problems.length === 1 && healthy.problems[0] === "ok";
checks.checkKeepsTheWriteAheadLog = existsSync(`${path}-wal`) && statSync(`${path}-wal`).size > 0;
checks.openConnectionStillReadsAndWrites =
  open.prepare("DELETE FROM rows WHERE id = 'only-in-the-log'").run().changes === 1;
open.close();

damage(path);
checks.damagedFileIsFound = isDamaged(await checkInHost(path));

const notADatabase = join(OUT, "not-a-database.db");
writeFileSync(notADatabase, Buffer.alloc(PAGE_BYTES * 4, 0x41));
checks.otherFileIsFound = isDamaged(await checkInHost(notADatabase));

const missing = await checkInHost(join(OUT, "missing.db"));
checks.missingFileIsNotCalledDamaged = missing.code === 14 && !isDamaged(missing);

rmSync(path, { force: true });
rmSync(notADatabase, { force: true });
const passed = Object.values(checks).every(Boolean);
const report = { fileBytes, checks, passed };
writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!passed) process.exitCode = 1;
