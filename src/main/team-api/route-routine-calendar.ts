import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  CHANNEL_CHATS_CAPABILITY,
  canAdministerServer,
  type RoutineCalendarOwner,
  withoutWorkflowBuilder,
} from "@openbot/contracts/ipc";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import {
  ROUTINE_CALENDAR_PAGE_ROUTE,
  ROUTINE_CALENDAR_PAGES_CAPABILITY,
} from "@openbot/contracts/team-protocol/routine-calendar-pages-v1";
import {
  encodeRoutineCalendarWire,
  ROUTINE_CALENDAR_CAPABILITY,
  ROUTINE_CALENDAR_LIMITS,
  ROUTINE_CALENDAR_ROUTES,
  ROUTINE_CALENDAR_TOO_LARGE,
} from "@openbot/contracts/team-protocol/routine-calendar-v1";
import {
  encodeRoutineCalendarWorkflowsWire,
  ROUTINE_CALENDAR_WORKFLOWS_CAPABILITY,
  ROUTINE_CALENDAR_WORKFLOWS_ROUTES,
  ROUTINE_CALENDAR_WORKFLOWS_TOO_LARGE,
} from "@openbot/contracts/team-protocol/routine-calendar-workflows-v1";
import { sourceText } from "@openbot/i18n/source";
import {
  buildWorkflowCalendar,
  calendarExpansion,
  type RoutineCalendarSource,
  visitRoutineCalendar,
} from "@openbot/team-client/routine-calendar";
import { Effect } from "effect";
import type { ChannelService } from "../../backend/channel-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import { parseRoutineCalendar } from "../ipc/agent-inputs";
import type { TeamApiAgents, TeamApiWorkflows } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, WEBRTC_FRAME_BODY_BUDGET } from "./request-helpers";
import { seesChannel } from "./route-channels";
import { parseCalendarPage, routineCalendarPage } from "./routine-calendar-page";
import { runWorkflowEffect, visibleWorkflowIds } from "./workflow-visibility";

export type RoutineCalendarAgents = Pick<
  TeamApiAgents,
  | "routineCalendarRows"
  | "listAgents"
  | "listRoutines"
  | "listRoutineRuns"
  | "listChannelRoutines"
  | "listChannelRoutineRuns"
>;

interface RoutineCalendarRequest {
  from: Date;
  to: Date;
  upcomingRunLimit: number | undefined;
  pausedDayTimeZone: string | undefined;
}

