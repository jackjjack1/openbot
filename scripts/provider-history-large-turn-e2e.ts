import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Duration, Effect } from "effect";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { compactImportedProviderHistory, importProviderHistory } from "../src/backend/provider-history-import";

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-history-large-turn");
const CHILD_TIMEOUT_MS = 90_000;
const MIB = 1024 ** 2;
const ITEM_BYTES = 100 * 1024;
const FRAGMENT_ITEMS = 10;
const AGENT_ID = "large-turn-agent";
const SESSION_ID = "large-turn-session";
const MAX_GROWTH_MIB = 20;

interface CaseShape {
  turns: number;
  itemsPerTurn: number;
  heapMib: number;
}

const CASES = {
  largeTurn: { turns: 1, itemsPerTurn: 1_500, heapMib: 160 },
  manyTurns: { turns: 50, itemsPerTurn: 30, heapMib: 160 },
  stoppedCleanup: { turns: 1, itemsPerTurn: 300, heapMib: 160 },
} satisfies Record<string, CaseShape>;

type CaseName = keyof typeof CASES;

function isCaseName(value: string | undefined): value is CaseName {
  return value !== undefined && Object.hasOwn(CASES, value);
}

function flag(name: string): string | undefined {
  return process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function numberOf(database: OpenBotDatabase, sql: string): number {
  const row = database.connection.prepare(sql).get();
  if (!isDynamicRecord(row) || typeof row.n !== "number") throw new Error(`Unexpected result from: ${sql}`);
  return row.n;
}

function databaseMib(database: OpenBotDatabase): number {
  return (
    (numberOf(database, "SELECT page_count AS n FROM pragma_page_count") *
      numberOf(database, "SELECT page_size AS n FROM pragma_page_size")) /
    MIB
  );
}

function historyOf(shape: CaseShape): ReadProviderHistory {
  const output = "x".repeat(ITEM_BYTES);
  return (_request, consume) =>
    Effect.gen(function* () {
      for (let turn = 0; turn < shape.turns; turn += 1) {
        const turnId = `turn-${turn}`;
        for (let offset = 0; offset < shape.itemsPerTurn; offset += FRAGMENT_ITEMS) {
          const size = Math.min(FRAGMENT_ITEMS, shape.itemsPerTurn - offset);
          const goesOn = yield* consume({
            turnId,
            status: "completed",
            startedAt: turn + 1,
            itemOffset: offset,
            complete: offset + size >= shape.itemsPerTurn,
            items: Array.from({ length: size }, (_, position) => {
              const index = offset + position;
              const id = `${turnId}-item-${index}`;
              return index === 0
                ? { type: "agentMessage", id, text: `Answer ${turn}`, status: "completed" }
                : {
                    type: "commandExecution",
                    id,
                    command: "cat big.log",
                    status: "completed",
                    aggregatedOutput: `${id} ${output}`,
                  };
            }),
          });
          if (!goesOn) return;
        }
      }
    });
}

async function runImportChild(shape: CaseShape, root: string, killAfterFirstStep: boolean): Promise<void> {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const database = new OpenBotDatabase(join(root, "data"));
  const agentStore = new AgentStore(join(root, "data"), home, database);
  await runCauseEffect(agentStore.initialize());
  const agent = await runCauseEffect(agentStore.getOrCreate(AGENT_ID, "Large turn", "Large turn"));
  const threadId = await runCauseEffect(agentStore.ensureThreadId(agent.id));
  if (killAfterFirstStep) {
    const compactStep = database.compactImportedProviderHistoryTurn.bind(database);
    database.compactImportedProviderHistoryTurn = (...step) => {
      compactStep(...step);
      process.kill(process.pid, "SIGKILL");
      return null;
    };
  }
  const state = () => ({
    turnsImported: numberOf(database, "SELECT COUNT(*) AS n FROM provider_history_turns WHERE imported = 1"),
    rows: numberOf(database, "SELECT COUNT(*) AS n FROM provider_history_staging"),
    compactedRows: numberOf(
      database,
      `SELECT COUNT(*) AS n FROM provider_history_staging WHERE substr(item_json, 1, 8) = '"sha256:'`,
    ),
  });
  const before = { ...state(), databaseMib: databaseMib(database) };
  const imported = await Effect.runPromise(
    importProviderHistory({
      database,
      readHistory: historyOf(shape),
      sessionId: SESSION_ID,
      provider: "codex",
      externalSessionId: `${SESSION_ID}-external`,
      agentId: AGENT_ID,
      publicThreadId: threadId,
      findDelivery: () => null,
      findMessageDelivery: () => null,
      redactModelText: (text) => text,
      quietRoutineDelivery: () => false,
    }),
  );
  const afterImport = { ...state(), databaseMib: databaseMib(database) };
  const swept = await Effect.runPromise(compactImportedProviderHistory(database, Duration.zero));
  const result = {
    before,
    imported: imported.turns,
    importState: database.providerHistoryImport(SESSION_ID)?.state ?? null,
    afterImport,
    growthMib: afterImport.databaseMib - before.databaseMib,
    sweptRows: swept.rows,
    afterSweep: state(),
    messages: database.readConversation(AGENT_ID, threadId).messages.length,
  };
  database.close();
  process.stdout.write(JSON.stringify(result));
}

interface ChildRun {
  status: number | null;
  signal: NodeJS.Signals | null;
  seconds: number;
  result: unknown;
  errorTail: string;
}

function runChild(bundle: string, name: CaseName, root: string, kill = false): Promise<ChildRun> {
  return new Promise((resolveRun, reject) => {
    const started = performance.now();
    const child = spawn(
      "node",
      [
        "--no-warnings",
        `--max-old-space-size=${CASES[name].heapMib}`,
        bundle,
        `--child=${name}`,
        `--root=${root}`,
        ...(kill ? ["--kill=yes"] : []),
      ],
      { stdio: ["ignore", "pipe", "pipe"], timeout: CHILD_TIMEOUT_MS },
    );
    let output = "";
    let errors = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      errors += chunk;
    });
    child.on("error", reject);
    child.on("close", (status, signal) =>
      resolveRun({
        status,
        signal,
        seconds: (performance.now() - started) / 1000,
        result: status === 0 ? JSON.parse(output) : null,
        errorTail: errors.slice(-3_000),
      }),
    );
  });
}

