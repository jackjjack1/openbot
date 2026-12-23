import type { DatabaseSync } from "node:sqlite";
import { Effect, Semaphore } from "effect";
import { isDamagedDatabaseCode } from "./database-check-worker";
import type { DatabaseCore } from "./database-core";
import { databaseRow, databaseRows, requiredStringColumn } from "./database-rows";
import { withTransaction } from "./sqlite-transaction";

export interface DamagedIndexes {
  names: readonly string[];
  estimatedMs: number;
  tooLarge: boolean;
}

export type FindDamagedIndexes = (databasePath: string) => Effect.Effect<DamagedIndexes | null>;

const SQLITE_CONSTRAINT = 19;

export interface IndexRepairResult {
  repaired: boolean;
  final: boolean;
  earlier: boolean;
  indexes: readonly string[];
  estimatedMs: number;
  durationMs: number;
  failure?: unknown;
}

export interface IndexRepairOptions {
  core: DatabaseCore;
  findDamagedIndexes?: FindDamagedIndexes | undefined;
}

export class IndexRepair {
  readonly #core: DatabaseCore;
  readonly #findDamagedIndexes: FindDamagedIndexes | null;
  readonly #turn = Semaphore.makeUnsafe(1);
  #result: IndexRepairResult | null = null;

  constructor(options: IndexRepairOptions) {
    this.#core = options.core;
    this.#findDamagedIndexes = options.findDamagedIndexes ?? null;
  }

  repairOnce(): Effect.Effect<IndexRepairResult> {
    return this.#turn.withPermit(
      Effect.suspend(() => (this.#result ? Effect.succeed(this.#result) : this.#findAndRebuild())),
    );
  }

  #findAndRebuild(): Effect.Effect<IndexRepairResult> {
    return (this.#findDamagedIndexes?.(this.#core.path) ?? Effect.succeed(null)).pipe(
      Effect.map((damage) => {
        const result: IndexRepairResult = damage
          ? this.#rebuild(damage)
          : { repaired: false, final: false, earlier: false, indexes: [], estimatedMs: 0, durationMs: 0 };
        if (result.final) this.#result = { ...result, earlier: true };
        return result;
      }),
    );
  }

  #rebuild({ names, estimatedMs, tooLarge }: DamagedIndexes): IndexRepairResult {
    const outcome = { earlier: false, indexes: names, estimatedMs };
    if (names.length === 0 || tooLarge) return { ...outcome, repaired: false, final: true, durationMs: 0 };
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    try {
      const db = this.#core.connection;
      withTransaction(db, () => rebuildIndexes(db, names));
      return { ...outcome, repaired: true, final: true, durationMs: elapsed() };
    } catch (failure) {
      return {
        ...outcome,
        repaired: false,
        final: !isTemporaryFailure(failure),
        durationMs: elapsed(),
        failure,
      };
    }
  }
}

function isTemporaryFailure(failure: unknown): boolean {
  if (!(failure instanceof Error) || !("errcode" in failure) || typeof failure.errcode !== "number") return false;
  return !isDamagedDatabaseCode(failure.errcode) && (failure.errcode & 0xff) !== SQLITE_CONSTRAINT;
}

function rebuildIndexes(db: DatabaseSync, indexes: readonly string[]): void {
  const tables = new Set<string>();
  for (const index of indexes) {
    tables.add(tableOfIndex(db, index));
    db.exec(`REINDEX main.${quoteName(index)}`);
  }
  for (const table of tables) {
    const problems = databaseRows(db.prepare(`PRAGMA main.integrity_check(${quoteName(table)})`).all());
    if (problems.length !== 1 || problems[0]?.integrity_check !== "ok")
      throw new Error("A database table is still damaged after its indexes were built again.");
  }
}

function tableOfIndex(db: DatabaseSync, index: string): string {
  const row = databaseRow(
    db.prepare("SELECT tbl_name FROM main.sqlite_schema WHERE type = 'index' AND name = ?").get(index),
  );
  if (!row) throw new Error("A damaged index is not in the database schema.");
  return requiredStringColumn(row, "tbl_name");
}

function quoteName(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
