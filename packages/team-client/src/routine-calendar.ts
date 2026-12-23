import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  ROUTINE_MINIMUM_INTERVAL_MINUTES,
  type RoutineCalendar,
  type RoutineCalendarInput,
  type RoutineCalendarOwner,
  type RoutineCalendarRoutine,
  type RoutineCalendarRun,
  type RoutineCalendarWorkflow,
  type RoutineFields,
  type RoutineRunFields,
  type RoutineSchedule,
} from "@openbot/contracts/ipc";
import type { RoutineCalendarPage } from "@openbot/contracts/team-protocol/routine-calendar-pages-v1";
import type { CompactRoutineCalendar } from "@openbot/contracts/team-protocol/routine-calendar-v1";
import { errorReference } from "@openbot/user-errors/reference";
import { Effect } from "effect";
import { type CalendarDay, calendarDayOf } from "./routine-calendar-dates";
import { intervalMilliseconds, nextValidRoutineOccurrence, validateStoredRoutineSchedule } from "./routine-schedule";

const PARALLEL_REQUESTS = 8;
const HOST_CALENDAR_SPLITS = 3;
const DAY_BUCKET_MS = 15 * 60_000;

export interface CalendarRow {
  routine: RoutineCalendarRoutine;
  history: Pick<RoutineRunFields, "id" | "scheduledFor" | "status">[];
}

export interface CalendarRange {
  from: Date;
  to: Date;
}

export interface RoutineCalendarSource<E> {
  batch?(owners: RoutineCalendarOwner[], historyRange: CalendarRange | null): CalendarRow[];
  owners(): Effect.Effect<RoutineCalendarOwner[], E>;
  routines(owner: RoutineCalendarOwner): Effect.Effect<RoutineFields[], E>;
  runs(owner: RoutineCalendarOwner, routineId: string, limit: number): Effect.Effect<RoutineRunFields[], E>;
}

export const visitRoutineCalendar = Effect.fn("RoutineCalendar.visit")(function* <E>(
  range: CalendarRange,
  now: Date,
  source: RoutineCalendarSource<E>,
  visit: (row: CalendarRow) => boolean,
  concurrency = PARALLEL_REQUESTS,
): Effect.fn.Return<void, E> {
  const owners = yield* source.owners();
  const historyRange = range.from < now ? range : null;
  let lastYield = Date.now();
  for (let offset = 0; offset < owners.length; offset += concurrency) {
    const group = owners.slice(offset, offset + concurrency);
    if (source.batch) {
      for (const row of source.batch(group, historyRange)) {
        if (!visit(row)) return;
        if (Date.now() - lastYield >= 8) {
          yield* Effect.yieldNow;
          lastYield = Date.now();
        }
      }
      continue;
    }
    const lists = yield* Effect.forEach(
      group,
      (owner) => source.routines(owner).pipe(Effect.map((list) => list.map((routine) => ({ owner, routine })))),
      { concurrency },
    );
    const rows = lists.flat();
    for (let i = 0; i < rows.length; i += concurrency) {
      const loaded = yield* Effect.forEach(
        rows.slice(i, i + concurrency),
        ({ owner, routine }) =>
          Effect.gen(function* () {
            const history = historyRange
              ? yield* source
                  .runs(owner, routine.id, INPUT_LIMITS.routineRunsPage)
                  .pipe(Effect.catchIf(isReplyTooLarge, () => Effect.succeed([])))
              : [];
            return {
              routine: {
                id: routine.id,
                name: routine.name,
                owner,
                active: routine.active,
                timezone: routine.timezone,
                schedule: routine.trigger.schedule,
              },
              history,
            };
          }),
        { concurrency },
      );
      for (const row of loaded) if (!visit(row)) return;
      if (Date.now() - lastYield >= 8) {
        yield* Effect.yieldNow;
        lastYield = Date.now();
      }
    }
  }
});

export const buildRoutineCalendar = Effect.fn("RoutineCalendar.build")(function* <E>(
  range: CalendarRange,
  now: Date,
  source: RoutineCalendarSource<E>,
  upcomingRunLimit?: number,
  concurrency = PARALLEL_REQUESTS,
  pausedDayTimeZone?: string,
): Effect.fn.Return<RoutineCalendar, E> {
  const calendar: RoutineCalendar = { routines: [], runs: [] };
  const expand = calendarExpansion(range, now, upcomingRunLimit, pausedDayTimeZone);
  yield* visitRoutineCalendar(
    range,
    now,
    source,
    (row) => {
      calendar.routines.push(row.routine);
      for (const run of expand(row)) calendar.runs.push(run);
      return true;
    },
    concurrency,
  );
  return calendar;
});