function holds(run: ChildRun, check: (result: DynamicRecord) => boolean): boolean {
  return isDynamicRecord(run.result) && check(run.result);
}

function sameState(value: unknown, turnsImported: number, rows: number, compactedRows: number): boolean {
  return (
    isDynamicRecord(value) &&
    value.turnsImported === turnsImported &&
    value.rows === rows &&
    value.compactedRows === compactedRows
  );
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "openbot-provider-history-large-turn-"));
  try {
    const build = await Bun.build({
      entrypoints: [import.meta.filename],
      target: "node",
      format: "esm",
      outdir: work,
      naming: "child.mjs",
    });
    if (!build.success) throw new Error(`The child did not build: ${build.logs.join("\n")}`);
    const bundle = join(work, "child.mjs");
    const [largeTurn, manyTurns, stopped] = await Promise.all([
      runChild(bundle, "largeTurn", join(work, "large")),
      runChild(bundle, "manyTurns", join(work, "many")),
      runChild(bundle, "stoppedCleanup", join(work, "stopped"), true).then(async (killed) => ({
        killed,
        next: await runChild(bundle, "stoppedCleanup", join(work, "stopped")),
      })),
    ]);
    const largeRows = CASES.largeTurn.itemsPerTurn;
    const manyRows = CASES.manyTurns.turns * CASES.manyTurns.itemsPerTurn;
    const stoppedRows = CASES.stoppedCleanup.itemsPerTurn;
    const acceptance = {
      largeTurnImportsInASmallHeap: holds(
        largeTurn,
        (result) => result.importState === "complete" && result.imported === 1 && result.messages === 1,
      ),
      largeTurnIsCompactedByTheImport: holds(
        largeTurn,
        (result) => sameState(result.afterImport, 1, largeRows, largeRows) && result.sweptRows === 0,
      ),
      manyTurnsAreCompactedByTheImport: holds(
        manyTurns,
        (result) =>
          sameState(result.afterImport, CASES.manyTurns.turns, manyRows, manyRows) &&
          result.messages === CASES.manyTurns.turns,
      ),
      manyTurnsReuseFreedPages: holds(
        manyTurns,
        (result) => typeof result.growthMib === "number" && result.growthMib < MAX_GROWTH_MIB,
      ),
      stopDuringCleanupKeepsTheTurnImported:
        stopped.killed.signal === "SIGKILL" &&
        holds(
          stopped.next,
          (result) =>
            isDynamicRecord(result.before) &&
            result.before.turnsImported === 1 &&
            typeof result.before.compactedRows === "number" &&
            result.before.compactedRows > 0 &&
            result.before.compactedRows < stoppedRows,
        ),
      nextStartImportsNothingAgainAndEndsTheCleanup: holds(
        stopped.next,
        (result) =>
          result.imported === 0 &&
          result.importState === "complete" &&
          result.messages === 1 &&
          sameState(result.afterSweep, 1, stoppedRows, stoppedRows),
      ),
    };
    const report = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      cases: CASES,
      itemBytes: ITEM_BYTES,
      runs: { largeTurn, manyTurns, stopped },
      acceptance,
    };
    writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
    const failed = Object.entries(acceptance).flatMap(([name, passed]) => (passed ? [] : [name]));
    if (failed.length > 0) throw new Error(`Provider history large turn check failed: ${failed.join(", ")}.`);
    process.stdout.write(`Provider history large turn check passed. Wrote ${join(OUT, "report.json")}.\n`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const childCase = flag("child");
const childRoot = flag("root");
if (isCaseName(childCase) && childRoot) await runImportChild(CASES[childCase], childRoot, flag("kill") === "yes");
else await main();
