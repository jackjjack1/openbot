import type { RoutineCalendarInput } from "@openbot/contracts/ipc";
import { addCalendarDays, type CalendarDay, calendarWeekStart } from "@openbot/team-client/routine-calendar-dates";
import type { QueryClient } from "@tanstack/react-query";
import { type QueryScope, queryKeys } from "@/features/workspace/model/query-keys";
import type { MobileWorkspaceContextValue } from "@/features/workspace/model/workspace-types";

export const SCHEDULE_WEEK_STARTS_ON = 1;

type LoadRoutineCalendar = MobileWorkspaceContextValue["loadCompactRoutineCalendar"];

export function scheduleRange(start: CalendarDay, days: number): RoutineCalendarInput {
  return {
    from: new Date(`${start}T00:00:00`).toISOString(),
    to: new Date(`${addCalendarDays(start, days)}T00:00:00`).toISOString(),
  };
}

export function scheduleWeekQuery(
  queryScope: QueryScope,
  serverId: string,
  weekStart: CalendarDay,
  load: LoadRoutineCalendar,
) {
  const range = scheduleRange(weekStart, 7);
  return {
    queryKey: [
      ...queryKeys.serverRoutines(queryScope, serverId, range.from, range.to),
      "week",
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ],
    queryFn: () => load(range, serverId),
    retry: false,
    staleTime: 60_000,
  };
}

export async function prefetchFirstScheduleWeek(
  queryClient: QueryClient,
  queryScope: QueryScope,
  serverId: string,
  today: CalendarDay,
  load: LoadRoutineCalendar,
): Promise<void> {
  const shown = calendarWeekStart(today, SCHEDULE_WEEK_STARTS_ON);
  await queryClient.prefetchQuery(scheduleWeekQuery(queryScope, serverId, shown, load));
}
