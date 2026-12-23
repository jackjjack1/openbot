import {
  isRoutineSchedule,
  ROUTINE_MINIMUM_INTERVAL_MINUTES,
  type RoutineIntervalUnit,
  type RoutineSchedule,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";

const MINIMUM_INTERVAL_MS = ROUTINE_MINIMUM_INTERVAL_MINUTES * 60_000;
const MAX_SEARCH_DAYS = 366 * 5;
const formatterCache = new Map<string, Intl.DateTimeFormat>();
const ZONED_PARTS_LIMIT = 20_000;
const zonedPartsCache = new Map<string, Map<number, Readonly<CalendarParts>>>();

interface CalendarParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
}

interface CronField {
  values: number[];
  wildcard: boolean;
}

interface CronSpec {
  minute: CronField;
  hour: CronField;
  day: CronField;
  month: CronField;
  weekday: CronField;
  exactTimes?: Set<string>;
}

export class RoutineInputError extends Error {}

export function validateStoredRoutineSchedule(schedule: RoutineSchedule, timezone: string): void {
  if (!isRoutineSchedule(schedule)) throw new RoutineInputError(sourceText("error.backend.routineScheduleInvalid"));
  validateTimezone(timezone);
  if (schedule.kind === "interval") {
    if (intervalMilliseconds(schedule.amount, schedule.unit) < MINIMUM_INTERVAL_MS) {
      throw new RoutineInputError(
        sourceText("error.backend.routineIntervalTooShort", { minutes: ROUTINE_MINIMUM_INTERVAL_MINUTES }),
      );
    }
    return;
  }
  if (schedule.kind === "advanced" && schedule.time.kind === "every") {
    if (intervalMilliseconds(schedule.time.amount, schedule.time.unit) < MINIMUM_INTERVAL_MS) {
      throw new RoutineInputError(
        sourceText("error.backend.routineIntervalTooShortFixed", { minutes: ROUTINE_MINIMUM_INTERVAL_MINUTES }),
      );
    }
  }
  if (schedule.kind === "custom") {
    checkOccurrenceSpacing(parseCron(schedule.expression), timezone, "error.backend.routineCronTooOften");
  }
}

function checkOccurrenceSpacing(
  spec: CronSpec,
  timezone: string,
  reason: "error.backend.routineCronTooOften" | "error.backend.routineIntervalTooShortFixed",
) {
  let occurrence = nextCronOccurrence(spec, timezone, new Date("2026-01-01T00:00:00.000Z"));
  for (let remaining = 200; remaining > 0; remaining--) {
    const earliest = occurrence.getTime() + MINIMUM_INTERVAL_MS;
    occurrence = nextCronOccurrence(spec, timezone, occurrence);
    if (occurrence.getTime() < earliest) {
      throw new RoutineInputError(sourceText(reason, { minutes: ROUTINE_MINIMUM_INTERVAL_MINUTES }));
    }
  }
}

export function validateRoutineSchedule(schedule: RoutineSchedule, timezone: string): void {
  validateStoredRoutineSchedule(schedule, timezone);
  switch (schedule.kind) {
    case "custom":
      validateCronSaveSyntax(schedule.expression);
      break;
    case "advanced":
      if (schedule.time.kind === "every") {
        checkOccurrenceSpacing(scheduleCronSpec(schedule), timezone, "error.backend.routineIntervalTooShortFixed");
      }
      break;
  }
}

export function nextRoutineOccurrence(schedule: RoutineSchedule, timezone: string, after: Date): Date {
  validateStoredRoutineSchedule(schedule, timezone);
  return nextValidRoutineOccurrence(schedule, timezone, after);
}

export function nextValidRoutineOccurrence(schedule: RoutineSchedule, timezone: string, after: Date): Date {
  if (schedule.kind === "once") {
    const due = routineOnceInstant(schedule, timezone);
    if (after.getTime() < due.getTime()) return due;
    throw new RoutineInputError(sourceText("error.backend.routineOncePassed"));
  }
  if (schedule.kind === "interval") {
    const duration = intervalMilliseconds(schedule.amount, schedule.unit);
    const anchor = Date.parse(schedule.anchorAt);
    if (!Number.isFinite(anchor)) throw new RoutineInputError(sourceText("error.backend.routineAnchorInvalid"));
    if (after.getTime() < anchor) return new Date(anchor);
    const elapsed = after.getTime() - anchor;
    return new Date(anchor + (Math.floor(elapsed / duration) + 1) * duration);
  }
  return nextCronOccurrence(scheduleCronSpec(schedule), timezone, after);
}

