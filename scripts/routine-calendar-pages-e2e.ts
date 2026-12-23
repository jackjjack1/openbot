import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { TEAM_APP_VERSION_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol";
import { teamCapabilitiesForProtocol, teamCapabilityHeaders } from "@openbot/contracts/team-protocol/current";
import {
  DAY_PAGE_SIZE,
  decodeRoutineCalendarPage,
  ROUTINE_CALENDAR_PAGE_CODECS,
  ROUTINE_CALENDAR_PAGE_ROUTE,
  ROUTINE_CALENDAR_PAGES_CAPABILITY,
} from "@openbot/contracts/team-protocol/routine-calendar-pages-v1";
import {
  decodeRoutineCalendarResponse,
  ROUTINE_CALENDAR_ROUTES,
} from "@openbot/contracts/team-protocol/routine-calendar-v1";
import { TEAM_PROTOCOL_V2_MAX_JSON_FRAME_BYTES } from "@openbot/contracts/team-protocol/v2";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { createOpenBotLogger } from "@openbot/logging";
import { calendarDayOf } from "@openbot/team-client/routine-calendar-dates";

const log = createOpenBotLogger("routine-calendar-pages-e2e");
const out = resolve(import.meta.dirname, "../.openbot-build/routine-calendar-pages");
const [file, from, to, timeZone = "UTC"] = process.argv.slice(2);
assert.ok(
  file && from && to,
  "Pass the development connection file, the start and end of one local day, and the time zone.",
);
const connection = JSON.parse(readFileSync(file, "utf8"));
assert.ok(isDynamicRecord(connection) && isString(connection.apiUrl) && isString(connection.sessionToken));
const { sessionToken } = connection;
const url = new URL(connection.apiUrl);
assert.ok(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
const range = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
const capabilities = teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10);
const codec = ROUTINE_CALENDAR_PAGE_CODECS.get(ROUTINE_CALENDAR_PAGE_ROUTE);
assert.ok(codec);
const samples: { bytes: number; ms: number; kind: string }[] = [];
async function post(path: string, body: Record<string, string>, kind: string, features = capabilities, status = 200) {
  const start = performance.now();
  const response = await fetch(url.origin + path, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      "Content-Type": "application/json",
      [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
      [TEAM_APP_VERSION_HEADER]: "0.92.0",
      ...teamCapabilityHeaders(TEAM_PROTOCOL_V10, features),
    },
    body: JSON.stringify(body),
  });
  const raw = await response.text();
  assert.equal(response.status, status, kind);
  const bytes = Buffer.byteLength(raw);
  assert.ok(bytes < TEAM_PROTOCOL_V2_MAX_JSON_FRAME_BYTES * 0.75);
  samples.push({ kind, bytes, ms: Math.round((performance.now() - start) * 10) / 10 });
  return JSON.parse(raw);
}
async function page(kind: string, cursor?: string) {
  const body = { kind, timeZone, ...range, ...(cursor ? { cursor } : {}) };
  const reply = await post(ROUTINE_CALENDAR_PAGE_ROUTE, body, kind);
  assert.ok(codec);
  return decodeRoutineCalendarPage(codec.response(200, reply));
}
await post(
  ROUTINE_CALENDAR_PAGE_ROUTE,
  { kind: "day", ...range },
  "missing capability",
  capabilities.filter((name) => name !== ROUTINE_CALENDAR_PAGES_CAPABILITY),
  400,
);
await post(
  ROUTINE_CALENDAR_PAGE_ROUTE,
  { kind: "week", ...range, timeZone: "Invalid/Zone" },
  "bad zone",
  capabilities,
  400,
);
await post(ROUTINE_CALENDAR_PAGE_ROUTE, { kind: "day", ...range, cursor: "bad" }, "bad cursor", capabilities, 400);

