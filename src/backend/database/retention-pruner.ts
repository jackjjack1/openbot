import type { DatabaseCore } from "./database-core";
import { databaseRow, databaseRows, requiredNumberColumn, requiredStringColumn } from "./database-rows";
import { withTransaction } from "./sqlite-transaction";

export interface RetentionPruneResult {
  threadActivitiesRemoved: number;
  syncTombstonesRemoved: number;
}

export interface RetentionPruneCursor {
  scope: "thread" | "channel";
  afterOwnerId: string | null;
  progress?: OwnerPruneProgress;
}

interface OwnerPruneProgress {
  ownerId: string;
  records: "activities" | "tombstones";
  cutoffSequence: number;
  afterSequence: number;
  afterRowId: number;
  scanned: number;
}

interface OwnerPruneStep {
  removed: number;
  next: OwnerPruneProgress | null;
}

export interface RetentionPruneBatch extends RetentionPruneResult {
  next: RetentionPruneCursor | null;
}

const RETENTION_MS = 30 * 24 * 60 * 60_000;
const MAX_ACTIVITIES_PER_THREAD = 500;
const ACTIVITY_SCAN_ROWS = 4_096;
const MAX_SYNC_TOMBSTONES_PER_OWNER = 1_001;
const OWNERS_PER_BATCH = 25;
const ROWS_PER_STEP = 256;
const BATCH_MILLISECONDS = 15;

export const FIRST_RETENTION_PRUNE_CURSOR: RetentionPruneCursor = { scope: "thread", afterOwnerId: null };

export function pruneDatabaseRetention(core: DatabaseCore): RetentionPruneResult {
  const result: RetentionPruneResult = { threadActivitiesRemoved: 0, syncTombstonesRemoved: 0 };
  let cursor: RetentionPruneCursor | null = FIRST_RETENTION_PRUNE_CURSOR;
  while (cursor) {
    const batch = pruneDatabaseRetentionBatch(core, cursor);
    result.threadActivitiesRemoved += batch.threadActivitiesRemoved;
    result.syncTombstonesRemoved += batch.syncTombstonesRemoved;
    cursor = batch.next;
  }
  return result;
}

export function pruneDatabaseRetentionBatch(core: DatabaseCore, cursor: RetentionPruneCursor): RetentionPruneBatch {
  const owners = ownersAfter(core, cursor);
  const batch: RetentionPruneBatch = { threadActivitiesRemoved: 0, syncTombstonesRemoved: 0, next: null };
  const cutoffIso = new Date(Date.now() - RETENTION_MS).toISOString();
  const deadline = performance.now() + BATCH_MILLISECONDS;
  let afterOwnerId = cursor.afterOwnerId;
  for (const ownerId of owners) {
    let progress = cursor.progress?.ownerId === ownerId ? cursor.progress : firstProgress(core, cursor.scope, ownerId);
    while (progress) {
      if (progress.records === "activities") {
        const step = pruneActivityStep(core, progress, cutoffIso, deadline);
        batch.threadActivitiesRemoved += step.removed;
        progress = step.next ?? tombstoneProgress(core, cursor.scope, ownerId);
      } else {
        const step = pruneTombstoneStep(core, cursor.scope, progress, deadline);
        batch.syncTombstonesRemoved += step.removed;
        progress = step.next;
      }
      if (progress && performance.now() >= deadline) {
        batch.next = { scope: cursor.scope, afterOwnerId, progress };
        return batch;
      }
    }
    afterOwnerId = ownerId;
    if (performance.now() >= deadline) {
      batch.next = { scope: cursor.scope, afterOwnerId };
      return batch;
    }
  }
  if (owners.length === OWNERS_PER_BATCH) batch.next = { scope: cursor.scope, afterOwnerId };
  else if (cursor.scope === "thread") batch.next = { scope: "channel", afterOwnerId: null };
  return batch;
}

function ownersAfter(core: DatabaseCore, cursor: RetentionPruneCursor): string[] {
  const table = cursor.scope === "thread" ? "projection_threads" : "projection_channels";
  const column = cursor.scope === "thread" ? "thread_id" : "channel_id";
  const rows =
    cursor.afterOwnerId === null
      ? core.statement(`SELECT ${column} FROM ${table} ORDER BY ${column} LIMIT ?`).all(OWNERS_PER_BATCH)
      : core
          .statement(`SELECT ${column} FROM ${table} WHERE ${column} > ? ORDER BY ${column} LIMIT ?`)
          .all(cursor.afterOwnerId, OWNERS_PER_BATCH);
  return databaseRows(rows).map((row) => requiredStringColumn(row, column));
}

function firstProgress(
  core: DatabaseCore,
  scope: RetentionPruneCursor["scope"],
  ownerId: string,
): OwnerPruneProgress | null {
  return (scope === "thread" ? activityProgress(core, ownerId) : null) ?? tombstoneProgress(core, scope, ownerId);
}

