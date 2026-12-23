import type { RetentionPolicy } from "@openbot/contracts/ipc";
import { deleteReceiptsOf } from "../database/database-core";
import {
  databaseRow,
  databaseRows,
  optionalStringColumn,
  requiredNumberColumn,
  requiredStringColumn,
} from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import type { OpenBotDatabase } from "../openbot-database";
import { ROUTINE_TABLES } from "../routine-tables";

const DAY = 24 * 60 * 60_000;
const ENDED_ROUTINE_RUNS = "'succeeded', 'failed', 'interrupted', 'cancelled'";
const SETTLED_STEPS = "'done', 'failed', 'stopped', 'skipped'";
const LAST_USED = "max(m.updated_at, COALESCE(m.last_used_at, m.updated_at))";
const EXPIRED_MESSAGE = `m.thread_id = ? AND m.created_at < ? AND m.status <> 'streaming'
  AND NOT EXISTS (
    SELECT 1 FROM projection_pinned_thread_messages p WHERE p.thread_id = m.thread_id AND p.message_id = m.message_id
  )
  AND m.message_id NOT IN (SELECT request_delivery_id FROM agent_waits)`;

export interface RetentionCutoffs {
  archive: string;
  delete: string;
  restore: string;
}

export interface RetentionThread {
  agentId: string;
  threadId: string;
}

export interface AgedThread extends RetentionThread {
  before: string;
}

export interface ExpiredThread extends RetentionThread {
  taskId: string;
}

export interface MemoryKey {
  agentId: string;
  memoryId: string;
}

export interface RoutineRunEvent {
  sequence: number;
  commandId: string;
}

export interface MessageCursor {
  createdAt: string;
  id: string;
}

export interface ExpiredWorkflowHistory {
  runIds: ReadonlySet<string>;
  stepIds: ReadonlySet<string>;
}

export function isExpired(
  expired: ExpiredWorkflowHistory,
  { runId, stepId }: { runId: string | null; stepId: string | null },
): boolean {
  return (runId !== null && expired.runIds.has(runId)) || (stepId !== null && expired.stepIds.has(stepId));
}

export function retentionCutoffs(policy: RetentionPolicy, now: number): RetentionCutoffs {
  const before = (days: number) => new Date(now - days * DAY).toISOString();
  return {
    archive: before(policy.archiveDays),
    delete: before(policy.deleteDays),
    restore: before(Math.max(0, policy.deleteDays - policy.archiveDays)),
  };
}

export class RetentionQueries {
  readonly #database: OpenBotDatabase;

  constructor(database: OpenBotDatabase) {
    this.#database = database;
  }

  #rows(sql: string, ...parameters: Array<string | number | null>) {
    return databaseRows(this.#database.connection.prepare(sql).all(...parameters));
  }

  #count(sql: string, ...parameters: Array<string | number | null>): number {
    const row = databaseRow(this.#database.connection.prepare(sql).get(...parameters));
    return row ? requiredNumberColumn(row, "count") : 0;
  }