export async function routeRoutineCalendar(
  context: TeamApiRequestContext,
  agents: RoutineCalendarAgents,
  channels: ChannelService | undefined,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  const paged = url.pathname === ROUTINE_CALENDAR_PAGE_ROUTE;
  if (method !== "POST" || (!paged && url.pathname !== ROUTINE_CALENDAR_ROUTES.calendar)) return "unmatched";
  if (!capabilities.has(paged ? ROUTINE_CALENDAR_PAGES_CAPABILITY : ROUTINE_CALENDAR_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.routineCalendarUnsupported"));
  const body = await readJson(request);
  const input = calendarRequest(body);
  const pageInput = paged ? parseCalendarPage(body, input) : null;
  const channelHiddenAgentIds: ReadonlySet<string> = canAdministerServer(member.role) ? new Set() : hiddenAgentIds;
  const visibleChannels =
    channels && capabilities.has(CHANNEL_CHATS_CAPABILITY)
      ? channels.store
          .list(member.id)
          .filter((channel) => !channel.archived && seesChannel(channel.members, channelHiddenAgentIds))
      : [];
  const owners: RoutineCalendarOwner[] = [
    ...withoutWorkflowBuilder(agents.listAgents())
      .filter((agent) => !hiddenAgentIds.has(agent.id))
      .map((agent): RoutineCalendarOwner => ({ kind: "agent", agentId: agent.id })),
    ...visibleChannels.map((channel): RoutineCalendarOwner => ({ kind: "channel", channelId: channel.id })),
  ];
  const source: RoutineCalendarSource<never> = {
    owners: () => Effect.succeed(owners),
    routines: (owner) =>
      Effect.sync(() =>
        owner.kind === "agent" ? agents.listRoutines(owner.agentId) : agents.listChannelRoutines(owner.channelId),
      ),
    runs: (owner, routineId, limit) =>
      Effect.sync(() =>
        owner.kind === "agent"
          ? agents.listRoutineRuns({ agentId: owner.agentId, routineId, limit })
          : agents.listChannelRoutineRuns({ channelId: owner.channelId, routineId, limit }),
      ),
  };
  if (agents.routineCalendarRows) source.batch = agents.routineCalendarRows.bind(agents);
  if (pageInput) {
    const page = await runCauseEffect(routineCalendarPage(pageInput, source));
    if (Buffer.byteLength(JSON.stringify(page)) > WEBRTC_FRAME_BODY_BUDGET)
      throw new HttpError(413, sourceText("error.team.routineCalendarInvalid"));
    return json(200, page);
  }
  const now = new Date();
  const expand = calendarExpansion(input, now, input.upcomingRunLimit, input.pausedDayTimeZone);
  const wire = encodeRoutineCalendarWire({ routines: [], runs: [] });
  const envelope = Buffer.byteLength(JSON.stringify(wire));
  let bytes = envelope;
  let tooLarge = false;
  await runCauseEffect(
    visitRoutineCalendar(input, now, source, (row) => {
      const part = encodeRoutineCalendarWire({ routines: [row.routine], runs: expand(row) });
      bytes += Buffer.byteLength(JSON.stringify(part)) - envelope;
      if (wire.routines.length) bytes++;
      if (wire.scheduled.length && part.scheduled.length) bytes++;
      if (wire.history.length && part.history.length) bytes++;
      if (bytes > WEBRTC_FRAME_BODY_BUDGET || wire.routines.length >= ROUTINE_CALENDAR_LIMITS.routines) {
        tooLarge = true;
        return false;
      }
      wire.routines.push(row.routine);
      wire.history.push(...part.history);
      wire.scheduled.push(...part.scheduled);
      return true;
    }),
  );
  return json(200, tooLarge ? ROUTINE_CALENDAR_TOO_LARGE : wire);
}

export async function routeRoutineCalendarWorkflows(
  context: TeamApiRequestContext,
  workflows: Pick<TeamApiWorkflows, "get" | "listWithGraphs" | "scheduledTriggers"> | undefined,
  agents: Pick<TeamApiAgents, "listAgents">,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json } = context;
  if (method !== "POST" || url.pathname !== ROUTINE_CALENDAR_WORKFLOWS_ROUTES.workflows) return "unmatched";
  if (!workflows || !capabilities.has(ROUTINE_CALENDAR_WORKFLOWS_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.routineCalendarUnsupported"));
  const input = calendarRequest(await readJson(request));
  const visible = await visibleWorkflowIds(context, workflows, agents, hiddenAgentIds);
  const triggers = (await runWorkflowEffect(workflows.scheduledTriggers())).filter((trigger) =>
    visible.has(trigger.workflowId),
  );
  const wire = encodeRoutineCalendarWorkflowsWire(
    buildWorkflowCalendar(triggers, { from: input.from, to: input.to }, new Date(), input.upcomingRunLimit),
  );
  return json(
    200,
    Buffer.byteLength(JSON.stringify(wire)) <= WEBRTC_FRAME_BODY_BUDGET ? wire : ROUTINE_CALENDAR_WORKFLOWS_TOO_LARGE,
  );
}

function calendarRequest(body: unknown): RoutineCalendarRequest {
  try {
    const range = parseRoutineCalendar(body);
    const limit = isDynamicRecord(body) ? body.upcomingRunLimit : undefined;
    if (
      limit !== undefined &&
      (!isNumber(limit) || !Number.isInteger(limit) || limit < 1 || limit > INPUT_LIMITS.routineRunsPage)
    )
      throw new Error("Invalid upcoming run limit.");
    const pausedDayTimeZone = isDynamicRecord(body) ? body.pausedDayTimeZone : undefined;
    if (pausedDayTimeZone !== undefined && !(isString(pausedDayTimeZone) && knownTimeZone(pausedDayTimeZone)))
      throw new Error("Invalid paused day time zone.");
    return { from: new Date(range.from), to: new Date(range.to), upcomingRunLimit: limit, pausedDayTimeZone };
  } catch {
    throw new HttpError(400, sourceText("error.team.routineCalendarInvalid"));
  }
}

function knownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}
