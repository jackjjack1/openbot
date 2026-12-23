import type { RoutineCalendarRoutine, RoutineCalendarRunStatus } from "@openbot/contracts/ipc";
import { WEEK_PREVIEW_SIZE } from "@openbot/contracts/team-protocol/routine-calendar-pages-v1";
import { type CompactRoutineCalendar, scheduledRunId } from "@openbot/contracts/team-protocol/routine-calendar-v1";
import type { MobileTextKey } from "@openbot/i18n/mobile";
import { dayFinder } from "@openbot/team-client/routine-calendar";
import {
  addCalendarDays,
  type CalendarDay,
  calendarDayDate,
  calendarDayOf,
  calendarDays,
  calendarWeekStart,
} from "@openbot/team-client/routine-calendar-dates";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { useCSSVariable, useUniwind } from "uniwind";
import { BloubAvatar } from "@/features/agents/components/bloub-avatar";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { useChannels } from "@/features/channels/components/use-channels";
import { routinePerfMarks } from "@/features/screen-metrics/perf-marks";
import { DAY_STRIP_LENGTH, DayStrip } from "@/features/servers/components/day-strip";
import { ServerUnavailableView } from "@/features/servers/components/server-unavailable-view";
import { SCHEDULE_WEEK_STARTS_ON, scheduleRange, scheduleWeekQuery } from "@/features/servers/model/schedule-weeks";
import { SettingsNote, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import type { MobileAgent } from "@/features/workspace/model/workspace-types";
import { LargeTitleScrollView } from "@/shared/components/large-title";
import { MenuView } from "@/shared/components/menu-view";
import { RetryLine } from "@/shared/components/states/state-views";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Check, ChevronDown, CirclePause, X } from "@/shared/ui/icons";

const DAY = 86_400_000;

const UPCOMING_LIMIT = 6;
const AVATAR_LIMIT = 3;
const AVATAR_SIZE = 26;
const PAGE_CONTENT = "gap-7 px-4 pt-3";

type CalendarView = "week" | "day";

type RunStatus = "active" | "paused" | "failed" | "completed";

const STATUS_LABEL = {
  active: "mobile.server.routines.status.active",
  paused: "mobile.server.routines.status.paused",
  failed: "mobile.server.routines.status.failed",
  completed: "mobile.server.routines.status.completed",
} as const satisfies Record<RunStatus, MobileTextKey>;

interface Entry {
  historyId: string | null;
  routine: RoutineCalendarRoutine;
  status: RunStatus;
  day: CalendarDay;
  at: number;
}

type WeekEntries = ReadonlyMap<CalendarDay, Entry[]>;

const weekEntriesCache = new WeakMap<CompactRoutineCalendar, Map<string, WeekEntries>>();

function weekEntries(calendar: CompactRoutineCalendar, weekStart: CalendarDay, timeZone: string): WeekEntries {
  const key = `${timeZone}\n${weekStart}`;
  const cached = weekEntriesCache.get(calendar)?.get(key);
  if (cached) return cached;
  const ownDays = new Set(calendarDays(weekStart, 7));
  const routines = new Map(calendar.routines.map((routine) => [routine.id, routine]));
  const dayOf = dayFinder(timeZone);
  const byDay = new Map<CalendarDay, Entry[]>();
  const add = (entry: Entry) => {
    const list = byDay.get(entry.day);
    if (list) list.push(entry);
    else byDay.set(entry.day, [entry]);
  };
  for (const run of calendar.runs) {
    const routine = routines.get(run.routineId);
    if (!routine) continue;
    const at = Date.parse(run.at);
    const day = dayOf(at);
    if (ownDays.has(day)) add({ historyId: run.id, routine, status: runStatus(run.status, routine.active), day, at });
  }
  for (const { routineId, times } of calendar.scheduled) {
    const routine = routines.get(routineId);
    if (!routine) continue;
    const status = runStatus("scheduled", routine.active);
    let pausedDay: CalendarDay | null = null;
    for (const at of times) {
      const day = dayOf(at);
      if (!ownDays.has(day)) continue;
      if (status === "paused") {
        if (day === pausedDay) continue;
        pausedDay = day;
      }
      add({ historyId: null, routine, status, day, at });
    }
  }
  for (const list of byDay.values())
    list.sort(
      (left, right) =>
        left.at - right.at ||
        compareId(left.routine.id, right.routine.id) ||
        compareId(left.historyId ?? "", right.historyId ?? ""),
    );
  const forCalendar = weekEntriesCache.get(calendar) ?? new Map<string, WeekEntries>();
  forCalendar.set(key, byDay);
  weekEntriesCache.set(calendar, forCalendar);
  return byDay;
}