function activityProgress(core: DatabaseCore, threadId: string): OwnerPruneProgress | null {
  const boundary = databaseRow(
    core
      .statement(
        `SELECT last_event_sequence FROM projection_thread_activities
         WHERE thread_id = ?
         ORDER BY last_event_sequence DESC
         LIMIT 1 OFFSET ?`,
      )
      .get(threadId, MAX_ACTIVITIES_PER_THREAD - 1),
  );
  return boundary ? startAt(threadId, "activities", requiredNumberColumn(boundary, "last_event_sequence")) : null;
}

function tombstoneProgress(
  core: DatabaseCore,
  scope: RetentionPruneCursor["scope"],
  ownerId: string,
): OwnerPruneProgress | null {
  const boundary = databaseRow(
    core
      .statement(
        `SELECT sequence FROM sync_message_changes
         WHERE scope = ? AND owner_id = ?
         ORDER BY sequence DESC
         LIMIT 1 OFFSET ?`,
      )
      .get(scope, ownerId, MAX_SYNC_TOMBSTONES_PER_OWNER),
  );
  return boundary ? startAt(ownerId, "tombstones", requiredNumberColumn(boundary, "sequence")) : null;
}

function startAt(ownerId: string, records: OwnerPruneProgress["records"], cutoffSequence: number): OwnerPruneProgress {
  return { ownerId, records, cutoffSequence, afterSequence: -1, afterRowId: -1, scanned: 0 };
}

function pruneActivityStep(
  core: DatabaseCore,
  progress: OwnerPruneProgress,
  cutoffIso: string,
  deadline: number,
): OwnerPruneStep {
  const rows = readUntil(
    core
      .statement(
        `SELECT rowid AS row_id, last_event_sequence AS sequence, created_at < ? AS expired
         FROM projection_thread_activities
         WHERE thread_id = ? AND last_event_sequence < ? AND (last_event_sequence, rowid) > (?, ?)
         ORDER BY last_event_sequence, rowid
         LIMIT ?`,
      )
      .iterate(
        cutoffIso,
        progress.ownerId,
        progress.cutoffSequence,
        progress.afterSequence,
        progress.afterRowId,
        ROWS_PER_STEP,
      ),
    deadline,
  );
  const step = removeExpired(
    core,
    "DELETE FROM projection_thread_activities WHERE rowid = ?",
    progress,
    rows,
    deadline,
  );
  return step.next && step.next.scanned >= ACTIVITY_SCAN_ROWS ? { removed: step.removed, next: null } : step;
}

function pruneTombstoneStep(
  core: DatabaseCore,
  scope: RetentionPruneCursor["scope"],
  progress: OwnerPruneProgress,
  deadline: number,
): OwnerPruneStep {
  const rows = readUntil(
    core
      .statement(
        `SELECT sequence AS row_id, sequence, deleted = 1 AS expired
         FROM sync_message_changes
         WHERE scope = ? AND owner_id = ? AND sequence < ? AND sequence > ?
         ORDER BY sequence
         LIMIT ?`,
      )
      .iterate(scope, progress.ownerId, progress.cutoffSequence, progress.afterSequence, ROWS_PER_STEP),
    deadline,
  );
  return removeExpired(core, "DELETE FROM sync_message_changes WHERE sequence = ?", progress, rows, deadline);
}

interface PrunableRow {
  rowId: number;
  sequence: number;
  expired: boolean;
}

function readUntil(source: Iterable<unknown>, deadline: number): { rows: PrunableRow[]; ended: boolean } {
  const rows: PrunableRow[] = [];
  for (const value of source) {
    const row = databaseRow(value);
    if (!row) continue;
    rows.push({
      rowId: requiredNumberColumn(row, "row_id"),
      sequence: requiredNumberColumn(row, "sequence"),
      expired: requiredNumberColumn(row, "expired") === 1,
    });
    if (rows.length < ROWS_PER_STEP && performance.now() >= deadline) return { rows, ended: false };
  }
  return { rows, ended: rows.length < ROWS_PER_STEP };
}

function removeExpired(
  core: DatabaseCore,
  deleteSql: string,
  progress: OwnerPruneProgress,
  read: { rows: readonly PrunableRow[]; ended: boolean },
  deadline: number,
): OwnerPruneStep {
  let handled = read.rows.length;
  let removed = 0;
  if (read.rows.some((row) => row.expired)) {
    withTransaction(core.connection, () => {
      const remove = core.statement(deleteSql);
      for (const [index, row] of read.rows.entries()) {
        if (!row.expired) continue;
        removed += Number(remove.run(row.rowId).changes);
        if (performance.now() >= deadline) {
          handled = index + 1;
          return;
        }
      }
    });
  }
  const last = read.rows[handled - 1];
  if (!last || (read.ended && handled === read.rows.length)) return { removed, next: null };
  return {
    removed,
    next: {
      ...progress,
      afterSequence: last.sequence,
      afterRowId: last.rowId,
      scanned: progress.scanned + handled - removed,
    },
  };
}