const summary = await page("week");
const summaryIds = new Set(summary.runs.map((run) => run.id));
assert.equal(summaryIds.size, summary.runs.length);
const legacy = decodeRoutineCalendarResponse(
  await post(ROUTINE_CALENDAR_ROUTES.calendar, { ...range, pausedDayTimeZone: timeZone }, "released"),
);
const day = calendarDayOf(new Date(from), timeZone);
assert.equal(summary.days.length, 1);
assert.equal(summary.days[0]?.day, day);
const expected = summary.days[0]?.count;
assert.ok(expected !== undefined);
if (legacy) assert.equal(expected, legacy.runs.length);
const seen = new Set<string>();
let cursor: string | undefined;
let asOf: number | undefined;
let last = -Infinity;
do {
  const result = await page("day", cursor);
  asOf ??= result.asOf;
  assert.equal(result.asOf, asOf);
  assert.equal(result.days[0]?.count, expected);
  assert.ok(result.runs.length <= DAY_PAGE_SIZE);
  if (result.next) assert.equal(result.runs.length, DAY_PAGE_SIZE);
  const ids = new Set(result.routines.map((routine) => routine.id));
  for (const run of result.runs) {
    const stamp = Date.parse(run.at);
    assert.ok(stamp >= last && stamp >= Date.parse(from) && stamp < Date.parse(to));
    assert.ok(ids.has(run.routineId) && !seen.has(run.id));
    last = stamp;
    seen.add(run.id);
  }
  cursor = result.next ?? undefined;
} while (cursor);
assert.equal(seen.size, expected);
if (legacy) for (const run of legacy.runs) assert.ok(seen.has(run.id));

const routines = new Set<string>();
let recordKey = "";
asOf = undefined;
do {
  const result = await page("records", cursor);
  asOf ??= result.asOf;
  assert.equal(result.asOf, asOf);
  assert.ok(!result.next || result.routines.length > 0);
  for (const routine of result.routines) {
    const owner = routine.owner;
    const key = `${owner.kind === "agent" ? `a${owner.agentId}` : `c${owner.channelId}`}\0${routine.id}`;
    assert.ok(key > recordKey);
    recordKey = key;
    assert.ok(!routines.has(routine.id));
    routines.add(routine.id);
  }
  cursor = result.next ?? undefined;
} while (cursor);
assert.equal(routines.size, summary.total);
if (legacy) assert.equal(routines.size, legacy.routines.length);
const drawer = await page("drawer");
assert.deepEqual(drawer.days, []);
assert.ok(drawer.routines.every((routine) => routine.owner.kind === "agent" && routine.active));
assert.ok(drawer.runs.length <= 12);
const widget = await page("widget");
assert.deepEqual(widget.days, []);
assert.ok(widget.runs.filter((run) => run.status !== "failed").length <= 64);
assert.ok(widget.runs.filter((run) => run.status === "failed").length <= 1);
if (legacy && Date.parse(from) > widget.asOf) {
  const active = new Map(
    legacy.routines.filter((routine) => routine.active).map((routine) => [routine.id, routine.owner]),
  );
  const upcoming = legacy.runs
    .filter((run) => active.has(run.routineId) && (run.status === "scheduled" || run.status === "queued"))
    .sort(
      (a, b) =>
        Date.parse(a.at) - Date.parse(b.at) || (a.routineId < b.routineId ? -1 : a.routineId > b.routineId ? 1 : 0),
    );
  const agentRuns = upcoming.filter((run) => active.get(run.routineId)?.kind === "agent");
  assert.deepEqual(
    drawer.runs.map((run) => run.id),
    agentRuns.slice(0, 12).map((run) => run.id),
  );
  assert.deepEqual(
    widget.runs.map((run) => run.id),
    upcoming.slice(0, 64).map((run) => run.id),
  );
}
mkdirSync(out, { recursive: true });
const report = resolve(out, `${routines.size}-${day}.json`);
writeFileSync(
  report,
  JSON.stringify(
    { range, timeZone, routines: routines.size, runs: seen.size, legacy: legacy !== null, samples },
    null,
    2,
  ),
);
log.info(`Checked ${routines.size} routines and ${seen.size} runs. Report in ${report}`);