export function routineOnceInstant(schedule: Extract<RoutineSchedule, { kind: "once" }>, timezone: string): Date {
  const [year = Number.NaN, month = Number.NaN, day = Number.NaN] = schedule.date.split("-").map(Number);
  const [hour, minute] = parseTime(schedule.time);
  const start = Date.UTC(year, month - 1, day, hour, minute);
  for (let step = 0; step <= MAX_GAP_MINUTES; step += 1) {
    const local = new Date(start + step * 60_000);
    const [candidate] = zonedDateTimeCandidates(
      {
        year: local.getUTCFullYear(),
        month: local.getUTCMonth() + 1,
        day: local.getUTCDate(),
        weekday: local.getUTCDay(),
        hour: local.getUTCHours(),
        minute: local.getUTCMinutes(),
      },
      timezone,
    );
    if (candidate) return candidate;
  }
  throw new RoutineInputError(sourceText("error.backend.routineNoOccurrence"));
}

const MAX_GAP_MINUTES = 3 * 60;

export function normalizeRoutineSchedule(schedule: RoutineSchedule, now = new Date()): RoutineSchedule {
  if (schedule.kind !== "interval") return structuredClone(schedule);
  const anchor = Number.isNaN(Date.parse(schedule.anchorAt)) ? now.toISOString() : schedule.anchorAt;
  return { ...schedule, anchorAt: anchor };
}

function scheduleCronSpec(schedule: Exclude<RoutineSchedule, { kind: "interval" | "once" }>): CronSpec {
  switch (schedule.kind) {
    case "hourly":
      return cronSpec(
        field([schedule.minute]),
        wildcardField(0, 23),
        wildcardField(1, 31),
        wildcardField(1, 12),
        wildcardField(0, 6),
      );
    case "daily": {
      const [hour, minute] = parseTime(schedule.time);
      return cronSpec(field([minute]), field([hour]), wildcardField(1, 31), wildcardField(1, 12), wildcardField(0, 6));
    }
    case "weekdays": {
      const [hour, minute] = parseTime(schedule.time);
      return cronSpec(
        field([minute]),
        field([hour]),
        wildcardField(1, 31),
        wildcardField(1, 12),
        field([1, 2, 3, 4, 5]),
      );
    }
    case "weekly": {
      const [hour, minute] = parseTime(schedule.time);
      return cronSpec(
        field([minute]),
        field([hour]),
        wildcardField(1, 31),
        wildcardField(1, 12),
        field([schedule.weekday]),
      );
    }
    case "monthly": {
      const [hour, minute] = parseTime(schedule.time);
      return cronSpec(field([minute]), field([hour]), field([schedule.day]), wildcardField(1, 12), wildcardField(0, 6));
    }
    case "advanced": {
      const day = schedule.days.kind === "days-of-month" ? field(schedule.days.days) : wildcardField(1, 31);
      const weekday = schedule.days.kind === "days-of-week" ? field(schedule.days.days) : wildcardField(0, 6);
      if (schedule.time.kind === "every") {
        const minutes = schedule.time.unit === "minutes" ? steppedValues(0, 59, schedule.time.amount) : [0];
        const hours =
          schedule.time.unit === "hours" ? steppedValues(0, 23, schedule.time.amount) : steppedValues(0, 23, 1);
        return cronSpec(field(minutes), field(hours), day, field(schedule.months), weekday);
      }
      const parsed = [parseTime(schedule.time.time)];
      return cronSpec(
        field([...new Set(parsed.map(([, minute]) => minute))]),
        field([...new Set(parsed.map(([hour]) => hour))]),
        day,
        field(schedule.months),
        weekday,
        new Set(parsed.map(([hour, minute]) => `${hour}:${minute}`)),
      );
    }
    case "custom":
      return parseCron(schedule.expression);
  }
}

function cronSpec(
  minute: CronField,
  hour: CronField,
  day: CronField,
  month: CronField,
  weekday: CronField,
  exactTimes?: Set<string>,
): CronSpec {
  const result: CronSpec = { minute, hour, day, month, weekday };
  if (exactTimes) result.exactTimes = exactTimes;
  return result;
}

