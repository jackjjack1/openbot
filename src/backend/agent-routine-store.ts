import type {
  CreateRoutineInput,
  Routine,
  RoutineRun,
  RoutineRunStatus,
  UpdateRoutineInput,
} from "@openbot/contracts/ipc";
import { readCommandResults } from "./database/database-core";
import {
  databaseRow,
  databaseRows,
  optionalNumberColumn,
  requiredNumberColumn,
  requiredStringColumn,
} from "./database/database-rows";
import { cachedStatement } from "./database/statement-cache";
import type { OpenBotDatabase } from "./openbot-database";
import {
  type DueRoutine,
  type ImportedRoutineRun,
  type OwnedRoutine,
  type OwnedRoutineRun,
  type ReceivedWebhookEvent,
  type RoutineRunStart,
  RoutineStore,
  type SkippedRunRows,
  type WebhookReceiveResult,
} from "./routine-store";
import { ROUTINE_TABLES } from "./routine-tables";

function quietRunKey(runId: string): string {
  return `routine:quiet-run:${runId}`;
}

const HIDDEN_AGENT_ROUTINE_PAUSE_COMMAND_ID = "routine:hidden-agent-pause:v1";

export interface DueRoutineTrigger {
  routine: Routine;
  triggerId: string;
  nextRunAt: string;
  schedule: DueRoutine["schedule"];
}

export class AgentRoutineStore extends RoutineStore {
  readonly #legacyChat = new Map<string, { sequence: number; legacyChat: boolean }>();

  constructor(database: OpenBotDatabase) {
    super(database, ROUTINE_TABLES.agent);
  }

  list(agentId: string): Routine[] {
    return this.listRoutines(agentId).map(toRoutine);
  }

  mainChatRoutineIds(agentId: string, routineId?: string): ReadonlySet<string> {
    const rows = databaseRows(
      cachedStatement(
        this.database.connection,
        `SELECT routine_id, last_event_sequence FROM projection_agent_routines
         WHERE agent_id = ? AND run_in = 'chat' AND (? IS NULL OR routine_id = ?)`,
      ).all(agentId, routineId ?? null, routineId ?? null),
    );
    const ids = new Set<string>();
    for (const row of rows) {
      const id = requiredStringColumn(row, "routine_id");
      if (this.#isLegacyChat(id, requiredNumberColumn(row, "last_event_sequence"))) ids.add(id);
    }
    return ids;
  }

  #isLegacyChat(routineId: string, sequence: number): boolean {
    const known = this.#legacyChat.get(routineId);
    if (known?.sequence === sequence) return known.legacyChat;
    const readFrom = known && known.sequence < sequence ? known.sequence : -1;
    const row = databaseRow(
      cachedStatement(
        this.database.connection,
        `SELECT json_extract(payload_json, '$.legacyChat') AS legacy_chat FROM orchestration_events
         WHERE aggregate_type = 'agent-routine' AND aggregate_id = ? AND sequence > ?
           AND event_type IN ('routine.created', 'routine.updated')
           AND json_type(payload_json, '$.legacyChat') IS NOT NULL
         ORDER BY sequence DESC LIMIT 1`,
      ).get(routineId, readFrom),
    );
    const earlier = readFrom >= 0 && known?.legacyChat === true;
    const legacyChat = row ? optionalNumberColumn(row, "legacy_chat") === 1 : earlier;
    if (!this.database.connection.isTransaction) this.#legacyChat.set(routineId, { sequence, legacyChat });
    return legacyChat;
  }

  get(agentId: string, routineId: string): Routine | null {
    const routine = this.getRoutine(agentId, routineId);
    return routine ? toRoutine(routine) : null;
  }

