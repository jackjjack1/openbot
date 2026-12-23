import { isRoutineCalendar, type RoutineCalendar } from "../ipc-routines";
import { isDynamicRecord, isNumber, isString } from "../runtime-values";
import {
  adminRoute,
  count,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
} from "./admin-wire";
import { calendarRoutine } from "./routine-calendar-v1";

export const ROUTINE_CALENDAR_PAGES_CAPABILITY = "routine-calendar-pages-v1";
export const ROUTINE_CALENDAR_PAGE_ROUTE = "/v1/routine-calendar/page";
export const CALENDAR_PAGE_KINDS = ["week", "day", "drawer", "widget", "records"] as const;
export type CalendarPageKind = (typeof CALENDAR_PAGE_KINDS)[number];
export const DAY_PAGE_SIZE = 80;
export const WEEK_PREVIEW_SIZE = 4;

export interface RoutineCalendarPage extends RoutineCalendar {
  total: number;
  days: { day: string; count: number }[];
  next: string | null;
  asOf: number;
}

const run = fields({
  id: string(256),
  routineId: identifier,
  at: string(40),
  status: oneOf("scheduled", "queued", "running", "needs-attention", "succeeded", "failed", "interrupted", "cancelled"),
});

export const ROUTINE_CALENDAR_PAGE_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [
    ROUTINE_CALENDAR_PAGE_ROUTE,
    adminRoute(
      fields(
        { kind: oneOf(...CALENDAR_PAGE_KINDS), from: string(40), to: string(40) },
        { timeZone: string(128), cursor: string(1024) },
      ),
      fields({
        routines: list(calendarRoutine, 2048),
        runs: list(run, 20000),
        total: count,
        days: list(fields({ day: string(10), count }), 12),
        next: nullable(string(1024)),
        asOf: count,
      }),
    ),
  ],
]);

function validCount(value: unknown): value is number {
  return isNumber(value) && Number.isSafeInteger(value) && value >= 0;
}

function isPage(value: unknown): value is RoutineCalendarPage {
  return (
    isDynamicRecord(value) &&
    validCount(value.total) &&
    validCount(value.asOf) &&
    value.asOf <= 8640000000000000 &&
    (value.next === null || (isString(value.next) && value.next.length > 0 && value.next.length <= 1024)) &&
    Array.isArray(value.days) &&
    value.days.length <= 12 &&
    value.days.every(
      (item) =>
        isDynamicRecord(item) && isString(item.day) && /^\d{4}-\d{2}-\d{2}$/u.test(item.day) && validCount(item.count),
    ) &&
    isRoutineCalendar(value) &&
    value.routines.length <= 2048 &&
    value.runs.length <= 20000
  );
}

export function decodeRoutineCalendarPage(value: unknown): RoutineCalendarPage {
  if (!isPage(value)) throw new Error("The host returned an invalid routine calendar page.");
  return value;
}