function nextCronOccurrence(spec: CronSpec, timezone: string, after: Date): Date {
  const start = zonedParts(after, timezone);
  const calendar = new Date(Date.UTC(start.year, start.month - 1, start.day));
  const lowerBound = zonedDateTimeCandidates(start, timezone).length > 1 ? 0 : start.hour * 60 + start.minute;
  for (let offset = 0; offset <= MAX_SEARCH_DAYS; offset += 1) {
    const current = new Date(calendar.getTime() + offset * 86_400_000);
    const year = current.getUTCFullYear();
    const month = current.getUTCMonth() + 1;
    const day = current.getUTCDate();
    const weekday = current.getUTCDay();
    if (!spec.month.values.includes(month)) continue;
    const dayMatches = spec.day.values.includes(day);
    const weekdayMatches = spec.weekday.values.includes(weekday);
    const calendarMatches =
      spec.day.wildcard && spec.weekday.wildcard
        ? true
        : spec.day.wildcard
          ? weekdayMatches
          : spec.weekday.wildcard
            ? dayMatches
            : dayMatches || weekdayMatches;
    if (!calendarMatches) continue;

    const first = occurrenceOnDay(
      spec,
      timezone,
      { year, month, day, weekday },
      offset ? 0 : lowerBound,
      after.getTime(),
    );
    if (first) return first;
  }
  throw new RoutineInputError(sourceText("error.backend.routineNoOccurrence"));
}

function occurrenceOnDay(
  spec: CronSpec,
  timezone: string,
  date: Omit<CalendarParts, "hour" | "minute">,
  startMinute: number,
  after: number,
): Date | undefined {
  let secondPass = Number.POSITIVE_INFINITY;
  for (const hour of spec.hour.values) {
    if (hour * 60 + 59 < startMinute) continue;
    for (const minute of spec.minute.values) {
      if (hour * 60 + minute < startMinute) continue;
      if (spec.exactTimes && !spec.exactTimes.has(`${hour}:${minute}`)) continue;
      const [first, ...repeated] = zonedDateTimeCandidates({ ...date, hour, minute }, timezone);
      if (first && first.getTime() > after) return new Date(Math.min(first.getTime(), secondPass));
      for (const instant of repeated) {
        const time = instant.getTime();
        if (time > after) secondPass = Math.min(secondPass, time);
      }
    }
  }
  return Number.isFinite(secondPass) ? new Date(secondPass) : undefined;
}

function zonedDateTimeCandidates(parts: CalendarParts, timezone: string): Date[] {
  const approximate = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  const offsets = new Set(
    [-18, 0, 18].map((hours) => {
      const instant = approximate + hours * 3_600_000;
      const local = zonedParts(new Date(instant), timezone);
      return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) - instant;
    }),
  );
  const result: Date[] = [];
  for (const offset of offsets) {
    const candidate = new Date(approximate - offset);
    const value = zonedParts(candidate, timezone);
    if (
      value.year === parts.year &&
      value.month === parts.month &&
      value.day === parts.day &&
      value.hour === parts.hour &&
      value.minute === parts.minute
    ) {
      result.push(candidate);
    }
  }
  return result.sort((left, right) => left.getTime() - right.getTime());
}

function zonedParts(date: Date, timezone: string): Readonly<CalendarParts> {
  const instant = date.getTime();
  let known = zonedPartsCache.get(timezone);
  const cached = known?.get(instant);
  if (cached) return cached;
  const parts = formattedZonedParts(date, timezone);
  if (!known || known.size >= ZONED_PARTS_LIMIT) {
    known = new Map();
    zonedPartsCache.set(timezone, known);
  }
  known.set(instant, parts);
  return parts;
}

function formattedZonedParts(date: Date, timezone: string): CalendarParts {
  let formatter = formatterCache.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, formatter);
  }
  const values = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    weekday: WEEKDAY_INDEX[values.weekday ?? "Sun"] ?? 0,
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

const validTimezones = new Set<string>();

function validateTimezone(timezone: string): void {
  if (validTimezones.has(timezone)) return;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    if (validTimezones.size >= 512) validTimezones.clear();
    validTimezones.add(timezone);
  } catch {
    throw new RoutineInputError(sourceText("error.backend.routineTimezoneInvalid"));
  }
}