export function dayFinder(timeZone: string): (at: number) => CalendarDay {
  const days = new Map<number, CalendarDay>();
  return (at) => {
    const bucket = Math.floor(at / DAY_BUCKET_MS);
    const known = days.get(bucket);
    if (known) return known;
    const day = calendarDayOf(new Date(bucket * DAY_BUCKET_MS), timeZone);
    days.set(bucket, day);
    return day;
  };
}

function isReplyTooLarge(error: unknown): boolean {
  return errorReference(error)?.endsWith("/413/response_too_large") ?? false;
}

export interface Occurrences {
  count: number;
  at(index: number): number;
  lowerBound(at: number): number;
}

function sequence(count: number, at: (index: number) => number): Occurrences {
  return {
    count,
    at,
    lowerBound: (target) => {
      let low = 0;
      let high = count;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (at(middle) < target) low = middle + 1;
        else high = middle;
      }
      return low;
    },
  };
}

export function calendarOccurrences(range: CalendarRange, now: Date) {
  const start = Math.max(range.from.getTime() - 1, now.getTime());
  const end = range.to.getTime();
  const empty = sequence(0, () => Number.NaN);
  const known = new Map<string, Occurrences>();
  let retained = 0;
  return (routine: RoutineCalendarRoutine, limit?: number): Occurrences => {
    if (start >= end - 1) return empty;
    const { schedule, timezone } = routine;
    const key = JSON.stringify([timezone, schedule, limit]);
    const cached = known.get(key);
    if (cached) return cached;
    let result = empty;
    if (schedule.kind === "interval") {
      try {
        validateStoredRoutineSchedule(schedule, timezone);
        const first = nextValidRoutineOccurrence(schedule, timezone, new Date(start)).getTime();
        const step = intervalMilliseconds(schedule.amount, schedule.unit);
        if (first < end)
          result = sequence(Math.min(limit ?? Infinity, Math.ceil((end - first) / step)), (i) => first + i * step);
      } catch {
        return empty;
      }
    } else {
      const times = upcomingOccurrences(schedule, timezone, start, range, limit)?.map((date) => date.getTime()) ?? [];
      result = sequence(times.length, (i) => times[i] ?? Number.NaN);
      retained += times.length;
    }
    if (known.size >= 1024 || retained > 50000) {
      known.clear();
      retained = 0;
    }
    known.set(key, result);
    return result;
  };
}

export function calendarHistory({ routine, history }: CalendarRow, range: CalendarRange): RoutineCalendarRun[] {
  const runs: RoutineCalendarRun[] = [];
  for (const run of history) {
    const at = Date.parse(run.scheduledFor);
    if (at >= range.from.getTime() && at < range.to.getTime())
      runs.push({ id: run.id, routineId: routine.id, at: new Date(at).toISOString(), status: run.status });
  }
  return runs;
}

export function calendarExpansion(range: CalendarRange, now: Date, limit?: number, pausedDayTimeZone?: string) {
  const occurrences = calendarOccurrences(range, now);
  const dayOf = pausedDayTimeZone ? dayFinder(pausedDayTimeZone) : null;
  return (row: CalendarRow): RoutineCalendarRun[] => {
    const { routine } = row;
    const runs = calendarHistory(row, range);
    const made = runs.length ? new Set(runs.map((run) => Date.parse(run.at))) : null;
    const times = occurrences(routine, limit);
    for (let i = 0; i < times.count; i++) {
      const at = times.at(i);
      if (made?.has(at)) continue;
      const iso = new Date(at).toISOString();
      runs.push({ id: `${routine.id}@${iso}`, routineId: routine.id, at: iso, status: "scheduled" });
      if (!routine.active && dayOf) {
        const day = dayOf(at);
        let high = times.count;
        let low = i + 1;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          if (dayOf(times.at(mid)) === day) low = mid + 1;
          else high = mid;
        }
        i = low - 1;
      }
    }
    return runs;
  };
}

export interface WorkflowCalendarTrigger {
  workflowId: string;
  nodeId: string;
  title: string;
  schedule: RoutineSchedule;
  timezone: string;
  nextDueAt: string;
}

