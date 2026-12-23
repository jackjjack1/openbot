import type { RoutineCalendarOwner, RoutineCalendarRoutine, RoutineCalendarRun } from "@openbot/contracts/ipc";
import { isDynamicRecord, isNumber, isOneOf, isString } from "@openbot/contracts/runtime-values";
import {
  CALENDAR_PAGE_KINDS,
  type CalendarPageKind,
  DAY_PAGE_SIZE,
  type RoutineCalendarPage,
  WEEK_PREVIEW_SIZE,
} from "@openbot/contracts/team-protocol/routine-calendar-pages-v1";
import { sourceText } from "@openbot/i18n/source";
import {
  type CalendarRange,
  type CalendarRow,
  calendarHistory,
  calendarOccurrences,
  dayFinder,
  type RoutineCalendarSource,
  visitRoutineCalendar,
} from "@openbot/team-client/routine-calendar";
import { Effect } from "effect";
import { HttpError } from "./http-error";
import { WEBRTC_FRAME_BODY_BUDGET } from "./request-helpers";

interface Cursor {
  asOf: number;
  at: number;
  routineId: string;
  id: string;
}
interface PageInput extends CalendarRange {
  kind: CalendarPageKind;
  timeZone: string;
  cursor: Cursor | null;
}
const DAY = 86400000;
function invalid() {
  return new HttpError(400, sourceText("error.team.routineCalendarInvalid"));
}
function cursorOf(value: unknown): Cursor | null {
  if (value === undefined) return null;
  if (!isString(value) || value.length > 1024) throw invalid();
  const data = JSON.parse(value);
  if (
    !isDynamicRecord(data) ||
    !isNumber(data.asOf) ||
    !Number.isSafeInteger(data.asOf) ||
    data.asOf < 0 ||
    data.asOf > Date.now() + 60000 ||
    !isNumber(data.at) ||
    !Number.isSafeInteger(data.at) ||
    !isString(data.routineId) ||
    !isString(data.id)
  )
    throw invalid();
  return { asOf: data.asOf, at: data.at, routineId: data.routineId, id: data.id };
}

export function parseCalendarPage(body: unknown, range: CalendarRange): PageInput {
  try {
    if (!isDynamicRecord(body) || !isOneOf(CALENDAR_PAGE_KINDS, body.kind)) throw invalid();
    const kind = body.kind;
    const timeZone = body.timeZone ?? "UTC";
    if (!isString(timeZone) || timeZone.length > 128) throw invalid();
    new Intl.DateTimeFormat("en-US", { timeZone });
    const cursor = cursorOf(body.cursor);
    if (cursor && kind !== "day" && kind !== "records") throw invalid();
    if (cursor && (!cursor.routineId || (kind === "records" && (!cursor.id || cursor.at !== 0)))) throw invalid();
    if (cursor && kind === "day" && (cursor.at < range.from.getTime() || cursor.at >= range.to.getTime()))
      throw invalid();
    const duration = range.to.getTime() - range.from.getTime();
    if ((kind === "day" && duration > 2 * DAY) || (kind !== "records" && duration > 10 * DAY)) throw invalid();
    return { from: range.from, to: range.to, kind, timeZone, cursor };
  } catch {
    throw invalid();
  }
}

interface Entry {
  at: number;
  routine: RoutineCalendarRoutine;
  run?: RoutineCalendarRun;
}