function parseCron(expression: string): CronSpec {
  const values = expression.trim().split(/\s+/);
  if (!hasFiveFields(values)) throw new RoutineInputError(sourceText("error.backend.routineCronFields"));
  return cronSpec(
    parseCronField(values[0], 0, 59, "minute"),
    parseCronField(values[1], 0, 23, "hour"),
    parseCronField(values[2], 1, 31, "day"),
    parseCronField(values[3], 1, 12, "month"),
    parseCronField(values[4], 0, 6, "weekday", true),
  );
}

const CRON_COLUMNS = ["minute", "hour", "day", "month", "weekday"];
const CRON_SEGMENT = /^(?:\*|[0-9]+(?:-[0-9]+)?)(?:\/[0-9]+)?$/u;

function validateCronSaveSyntax(expression: string): void {
  const columns = expression.trim().split(/\s+/u);
  if (!hasFiveFields(columns)) throw new RoutineInputError(sourceText("error.backend.routineCronFields"));
  for (const [index, field] of CRON_COLUMNS.entries()) {
    if (columns[index]?.split(",").every((part) => CRON_SEGMENT.test(part))) continue;
    throw new RoutineInputError(sourceText("error.backend.routineCronValueInvalid", { field }));
  }
}

function hasFiveFields(values: string[]): values is [string, string, string, string, string] {
  return values.length === 5;
}

function parseCronField(
  source: string,
  minimum: number,
  maximum: number,
  label: string,
  sundayAlias = false,
): CronField {
  const wildcard = source === "*";
  const result = new Set<number>();
  for (const segment of source.split(",")) {
    const [rangeSource, stepSource] = segment.split("/");
    if (rangeSource === undefined)
      throw new RoutineInputError(sourceText("error.backend.routineCronValueInvalid", { field: label }));
    const step = stepSource === undefined ? 1 : Number(stepSource);
    if (!Number.isInteger(step) || step < 1) throw new RoutineInputError(`The cron ${label} step is invalid.`);
    let start: number;
    let end: number;
    if (rangeSource === "*") {
      start = minimum;
      end = maximum;
    } else if (rangeSource.includes("-")) {
      const [rangeStart, rangeEnd, ...extra] = rangeSource.split("-").map(Number);
      if (rangeStart === undefined || rangeEnd === undefined || extra.length > 0)
        throw new RoutineInputError(`The cron ${label} range is invalid.`);
      start = rangeStart;
      end = rangeEnd;
    } else {
      start = Number(rangeSource);
      end = start;
    }
    const allowedMaximum = sundayAlias ? 7 : maximum;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < minimum || end > allowedMaximum || end < start) {
      throw new RoutineInputError(sourceText("error.backend.routineCronValueInvalid", { field: label }));
    }
    for (let value = start; value <= end; value += step) result.add(sundayAlias && value === 7 ? 0 : value);
  }
  if (result.size === 0)
    throw new RoutineInputError(sourceText("error.backend.routineCronFieldEmpty", { field: label }));
  return { values: [...result].sort((left, right) => left - right), wildcard };
}

function parseTime(value: string): [number, number] {
  const [hour = Number.NaN, minute = Number.NaN] = value.split(":").map(Number);
  return [hour, minute];
}

function field(values: number[]): CronField {
  return { values: [...new Set(values)].sort((left, right) => left - right), wildcard: false };
}

function wildcardField(minimum: number, maximum: number): CronField {
  return { values: steppedValues(minimum, maximum, 1), wildcard: true };
}

function steppedValues(minimum: number, maximum: number, step: number): number[] {
  const result: number[] = [];
  for (let value = minimum; value <= maximum; value += step) result.push(value);
  return result;
}

export function intervalMilliseconds(amount: number, unit: RoutineIntervalUnit): number {
  const unitMs = unit === "minutes" ? 60_000 : unit === "hours" ? 3_600_000 : 86_400_000;
  return amount * unitMs;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function collapseMissedOccurrences(
  schedule: RoutineSchedule,
  timezone: string,
  from: Date,
  now: Date,
): { scheduledFor: Date; nextRunAt: Date } {
  let scheduledFor = from;
  let nextRunAt = nextRoutineOccurrence(schedule, timezone, scheduledFor);
  while (nextRunAt.getTime() <= now.getTime()) {
    scheduledFor = nextRunAt;
    nextRunAt = nextRoutineOccurrence(schedule, timezone, scheduledFor);
  }
  return { scheduledFor, nextRunAt };
}