export function buildWorkflowCalendar(
  triggers: readonly WorkflowCalendarTrigger[],
  range: { from: Date; to: Date },
  now: Date,
  upcomingRunLimit?: number,
): RoutineCalendarWorkflow[] {
  return triggers.flatMap((trigger) => {
    const runs = upcomingOccurrences(
      trigger.schedule,
      trigger.timezone,
      Math.max(range.from.getTime() - 1, now.getTime(), Date.parse(trigger.nextDueAt) - 1),
      range,
      upcomingRunLimit,
    );
    if (!runs) return [];
    return [
      {
        workflowId: trigger.workflowId,
        nodeId: trigger.nodeId,
        name: trigger.title,
        timezone: trigger.timezone,
        schedule: trigger.schedule,
        runs: runs.map((at) => at.toISOString()),
      },
    ];
  });
}

function upcomingOccurrences(
  schedule: RoutineSchedule,
  timezone: string,
  start: number,
  range: { from: Date; to: Date },
  upcomingRunLimit: number | undefined,
): Date[] | null {
  try {
    validateStoredRoutineSchedule(schedule, timezone);
  } catch {
    return null;
  }
  const rangeRuns =
    Math.ceil((range.to.getTime() - range.from.getTime()) / (ROUTINE_MINIMUM_INTERVAL_MINUTES * 60_000)) + 1;
  const maxRuns = upcomingRunLimit === undefined ? rangeRuns : Math.min(upcomingRunLimit, rangeRuns);
  const times: Date[] = [];
  let cursor = new Date(start);
  while (times.length < maxRuns) {
    let next: Date;
    try {
      next = nextValidRoutineOccurrence(schedule, timezone, cursor);
    } catch {
      break;
    }
    if (next.getTime() >= range.to.getTime()) break;
    times.push(next);
    cursor = next;
  }
  return times;
}

export const readCalendarRecords = Effect.fn("RoutineCalendar.records")(function* <E>(
  input: RoutineCalendarInput,
  load: (cursor?: string) => Effect.Effect<RoutineCalendarPage, E>,
): Effect.fn.Return<RoutineCalendar, E> {
  const range = { from: new Date(input.from), to: new Date(input.to) };
  const calendar: RoutineCalendar = { routines: [], runs: [] };
  const seen = new Set<string>();
  let page = yield* load();
  const expand = calendarExpansion(range, new Date(page.asOf));
  let lastYield = Date.now();
  for (;;) {
    const history = new Map<string, CalendarRow["history"]>();
    for (const run of page.runs) {
      if (run.status === "scheduled") continue;
      const runs = history.get(run.routineId) ?? [];
      runs.push({ id: run.id, status: run.status, scheduledFor: run.at });
      history.set(run.routineId, runs);
    }
    for (const routine of page.routines) {
      if (seen.has(routine.id)) throw new Error("Duplicate routine in calendar page.");
      seen.add(routine.id);
      calendar.routines.push(routine);
      for (const run of expand({ routine, history: history.get(routine.id) ?? [] })) calendar.runs.push(run);
      if (Date.now() - lastYield >= 8) {
        yield* Effect.yieldNow;
        lastYield = Date.now();
      }
    }
    if (!page.next) break;
    if (!page.routines.length) throw new Error("Empty routine calendar page.");
    page = yield* load(page.next);
  }
  return calendar;
});

export async function splitHostRoutineCalendar(
  load: (range: RoutineCalendarInput) => Promise<CompactRoutineCalendar | null>,
  range: RoutineCalendarInput,
  upcomingRunLimit?: number,
  splits = 0,
): Promise<CompactRoutineCalendar | null> {
  const whole = await load(range);
  if (whole || upcomingRunLimit !== undefined || splits >= HOST_CALENDAR_SPLITS) return whole;
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  if (!(to - from >= 2)) return null;
  const middle = new Date(from + Math.floor((to - from) / 2)).toISOString();
  const [first, second] = await Promise.all([
    splitHostRoutineCalendar(load, { from: range.from, to: middle }, undefined, splits + 1),
    splitHostRoutineCalendar(load, { from: middle, to: range.to }, undefined, splits + 1),
  ]);
  return first && second ? joinedCalendars(first, second) : null;
}

function joinedCalendars(first: CompactRoutineCalendar, second: CompactRoutineCalendar): CompactRoutineCalendar {
  const routines = new Map([...first.routines, ...second.routines].map((routine) => [routine.id, routine]));
  const scheduled = new Map<string, number[]>();
  for (const { routineId, times } of [...first.scheduled, ...second.scheduled]) {
    const known = scheduled.get(routineId);
    if (known) known.push(...times);
    else scheduled.set(routineId, [...times]);
  }
  return {
    routines: [...routines.values()],
    runs: [...first.runs, ...second.runs],
    scheduled: [...scheduled].map(([routineId, times]) => ({ routineId, times })),
  };
}