function compareId(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function runStatus(status: RoutineCalendarRunStatus, routineActive: boolean): RunStatus {
  switch (status) {
    case "scheduled":
      return routineActive ? "active" : "paused";
    case "queued":
    case "running":
      return "active";
    case "succeeded":
    case "cancelled":
      return "completed";
    case "failed":
    case "interrupted":
    case "needs-attention":
      return "failed";
  }
}

function upcomingEntries(entriesByDay: ReadonlyMap<CalendarDay, Entry[]>, today: CalendarDay, now: number): Entry[] {
  const found: Entry[] = [];
  for (const day of [...entriesByDay.keys()].filter((key) => key >= today).sort()) {
    for (const entry of entriesByDay.get(day) ?? []) {
      if (entry.status !== "active" || entry.at < now) continue;
      found.push(entry);
      if (found.length === UPCOMING_LIMIT) return found;
    }
  }
  return found;
}

export function ServerRoutinesScreen() {
  const { t, format } = useText();
  const { theme } = useUniwind();
  const foreground = String(useCSSVariable("--openbot-text-primary"));
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const queryScope = useQueryScope();
  const server = useMobileWorkspaceSelector((workspace) => workspace.servers.find((item) => item.id === serverId));
  const agents = useMobileWorkspaceSelector((workspace) => workspace.agents);
  const { loadCompactRoutineCalendar } = useMobileWorkspaceActions();
  const { channels } = useChannels(serverId);
  const online = server?.state === "online";
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [now, setNow] = useState(() => new Date());
  const today = calendarDayOf(now, timeZone);
  const [view, setView] = useState<CalendarView>("week");
  const [anchor, setAnchor] = useState(today);
  const [start, setStart] = useState(() => calendarWeekStart(today, SCHEDULE_WEEK_STARTS_ON));
  const shownDays = calendarDays(start, DAY_STRIP_LENGTH);
  const lastDay = shownDays.at(-1) ?? start;
  const days = view === "week" ? shownDays : [anchor];

  const firstWeek = calendarWeekStart(start, SCHEDULE_WEEK_STARTS_ON);
  const lastWeek = calendarWeekStart(lastDay, SCHEDULE_WEEK_STARTS_ON);
  const neededWeeks = firstWeek === lastWeek ? [firstWeek] : [firstWeek, lastWeek];
  const showUpcoming = view === "day" && anchor === today;
  const needed = useQueries({
    queries: neededWeeks.map((weekStart) => ({
      ...scheduleWeekQuery(queryScope, serverId, weekStart, loadCompactRoutineCalendar),
      enabled: online,
    })),
  });
  const neededData = needed.flatMap((week) => (week.data ? [week.data] : []));
  const ready = neededData.length === needed.length;
  const failed = needed.some((week) => week.isError);
  useEffect(() => {
    if (!ready) return;
    routinePerfMarks.routines("shown");
    routinePerfMarks.routines("complete");
  }, [ready]);
  useEffect(() => {
    if (failed) routinePerfMarks.routines("failed");
  }, [failed]);

  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(clock);
  }, []);

  const entriesByDay = new Map<CalendarDay, Entry[]>();
  const countByDay = new Map<CalendarDay, number>();
  neededWeeks.forEach((weekStart, index) => {
    const data = needed[index]?.data;
    if (!data) return;
    for (const [day, list] of weekEntries(data, weekStart, timeZone)) {
      entriesByDay.set(day, list);
      countByDay.set(day, list.length);
    }
    for (const item of data.days ?? []) countByDay.set(item.day, item.count);
  });
  const preview = entriesByDay.get(anchor) ?? [];
  const paged = view === "day" && (countByDay.get(anchor) ?? 0) > preview.length;
  const dayRange = scheduleRange(anchor, 1);
  const detail = useInfiniteQuery({
    queryKey: [
      ...queryKeys.serverRoutines(queryScope, serverId, dayRange.from, dayRange.to),
      "day",
      paged ? timeZone : null,
    ],
    enabled: paged && online && ready,
    initialPageParam: "",
    queryFn: ({ pageParam }) => loadCompactRoutineCalendar(dayRange, serverId, { cursor: pageParam }),
    getNextPageParam: (page) => page.next ?? undefined,
    retry: false,
    staleTime: ({ state }) =>
      (state.data?.pages.length ?? 0) > 1 || (state.fetchStatus === "fetching" && state.fetchMeta?.fetchMore)
        ? "static"
        : 60_000,
    gcTime: 0,
  });
  const loadedDay = useMemo(
    () =>
      detail.data?.pages.flatMap(
        (page) => weekEntries(page, calendarWeekStart(anchor, SCHEDULE_WEEK_STARTS_ON), timeZone).get(anchor) ?? [],
      ),
    [detail.data, anchor, timeZone],
  );
  const dayEntries = paged ? (loadedDay ?? preview) : preview;
  const showDay = view === "day" && ready && !failed;
  const more = paged && detail.hasNextPage;
  const offlineDay = showDay && paged && !online && (!loadedDay || more);
  const showNextRuns = showDay && showUpcoming && (!paged || (!more && detail.isSuccess));
  const upcoming = upcomingEntries(entriesByDay, today, now.getTime());
  const nextWeek = addCalendarDays(lastWeek, 7);
  const followingWeeks =
    showNextRuns &&
    upcoming.length < UPCOMING_LIMIT &&
    neededData.some((data) => (data.total ?? data.routines.length) > 0)
      ? [{ ...scheduleWeekQuery(queryScope, serverId, nextWeek, loadCompactRoutineCalendar), enabled: online }]
      : [];
  const [following] = useQueries({ queries: followingWeeks });
  if (following?.data) {
    const later = upcomingEntries(weekEntries(following.data, nextWeek, timeZone), today, now.getTime());
    upcoming.push(...later.slice(0, UPCOMING_LIMIT - upcoming.length));
  }

  const serverAgents = new Map(agents.filter((agent) => agent.serverId === serverId).map((agent) => [agent.id, agent]));
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  const ownerOf = (routine: RoutineCalendarRoutine) => {
    const channel = routine.owner.kind === "channel" ? channelById.get(routine.owner.channelId) : undefined;
    const agentIds =
      routine.owner.kind === "agent"
        ? [routine.owner.agentId]
        : (channel?.members.map((member) => member.agentId) ?? []);
    const runAgents = agentIds.flatMap((id) => serverAgents.get(id) ?? []);
    return { agents: runAgents, name: routine.owner.kind === "agent" ? runAgents[0]?.name : channel?.name };
  };

  const dayText = (day: CalendarDay, options: Intl.DateTimeFormatOptions) =>
    format.date(calendarDayDate(day), { ...options, timeZone: "UTC" });
  const longDay = (day: CalendarDay) => dayText(day, { weekday: "long", month: "long", day: "numeric" });
  const dayTitle = (day: CalendarDay) =>
    day === today ? t("mobile.server.routines.todayTitle", { day: longDay(day) }) : longDay(day);
  const timeText = (at: number) => format.date(new Date(at), { hour: "numeric", minute: "2-digit", timeZone });
  const upcomingWhen = (entry: Entry) => {
    const time = timeText(entry.at);
    if (entry.day === today) return t("mobile.server.routines.todayAt", { time });
    if (entry.day === addCalendarDays(today, 1)) return t("mobile.server.routines.tomorrowAt", { time });
    return t("mobile.server.routines.dayAt", {
      day: dayText(entry.day, { weekday: "short", month: "short", day: "numeric" }),
      time,
    });
  };
  const rangeLabel = t("mobile.server.routines.range", {
    start: dayText(start, { month: "short", day: "numeric" }),
    end: dayText(lastDay, { month: "short", day: "numeric", year: "numeric" }),
  });

  function openRoutine(routine: RoutineCalendarRoutine) {
    if (routine.owner.kind === "agent")
      router.push({
        pathname: "/server-routines/agent-routine",
        params: { agentId: routine.owner.agentId, serverId, recordId: routine.id },
      });
    else
      router.push({
        pathname: "/server-routines/channel-routine",
        params: { channelId: routine.owner.channelId, serverId, recordId: routine.id },
      });
  }

  function selectDay(day: CalendarDay, nextView: CalendarView = view) {
    void haptics.selection();
    setAnchor(day);
    setView(nextView);
  }

  function moveStart(next: CalendarDay) {
    const shift = Math.round((Date.parse(next) - Date.parse(start)) / DAY);
    setStart(next);
    setAnchor((day) => addCalendarDays(day, shift));
  }

  function showToday() {
    setAnchor(today);
    if (!shownDays.includes(today)) setStart(calendarWeekStart(today, SCHEDULE_WEEK_STARTS_ON));
  }

  const renderEntry = (entry: Entry, when: string) => {
    const status = t(STATUS_LABEL[entry.status]);
    const owner = ownerOf(entry.routine);
    return (
      <SettingsRow
        key={entry.historyId ?? scheduledRunId(entry.routine.id, entry.at)}
        leading={<StatusMark status={entry.status} />}
        trailing={owner.agents.length > 0 ? <AgentStack agents={owner.agents} serverId={serverId} /> : undefined}
        supportingText={
          owner.name
            ? t("mobile.server.routines.entryMeta", { when, owner: owner.name, status })
            : t("mobile.server.routines.entryMetaShort", { when, status })
        }
        onPress={() => openRoutine(entry.routine)}
      >
        <Typography.Paragraph numberOfLines={1}>{entry.routine.name}</Typography.Paragraph>
      </SettingsRow>
    );
  };

  const emptyRow = (key: MobileTextKey) => (
    <SettingsRow>
      <Typography.Paragraph className="text-grouped-secondary">{t(key)}</Typography.Paragraph>
    </SettingsRow>
  );

  const header = isAndroid ? (
    <Stack.Screen
      options={{
        headerRight: () => (
          <MenuView
            colorScheme={theme === "dark" ? "dark" : "light"}
            actions={[
              {
                id: "today",
                title: t("mobile.server.routines.today"),
                attributes: { disabled: days.includes(today) },
              },
              { id: "day", title: t("mobile.server.routines.viewDay"), state: view === "day" ? "on" : "off" },
              { id: "week", title: t("mobile.server.routines.viewWeek"), state: view === "week" ? "on" : "off" },
            ]}
            onPressAction={({ nativeEvent }) => {
              if (nativeEvent.event === "today") showToday();
              if (nativeEvent.event === "day") selectDay(anchor, "day");
              if (nativeEvent.event === "week") selectDay(anchor, "week");
            }}
          >
            <View
              accessible
              accessibilityRole="button"
              accessibilityLabel={t("mobile.server.routines.view")}
              className="min-h-11 flex-row items-center gap-1 px-2"
            >
              <Typography.Paragraph>
                {t(view === "week" ? "mobile.server.routines.viewWeek" : "mobile.server.routines.viewDay")}
              </Typography.Paragraph>
              <ChevronDown color={foreground} size={18} />
            </View>
          </MenuView>
        ),
      }}
    />
  ) : (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu
        accessibilityLabel={t("mobile.server.routines.view")}
        title={t("mobile.server.routines.view")}
      >
        <Stack.Toolbar.Label>
          {t(view === "week" ? "mobile.server.routines.viewWeek" : "mobile.server.routines.viewDay")}
        </Stack.Toolbar.Label>
        <Stack.Toolbar.MenuAction icon="calendar.badge.clock" disabled={days.includes(today)} onPress={showToday}>
          {t("mobile.server.routines.today")}
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction
          icon="calendar.day.timeline.left"
          isOn={view === "day"}
          onPress={() => selectDay(anchor, "day")}
        >
          {t("mobile.server.routines.viewDay")}
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction icon="calendar" isOn={view === "week"} onPress={() => selectDay(anchor, "week")}>
          {t("mobile.server.routines.viewWeek")}
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );

  const title = t("mobile.app.route.schedule");
  if (!server)
    return (
      <LargeTitleScrollView title={title} contentContainerClassName={PAGE_CONTENT}>
        <SettingsNote>{t("mobile.server.unavailable")}</SettingsNote>
      </LargeTitleScrollView>
    );

  return (
    <>
      {header}
      <LargeTitleScrollView
        title={title}
        renderScroll={(scrollProps, largeTitle) => (
          <Animated.FlatList
            {...scrollProps}
            key={view === "day" ? anchor : "week"}
            data={showDay ? dayEntries : []}
            initialNumToRender={10}
            maxToRenderPerBatch={8}
            windowSize={5}
            keyExtractor={(entry) => entry.historyId ?? scheduledRunId(entry.routine.id, entry.at)}
            renderItem={({ item, index }) => (
              <View
                className={`mx-4 overflow-hidden bg-grouped ${index === 0 ? "rounded-t-grouped" : ""} ${index === dayEntries.length - 1 ? "rounded-b-grouped" : ""}`}
              >
                {index > 0 ? <View className="ml-4 h-px bg-grouped-border" /> : null}
                {renderEntry(item, timeText(item.at))}
              </View>
            )}
            onEndReachedThreshold={1}
            onEndReached={() => {
              if (more && !detail.isFetching && !detail.isError && online) void detail.fetchNextPage();
            }}
            ListHeaderComponent={
              <>
                {largeTitle}
                <View className={PAGE_CONTENT}>
                  <View className="gap-2">
                    <Typography.Paragraph
                      weight="medium"
                      align="center"
                      accessibilityRole="adjustable"
                      accessibilityLiveRegion="polite"
                      accessibilityActions={[
                        { name: "decrement", label: t("mobile.server.routines.previousWeek") },
                        { name: "increment", label: t("mobile.server.routines.nextWeek") },
                      ]}
                      onAccessibilityAction={(event) =>
                        moveStart(addCalendarDays(start, event.nativeEvent.actionName === "increment" ? 7 : -7))
                      }
                    >
                      {rangeLabel}
                    </Typography.Paragraph>
                    <DayStrip
                      start={start}
                      today={today}
                      selected={view === "day" ? anchor : null}
                      counts={countByDay}
                      weekdayText={(day) => dayText(day, { weekday: "narrow" })}
                      dayNumberText={(day) => dayText(day, { day: "numeric" })}
                      dayLabel={(day, count) => t("mobile.server.routines.dayLabel", { day: longDay(day), count })}
                      onSelectDay={(day) => selectDay(day, "day")}
                      onStartChange={moveStart}
                    />
                  </View>

                  {!online && !ready ? (
                    <ServerUnavailableView
                      serverId={server.id}
                      cause="offline"
                      message={t("mobile.server.routines.offline")}
                    />
                  ) : needed.some((week) => week.isError) ? (
                    <View className="px-4">
                      <RetryLine
                        message={t("mobile.server.routines.loadFailed")}
                        retrying={needed.some((week) => week.isFetching)}
                        onRetry={() => {
                          for (const week of needed) if (week.isError) void week.refetch();
                        }}
                      />
                    </View>
                  ) : !ready ? (
                    <SettingsNote>{t("mobile.server.routines.loading")}</SettingsNote>
                  ) : neededData.every((data) => (data.total ?? data.routines.length) === 0) ? (
                    <SettingsNote>{t("mobile.server.routines.empty")}</SettingsNote>
                  ) : view === "week" ? (
                    shownDays.map((day) => {
                      const shown = entriesByDay.get(day) ?? [];
                      const count = countByDay.get(day) ?? 0;
                      const hidden = count - WEEK_PREVIEW_SIZE;
                      return (
                        <SettingsSection key={day} title={dayTitle(day)}>
                          {shown.length > 0
                            ? shown.slice(0, WEEK_PREVIEW_SIZE).map((entry) => renderEntry(entry, timeText(entry.at)))
                            : emptyRow("mobile.server.routines.dayEmpty")}
                          {hidden > 0 ? (
                            <SettingsRow
                              accessibilityLabel={t("mobile.server.routines.showAll", {
                                count,
                                day: longDay(day),
                              })}
                              onPress={() => selectDay(day, "day")}
                            >
                              <Typography.Paragraph className="text-accent-text">
                                {t("mobile.server.routines.more", { count: hidden })}
                              </Typography.Paragraph>
                            </SettingsRow>
                          ) : null}
                        </SettingsSection>
                      );
                    })
                  ) : dayEntries.length ? (
                    <Typography type="body-xs" className="px-4 pb-2 text-grouped-secondary">
                      {dayTitle(anchor)}
                    </Typography>
                  ) : paged && detail.isPending && online ? (
                    <SettingsNote>{t("mobile.server.routines.loading")}</SettingsNote>
                  ) : offlineDay || (paged && detail.isError) ? null : (
                    <SettingsSection title={dayTitle(anchor)}>
                      {emptyRow("mobile.server.routines.dayEmpty")}
                    </SettingsSection>
                  )}
                </View>
              </>
            }
            ListFooterComponent={
              <View className="gap-7 px-4 pt-7">
                {offlineDay ? (
                  <ServerUnavailableView
                    serverId={server.id}
                    cause="offline"
                    message={t("mobile.server.routines.offline")}
                  />
                ) : paged && detail.isError ? (
                  <RetryLine
                    message={t("mobile.server.routines.loadFailed")}
                    retrying={detail.isFetching}
                    onRetry={() => void (detail.isFetchNextPageError ? detail.fetchNextPage() : detail.refetch())}
                  />
                ) : null}
                {paged && online && detail.isFetchingNextPage ? (
                  <SettingsNote>{t("mobile.server.routines.loading")}</SettingsNote>
                ) : null}
                {showNextRuns ? (
                  <SettingsSection title={t("mobile.server.routines.upcoming")}>
                    {upcoming.length > 0
                      ? upcoming.map((entry) => renderEntry(entry, upcomingWhen(entry)))
                      : following?.isFetching
                        ? emptyRow("mobile.server.routines.loading")
                        : following?.isError
                          ? null
                          : emptyRow("mobile.server.routines.upcomingEmpty")}
                    {following?.isError ? (
                      <RetryLine
                        message={t("mobile.server.routines.loadFailed")}
                        retrying={following.isFetching}
                        onRetry={() => void following.refetch()}
                      />
                    ) : null}
                  </SettingsSection>
                ) : null}
                <Typography.Paragraph type="body-xs" className="px-4 text-grouped-secondary">
                  {t("mobile.server.routines.timeZone", { zone: timeZone.replaceAll("_", " ") })}
                </Typography.Paragraph>
              </View>
            }
          />
        )}
      />
    </>
  );
}