  expiredThreads(cutoffs: RetentionCutoffs, threadId: string | null = null): ExpiredThread[] {
    return this.#rows(
      `SELECT t.agent_id, t.thread_id, COALESCE(t.legacy_task_id, t.thread_id) AS task_id
       FROM projection_agent_threads t
       WHERE t.routine_id IS NULL AND t.workflow_id IS NULL AND t.archived_at <= ? AND t.created_at <= ?
         AND (? IS NULL OR t.thread_id = ?)
         AND t.thread_id NOT IN (SELECT thread_id FROM projection_messaging_threads)
         AND NOT EXISTS (SELECT 1 FROM projection_pinned_thread_messages p WHERE p.thread_id = t.thread_id)
         AND NOT EXISTS (
           SELECT 1 FROM agent_waits w JOIN projection_thread_messages m
             ON m.thread_id = t.thread_id AND m.message_id = w.request_delivery_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM projection_thread_messages m WHERE m.thread_id = t.thread_id AND m.created_at > ?
         )
       ORDER BY t.archived_at, t.thread_id`,
      cutoffs.restore,
      cutoffs.delete,
      threadId,
      threadId,
      cutoffs.delete,
    ).map((row) => ({
      agentId: requiredStringColumn(row, "agent_id"),
      threadId: requiredStringColumn(row, "thread_id"),
      taskId: requiredStringColumn(row, "task_id"),
    }));
  }

  unusedMemories(cutoffs: RetentionCutoffs, memoryId: string | null = null): MemoryKey[] {
    return this.#memories(
      `m.archived_at IS NULL AND s.inclusion = 'searchable' AND ${LAST_USED} <= ?`,
      memoryId,
      cutoffs.archive,
    );
  }

  expiredMemories(cutoffs: RetentionCutoffs, memoryId: string | null = null): MemoryKey[] {
    return this.#memories(`m.archived_at <= ? AND ${LAST_USED} <= ?`, memoryId, cutoffs.restore, cutoffs.delete);
  }

  #memories(condition: string, memoryId: string | null, ...parameters: string[]): MemoryKey[] {
    return this.#rows(
      `SELECT m.agent_id, m.memory_id FROM projection_agent_memories m
       JOIN agent_memory_selections s USING(memory_id)
       WHERE m.origin = 'automatic' AND s.user_controlled = 0 AND (? IS NULL OR m.memory_id = ?) AND ${condition}
       ORDER BY m.agent_id, m.memory_id`,
      memoryId,
      memoryId,
      ...parameters,
    ).map((row) => ({
      agentId: requiredStringColumn(row, "agent_id"),
      memoryId: requiredStringColumn(row, "memory_id"),
    }));
  }

  channelThreads(): RetentionThread[] {
    return this.#threads("SELECT agent_id, thread_id FROM projection_channel_contexts ORDER BY thread_id");
  }

  runThreads(before: string): AgedThread[] {
    return this.#rows(
      `SELECT t.agent_id, t.thread_id, min(
         ?,
         COALESCE((SELECT min(r.created_at) FROM projection_routine_runs r
           WHERE r.routine_id = t.routine_id AND r.status NOT IN (${ENDED_ROUTINE_RUNS})), ?),
         COALESCE((SELECT min(r.started_at) FROM workflow_runs r
           WHERE r.workflow_id = t.workflow_id AND r.status IN ('running', 'approval', 'stopping')), ?),
         COALESCE((SELECT min(s.created_at) FROM workflow_steps s
           WHERE s.workflow_id = t.workflow_id AND s.status IN ('running', 'approval')), ?)
       ) AS before
       FROM projection_agent_threads t
       WHERE t.routine_id IS NOT NULL OR t.workflow_id IS NOT NULL ORDER BY t.thread_id`,
      before,
      before,
      before,
      before,
    ).map((row) => ({
      agentId: requiredStringColumn(row, "agent_id"),
      threadId: requiredStringColumn(row, "thread_id"),
      before: requiredStringColumn(row, "before"),
    }));
  }

  #threads(sql: string): RetentionThread[] {
    return this.#rows(sql).map((row) => ({
      agentId: requiredStringColumn(row, "agent_id"),
      threadId: requiredStringColumn(row, "thread_id"),
    }));
  }

  expiredMessages({ threadId, before }: AgedThread, after: MessageCursor | null, limit: number): MessageCursor[] {
    return this.#rows(
      `SELECT m.message_id, m.created_at FROM projection_thread_messages m
       WHERE ${EXPIRED_MESSAGE} AND (? IS NULL OR (m.created_at, m.message_id) > (?, ?))
       ORDER BY m.created_at, m.message_id LIMIT ?`,
      threadId,
      before,
      after?.id ?? null,
      after?.createdAt ?? null,
      after?.id ?? null,
      limit,
    ).map((row) => ({
      id: requiredStringColumn(row, "message_id"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  allExpired({ threadId, before }: AgedThread, messageIds: readonly string[]): boolean {
    return (
      this.#count(
        `SELECT count(*) AS count FROM projection_thread_messages m
         WHERE ${EXPIRED_MESSAGE} AND m.message_id IN (SELECT value FROM json_each(?))`,
        threadId,
        before,
        JSON.stringify(messageIds),
      ) === messageIds.length
    );
  }

  countExpiredMessages({ threadId, before }: AgedThread): number {
    return this.#count(
      `SELECT count(*) AS count FROM projection_thread_messages m WHERE ${EXPIRED_MESSAGE}`,
      threadId,
      before,
    );
  }

  expiredRoutineRuns(
    owner: keyof typeof ROUTINE_TABLES,
    before: string,
    runIds: readonly string[] | null = null,
  ): Array<{ runId: string; routineId: string }> {
    const { runTable } = ROUTINE_TABLES[owner];
    const sending =
      owner === "agent"
        ? `AND NOT EXISTS (
             SELECT 1 FROM routine_result_deliveries d WHERE d.run_id = run.run_id AND d.status IN ('pending', 'sending')
           )
           AND NOT EXISTS (SELECT 1 FROM routine_flow_steps s WHERE s.run_id = run.run_id AND s.status = 'running')`
        : "";
    return this.#rows(
      `SELECT run.run_id, run.routine_id FROM ${runTable} run
       WHERE run.status IN (${ENDED_ROUTINE_RUNS}) AND run.updated_at < ? ${sending} ${onlyIds("run.run_id", runIds)}
         AND EXISTS (
           SELECT 1 FROM ${runTable} newer
           WHERE newer.routine_id = run.routine_id AND newer.missed_count IS NULL
             AND (newer.created_at, newer.run_id) > (run.created_at, run.run_id)
         )
       ORDER BY run.routine_id, run.run_id`,
      before,
      ...idParameter(runIds),
    ).map((row) => ({
      runId: requiredStringColumn(row, "run_id"),
      routineId: requiredStringColumn(row, "routine_id"),
    }));
  }

  routineRunEvents(
    owner: keyof typeof ROUTINE_TABLES,
    routineId: string,
    runIds: readonly string[],
  ): Map<string, RoutineRunEvent[]> {
    const events = new Map<string, RoutineRunEvent[]>(runIds.map((id) => [id, []]));
    for (const row of this.#rows(
      `SELECT sequence, command_id, json_extract(payload_json, '$.runId') AS run_id FROM orchestration_events
       WHERE aggregate_type = ? AND aggregate_id = ?`,
      ROUTINE_TABLES[owner].runAggregate,
      routineId,
    ))
      events.get(optionalStringColumn(row, "run_id") ?? "")?.push({
        sequence: requiredNumberColumn(row, "sequence"),
        commandId: requiredStringColumn(row, "command_id"),
      });
    return events;
  }

  deleteRoutineRuns(
    owner: keyof typeof ROUTINE_TABLES,
    before: string,
    runIds: readonly string[],
    events: ReadonlyMap<string, readonly RoutineRunEvent[]>,
  ): number {
    const db = this.#database.connection;
    return withTransaction(db, () => {
      const expired = this.expiredRoutineRuns(owner, before, runIds).map(({ runId }) => runId);
      const removed = expired.flatMap((runId) => events.get(runId) ?? []);
      const removeEvent = db.prepare("DELETE FROM orchestration_events WHERE sequence = ?");
      for (const { sequence } of removed) removeEvent.run(sequence);
      deleteReceiptsOf(
        db,
        removed.map(({ commandId }) => commandId),
      );
      db.prepare(`DELETE FROM ${ROUTINE_TABLES[owner].runTable} WHERE run_id IN (SELECT value FROM json_each(?))`).run(
        JSON.stringify(expired),
      );
      return expired.length;
    });
  }

  expiredWorkflowRuns(before: string, runIds: readonly string[] | null = null): string[] {
    return this.#rows(
      `WITH ${LATEST_STEPS}
       SELECT run.run_id FROM workflow_runs run
       WHERE run.status IN ('done', 'failed', 'stopped') AND run.ended_at < ?
         AND NOT EXISTS (
           SELECT 1 FROM workflow_steps step LEFT JOIN workflow_output_deliveries d ON d.step_id = step.step_id
           WHERE step.run_id = run.run_id
             AND (step.step_id IN (SELECT step_id FROM latest WHERE step_id IS NOT NULL) OR step.status IN ('running', 'approval')
               OR d.status IN ('pending', 'sending'))
         ) ${onlyIds("run.run_id", runIds)}
       ORDER BY run.ended_at, run.run_id`,
      before,
      ...idParameter(runIds),
    ).map((row) => requiredStringColumn(row, "run_id"));
  }

  expiredStepTests(before: string, stepIds: readonly string[] | null = null): string[] {
    return this.#rows(
      `WITH ${LATEST_STEPS}
       SELECT step.step_id FROM workflow_steps step
       LEFT JOIN workflow_output_deliveries d ON d.step_id = step.step_id
       WHERE step.run_id IS NULL AND step.status IN (${SETTLED_STEPS}) AND step.ended_at < ?
         AND step.step_id NOT IN (SELECT step_id FROM latest WHERE step_id IS NOT NULL)
         AND (d.status IS NULL OR d.status NOT IN ('pending', 'sending')) ${onlyIds("step.step_id", stepIds)}
       ORDER BY step.ended_at, step.step_id`,
      before,
      ...idParameter(stepIds),
    ).map((row) => requiredStringColumn(row, "step_id"));
  }

  deleteWorkflowRuns(before: string, runIds: readonly string[]): number {
    return this.#deleteWorkflowRows("workflow_runs", "run_id", () => this.expiredWorkflowRuns(before, runIds));
  }

  deleteStepTests(before: string, stepIds: readonly string[]): number {
    return this.#deleteWorkflowRows("workflow_steps", "step_id", () => this.expiredStepTests(before, stepIds));
  }

  #deleteWorkflowRows(table: string, key: string, expired: () => string[]): number {
    const db = this.#database.connection;
    return withTransaction(db, () => {
      const ids = expired();
      db.prepare(`DELETE FROM ${table} WHERE ${key} IN (SELECT value FROM json_each(?))`).run(JSON.stringify(ids));
      return ids.length;
    });
  }

  keptMessages(): (threadId: string, messageId: string) => boolean {
    const pinned = new Set(
      this.#rows("SELECT thread_id, message_id FROM projection_pinned_thread_messages").map(
        (row) => `${requiredStringColumn(row, "thread_id")}:${requiredStringColumn(row, "message_id")}`,
      ),
    );
    const waiting = new Set(
      this.#rows("SELECT request_delivery_id FROM agent_waits").map((row) =>
        requiredStringColumn(row, "request_delivery_id"),
      ),
    );
    return (threadId, messageId) => waiting.has(messageId) || pinned.has(`${threadId}:${messageId}`);
  }
}