  duplicate(sourceAgentId: string, targetAgentId: string, now = new Date()): Map<string, Routine> {
    const duplicated = new Map<string, Routine>();
    for (const routine of this.list(sourceAgentId)) {
      const endOpen = routine.endsAt !== undefined && !routine.ended && Date.parse(routine.endsAt) > now.getTime();
      duplicated.set(
        routine.id,
        this.create(
          {
            agentId: targetAgentId,
            name: routine.name,
            instruction: routine.instruction,
            active: routine.active && (routine.endsAt === undefined || endOpen),
            timezone: routine.timezone,
            schedule: routine.trigger.schedule,
            ...(routine.limitPolicy ? { limitPolicy: routine.limitPolicy } : {}),
            ...(routine.missedPolicy ? { missedPolicy: routine.missedPolicy } : {}),
            ...(routine.runIn ? { runIn: routine.runIn } : {}),
            ...(routine.checkScript ? { checkScript: routine.checkScript } : {}),
            ...(routine.endsAt && endOpen ? { endsAt: routine.endsAt } : {}),
          },
          now,
        ),
      );
    }
    return duplicated;
  }

  create(input: CreateRoutineInput & { legacyChat?: boolean }, now = new Date()): Routine {
    const { agentId, ...fields } = input;
    return toRoutine(this.createRoutine(agentId, fields, now));
  }

  update(input: UpdateRoutineInput & { legacyChat?: boolean }, now = new Date()): Routine {
    const { agentId, ...fields } = input;
    return toRoutine(this.updateRoutine(agentId, fields, now));
  }

  pauseForAgentsHiddenBeforeWork(agentIds: readonly string[], now = new Date()): string[] {
    if (this.database.commandResult(HIDDEN_AGENT_ROUTINE_PAUSE_COMMAND_ID) !== undefined) return [];
    const routineIds = agentIds.flatMap((agentId) =>
      this.listRecords(agentId).flatMap((routine) => (routine.active ? [routine.id] : [])),
    );
    this.database.dispatch(
      HIDDEN_AGENT_ROUTINE_PAUSE_COMMAND_ID,
      [
        {
          aggregateType: "agent-hidden-routine-pause",
          aggregateId: HIDDEN_AGENT_ROUTINE_PAUSE_COMMAND_ID,
          eventType: "routine.hidden-agents-paused",
          payload: { agentIds, routineIds },
        },
      ],
      (db, sequences) => {
        const pause = db.prepare(
          `UPDATE ${this.tables.routineTable} SET active = 0, updated_at = ?, last_event_sequence = ?
           WHERE routine_id = ? AND active = 1`,
        );
        for (const routineId of routineIds) pause.run(now.toISOString(), sequences[0] ?? 0, routineId);
        return null;
      },
    );
    return routineIds;
  }

  importRuns(agentId: string, routineId: string, runs: readonly ImportedRoutineRun[]): string[] {
    return this.importRunRows(routineId, agentId, runs);
  }

  listRuns(agentId: string, routineId: string, limit = 50, withSkipped = false): RoutineRun[] {
    const runs = this.listRunRows(agentId, routineId, limit, withSkipped).map(toRun);
    const quiet = readCommandResults(
      this.database.connection,
      runs.flatMap((run) => (run.status === "succeeded" ? [quietRunKey(run.id)] : [])),
    );
    return runs.map((run) => (quiet.get(quietRunKey(run.id)) === true ? { ...run, quiet: true } : run));
  }

  rememberQuietRun(run: RoutineRun): void {
    this.database.dispatch(
      quietRunKey(run.id),
      [
        {
          aggregateType: this.tables.runAggregate,
          aggregateId: run.routineId,
          eventType: "routine.quiet-run",
          payload: { runId: run.id },
        },
      ],
      () => true,
    );
  }

  pendingRuns(): RoutineRun[] {
    return this.pendingRunRows().map(toRun);
  }

  activeRuns(agentId: string, routineId: string): RoutineRun[] {
    return this.activeRunRows(agentId, routineId).map(toRun);
  }

  openRuns(agentId: string): RoutineRun[] {
    return this.openRunRows(agentId).map(toRun);
  }