function order(left: Entry, right: Entry) {
  return (
    left.at - right.at || compare(left.routine.id, right.routine.id) || compare(left.run?.id ?? "", right.run?.id ?? "")
  );
}
function compare(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function firstEntries(limit: number, cursor: Cursor | null = null) {
  const entries: Entry[] = [];
  return {
    entries,
    add(entry: Entry) {
      if (
        cursor &&
        (entry.at - cursor.at ||
          compare(entry.routine.id, cursor.routineId) ||
          compare(entry.run?.id ?? "", cursor.id)) <= 0
      )
        return true;
      const last = entries.at(-1);
      if (entries.length >= limit && last && order(entry, last) >= 0) return false;
      let index = entries.length;
      while (index > 0) {
        const previous = entries[index - 1];
        if (!previous || order(previous, entry) <= 0) break;
        index--;
      }
      entries.splice(index, 0, entry);
      if (entries.length > limit) entries.pop();
      return true;
    },
  };
}

function windows(input: PageInput, previewLimit: number | undefined) {
  const from = input.from.getTime(),
    to = input.to.getTime();
  const dayOf = dayFinder(input.timeZone);
  const result = [];
  let start = from;
  while (start < to) {
    const day = dayOf(start);
    let end = to;
    if (input.kind === "week" && dayOf(to - 1) !== day) {
      let low = start;
      while (end - low > 1) {
        const mid = Math.floor((low + end) / 2);
        if (dayOf(mid) === day) low = mid;
        else end = mid;
      }
    }
    const limit = previewLimit ?? (input.kind === "week" ? WEEK_PREVIEW_SIZE : DAY_PAGE_SIZE + 1);
    result.push({
      start,
      end,
      day,
      count: 0,
      first: firstEntries(limit, input.cursor),
      upcoming: input.kind === "week" ? firstEntries(6) : null,
    });
    start = end;
  }
  return result;
}

function entryRun(entry: Entry): RoutineCalendarRun {
  if (entry.run) return entry.run;
  const at = new Date(entry.at).toISOString();
  const routineId = entry.routine.id;
  return { routineId, id: `${routineId}@${at}`, at, status: "scheduled" };
}

function ownerKey(owner: RoutineCalendarOwner) {
  return owner.kind === "agent" ? `a${owner.agentId}` : `c${owner.channelId}`;
}

const recordsPage = Effect.fn("RoutineCalendar.records")(function* (
  input: PageInput,
  now: Date,
  source: RoutineCalendarSource<never>,
) {
  const routines: RoutineCalendarRoutine[] = [];
  const runs: RoutineCalendarRun[] = [];
  const after = input.cursor;
  const owners = (yield* source.owners())
    .filter((owner) => !after || ownerKey(owner) >= after.id)
    .sort((a, b) => compare(ownerKey(a), ownerKey(b)));
  const sorted: RoutineCalendarSource<never> = {
    owners: () => Effect.succeed(owners),
    routines: (owner) =>
      source.routines(owner).pipe(Effect.map((list) => [...list].sort((a, b) => compare(a.id, b.id)))),
    runs: source.runs,
  };
  const batch = source.batch;
  if (batch) {
    sorted.batch = (group, range) =>
      batch(group, range).sort(
        (a, b) => compare(ownerKey(a.routine.owner), ownerKey(b.routine.owner)) || compare(a.routine.id, b.routine.id),
      );
  }
  let bytes = 0;
  let next: string | null = null;
  yield* visitRoutineCalendar(input, now, sorted, (row) => {
    if (after && ownerKey(row.routine.owner) === after.id && row.routine.id <= after.routineId) return true;
    const history = calendarHistory(row, input);
    bytes += Buffer.byteLength(JSON.stringify([row.routine, history])) + 4;
    const previous = routines.at(-1);
    if (
      previous &&
      (routines.length >= 2048 || runs.length + history.length > 20000 || bytes > WEBRTC_FRAME_BODY_BUDGET - 4096)
    ) {
      next = JSON.stringify({ asOf: now.getTime(), at: 0, routineId: previous.id, id: ownerKey(previous.owner) });
      return false;
    }
    routines.push(row.routine);
    runs.push(...history);
    return true;
  });
  return { routines, runs, total: routines.length, days: [], next, asOf: now.getTime() } satisfies RoutineCalendarPage;
});

export const routineCalendarPage = Effect.fn("RoutineCalendar.page")(function* (
  input: PageInput,
  source: RoutineCalendarSource<never>,
) {
  const asOf = input.cursor?.asOf ?? Date.now();
  const now = new Date(asOf);
  if (input.kind === "records") return yield* recordsPage(input, now, source);
  const previewLimit = input.kind === "drawer" ? 12 : input.kind === "widget" ? 64 : undefined;
  const slots = windows(input, previewLimit);
  const background = previewLimit !== undefined;
  const occurrences = calendarOccurrences(input, now);
  let failure: Entry | undefined;
  let total = 0;
  const visit = (row: CalendarRow) => {
    total++;
    const { routine } = row;
    if (input.kind === "drawer" && (routine.owner.kind !== "agent" || !routine.active)) return true;
    const history = calendarHistory(row, input);
    let latest: Entry | undefined;
    const made = new Set<number>();
    for (const run of history) {
      const at = Date.parse(run.at);
      if (at > asOf) made.add(at);
      if (input.kind === "widget" && at <= asOf && (!latest || at > latest.at)) latest = { routine, at, run };
      if (background && (!routine.active || run.status !== "queued" || at < asOf)) continue;
      const slot = slots.find((item) => at >= item.start && at < item.end);
      if (!slot) continue;
      slot.count++;
      const entry = { routine, at, run };
      slot.first.add(entry);
      if (at >= asOf && (run.status === "queued" || run.status === "running")) slot.upcoming?.add(entry);
    }
    if (latest?.run?.status === "failed" && (!failure || latest.at > failure.at)) failure = latest;
    if (background && !routine.active) return true;
    const times = occurrences(routine, background ? previewLimit + made.size : undefined);
    if (!times.count) return true;
    for (const slot of slots) {
      const from = times.lowerBound(slot.start),
        end = times.lowerBound(slot.end);
      if (from === end) continue;
      let count = end - from;
      for (const at of made) if (at >= slot.start && at < slot.end && times.at(times.lowerBound(at)) === at) count--;
      slot.count += routine.active ? count : Math.min(count, 1);
      const begin = routine.active && input.cursor ? Math.max(from, times.lowerBound(input.cursor.at)) : from;
      for (let index = begin; index < end; index++) {
        const at = times.at(index);
        if (made.has(at)) continue;
        const entry = { routine, at };
        const kept = slot.first.add(entry);
        const upcoming = routine.active && slot.upcoming?.add(entry);
        if (!routine.active || (!kept && !upcoming)) break;
      }
    }
    return true;
  };
  yield* visitRoutineCalendar(input, now, source, visit);
  const chosen = new Set(slots.flatMap((slot) => [...slot.first.entries, ...(slot.upcoming?.entries ?? [])]));
  if (failure) chosen.add(failure);
  const entries = [...chosen].sort(order);
  let next: string | null = null;
  if (input.kind === "day" && entries.length > DAY_PAGE_SIZE) {
    entries.length = DAY_PAGE_SIZE;
    const last = entries.at(-1);
    if (last) next = JSON.stringify({ asOf, at: last.at, routineId: last.routine.id, id: last.run?.id ?? "" });
  }
  const routines = [...new Map(entries.map(({ routine }) => [routine.id, routine])).values()];
  const days = background ? [] : slots.map(({ day, count }) => ({ day, count }));
  return { routines, runs: entries.map(entryRun), total, days, next, asOf } satisfies RoutineCalendarPage;
});