function AgentStack({ agents, serverId }: { agents: MobileAgent[]; serverId: string }) {
  const shown = agents.slice(0, AVATAR_LIMIT);
  const hidden = agents.length - shown.length;
  return (
    <View className="flex-row items-center" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((agent, index) => (
        <View key={agent.id} style={{ marginLeft: index === 0 ? 0 : -AVATAR_SIZE / 3 }}>
          <BloubAvatar
            agentId={agent.id}
            serverId={serverId}
            hue={agent.avatarHue}
            color={agent.avatarColor}
            seed={agent.avatarSeed}
            size={AVATAR_SIZE}
            animateIdle={false}
          />
        </View>
      ))}
      {hidden > 0 ? (
        <Typography type="body-xs" className="ml-1 text-grouped-secondary">
          +{hidden}
        </Typography>
      ) : null}
    </View>
  );
}

function StatusMark({ status }: { status: RunStatus }) {
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const accent = String(useCSSVariable("--openbot-accent-text"));
  const success = String(useCSSVariable("--openbot-success-text"));
  const danger = String(useCSSVariable("--openbot-danger-text"));
  return (
    <View className="size-4 items-center justify-center">
      {status === "paused" ? (
        <CirclePause color={muted} size={16} />
      ) : status === "failed" ? (
        <X color={danger} size={16} />
      ) : status === "completed" ? (
        <Check color={success} size={16} />
      ) : (
        <View className="size-2 rounded-full" style={{ backgroundColor: accent }} />
      )}
    </View>
  );
}