function onlyIds(column: string, ids: readonly string[] | null): string {
  return ids === null ? "" : `AND ${column} IN (SELECT value FROM json_each(?))`;
}

function idParameter(ids: readonly string[] | null): string[] {
  return ids === null ? [] : [JSON.stringify(ids)];
}

const LATEST_STEPS = `latest AS (
  SELECT (
    SELECT step.step_id FROM workflow_steps AS step
    WHERE step.workflow_id = node.workflow_id AND step.node_id = node.node_id
      AND step.status IN ('done', 'failed', 'stopped')
      AND (step.run_id IS NULL OR step.request_id <> step.run_id || ':' || step.node_id || ':reused')
    ORDER BY step.created_at DESC, step.attempt DESC, step.step_id DESC LIMIT 1
  ) AS step_id
  FROM (SELECT DISTINCT workflow_id, node_id FROM workflow_steps) AS node
  UNION
  SELECT (
    SELECT step.step_id FROM workflow_steps AS step
    WHERE step.workflow_id = node.workflow_id AND step.node_id = node.node_id AND step.status = 'done'
      AND (step.run_id IS NULL OR step.request_id <> step.run_id || ':' || step.node_id || ':reused')
    ORDER BY step.created_at DESC, step.attempt DESC, step.step_id DESC LIMIT 1
  )
  FROM (SELECT DISTINCT workflow_id, node_id FROM workflow_steps) AS node
)`;