  openRunDeliveryIds(agentId: string): ReadonlySet<string> {
    return new Set(this.openRunRows(agentId).flatMap((run) => (run.handleId ? [run.handleId] : [])));
  }

  due(now = new Date(), excludedAgentIds: ReadonlySet<string> = new Set()): DueRoutineTrigger[] {
    return this.dueRoutines(now, excludedAgentIds).map((entry) => ({
      routine: toRoutine(entry.routine),
      triggerId: entry.triggerId,
      nextRunAt: entry.nextRunAt,
      schedule: entry.schedule,
    }));
  }

  createRun(
    routine: Pick<Routine, "id" | "agentId" | "name" | "instruction">,
    triggerId: string | null,
    start: RoutineRunStart,
    scheduledFor: string,
  ): RoutineRun {
    return toRun(this.createRunRow(runSource(routine), triggerId, start, scheduledFor));
  }

  recordDue({ agentId, ...fields }: Routine, now: Date, skipReason: string | null): RoutineRun | null {
    const run = this.recordDueRun({ ...fields, ownerId: agentId }, now, skipReason);
    return run ? toRun(run) : null;
  }

  receiveWebhook(agentId: string, routineId: string, event: ReceivedWebhookEvent): WebhookReceiveResult<RoutineRun> {
    const result = this.receiveWebhookRow(agentId, routineId, event);
    return result.kind === "started" ? { kind: "started", run: toRun(result.run) } : result;
  }

  attachDelivery(runId: string, deliveryId: string): RoutineRun {
    return toRun(this.attachHandleRow(runId, deliveryId));
  }

  nextProviderFailureCount(run: RoutineRun): number {
    if (run.kind !== "scheduled" || run.source || run.missed) return 0;
    const routine = this.get(run.agentId, run.routineId);
    if (!routine?.active || routine.trigger.id !== run.triggerId || run.createdAt < routine.updatedAt) return 0;
    const previous = databaseRow(
      this.database.connection
        .prepare(
          `SELECT json_extract(event.payload_json, '$.providerFailures') AS failures
         FROM projection_routine_runs AS prior
         LEFT JOIN orchestration_events AS event ON event.sequence = prior.last_event_sequence
         WHERE prior.routine_id = ? AND prior.agent_id = ? AND prior.missed_count IS NULL
           AND prior.created_at >= ? AND (prior.created_at, prior.run_id) < (?, ?)
         ORDER BY prior.created_at DESC, prior.run_id DESC LIMIT 1`,
        )
        .get(run.routineId, run.agentId, routine.updatedAt, run.createdAt, run.id),
    );
    return typeof previous?.failures === "number" ? previous.failures + 1 : 1;
  }

  updateRunStatus(
    runId: string,
    status: RoutineRunStatus,
    error: string | null = null,
    providerFailures = 0,
  ): RoutineRun {
    return toRun(this.updateRunRow(runId, status, error, providerFailures));
  }

  skippedBefore(run: RoutineRun): SkippedRunRows {
    return this.skippedRowsBefore(run.agentId, run.routineId, run.id, run.createdAt);
  }

  runForDelivery(deliveryId: string): RoutineRun | null {
    const run = this.runForHandleRow(deliveryId);
    return run ? toRun(run) : null;
  }

  run(runId: string): RoutineRun | null {
    const run = this.runRow(runId);
    return run ? toRun(run) : null;
  }
}

function toRoutine({ ownerId, ...fields }: OwnedRoutine): Routine {
  return { ...fields, agentId: ownerId };
}

function runSource({ id, agentId, name, instruction }: Pick<Routine, "id" | "agentId" | "name" | "instruction">) {
  return { id, ownerId: agentId, name, instruction };
}

function toRun({ ownerId, handleId, ...fields }: OwnedRoutineRun): RoutineRun {
  return { ...fields, agentId: ownerId, deliveryId: handleId };
}
