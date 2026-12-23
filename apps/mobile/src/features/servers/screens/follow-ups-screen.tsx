import { FOLLOW_UP_TOPICS } from "@openbot/contracts/follow-up-preferences";
import { FOLLOW_UP_LIMITS } from "@openbot/contracts/team-protocol/follow-ups-v1";
import {
  type FollowUpGroup,
  followUpCoverage,
  followUpDateFormat,
  followUpDescription,
  followUpOverview,
  followUpScope,
  followUpSummary,
  followUpTopics,
  followUpViews,
  issueLabel,
  topicDescription,
  topicLabel,
  unavailableReason,
  viewLabel,
  withFollowUpTopic,
} from "@openbot/team-client/follow-ups";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { type ComponentType, type ReactNode, useState } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { RoutineActiveSwitch } from "@/features/agents/components/routine-active-switch";
import {
  AlertHours,
  AssistanceSettingsPage,
  PrimaryAgentList,
  primaryAgentSummary,
  Suggestions,
} from "@/features/servers/components/assistance";
import { FollowUpEntries } from "@/features/servers/components/follow-up-entries";
import { FollowUpEditor, FollowUpSettings, FollowUpSourceList } from "@/features/servers/components/follow-up-forms";
import { ProactivityArt, TopicArt } from "@/features/servers/components/proactivity-art";
import { type ProactivityTab, ProactivityTabs } from "@/features/servers/components/proactivity-tabs";
import { ServerAvatar } from "@/features/servers/components/server-avatar";
import { ServerLoadFailedView } from "@/features/servers/components/server-load-failed-view";
import { ServerUnavailableView } from "@/features/servers/components/server-unavailable-view";
import {
  type FollowUpsScreenState,
  type PersonalFollowUps,
  useFollowUpActions,
  useFollowUpSelection,
  useFollowUps,
  usePersonalFollowUps,
} from "@/features/servers/model/use-follow-ups";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { SettingsPicker } from "@/features/settings/components/settings-controls";
import { SaveError } from "@/shared/components/save-error";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { InlineAction } from "@/shared/components/states/state-views";
import { useText } from "@/shared/lib/text";

const SEARCHABLE_SERVERS = 6;

function FollowUpPage({ Page }: { Page: ComponentType<FollowUpsScreenState> }) {
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const state = useFollowUps(serverId);
  const { t } = useText();
  const { query } = state;
  if (!state.supported || !state.online)
    return (
      <SettingsContent>
        <ServerUnavailableView serverId={serverId} cause={!state.online ? "offline" : "update"} />
      </SettingsContent>
    );
  if (query.isError || !query.data)
    return (
      <SettingsContent>
        {query.isError ? (
          <ServerLoadFailedView
            title={t("error.agent.followUpsRead")}
            error={query.error}
            retrying={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <SettingsNote>{t("common.loading")}</SettingsNote>
        )}
      </SettingsContent>
    );
  return <Page key={serverId} {...state} snapshot={query.data} />;
}

export function PrimaryAgentScreen() {
  const { serverId } = useLocalSearchParams<{ serverId?: string }>();
  return serverId ? <FollowUpPage Page={AssistanceSettingsPage} /> : <PrimaryAgentList />;
}

export function FollowUpSourcesScreen() {
  return <FollowUpPage Page={FollowUpSettings} />;
}

export function EditFollowUpScreen() {
  return <FollowUpPage Page={FollowUpEditor} />;
}

export function FollowUpsScreen() {
  const { serverId = "" } = useLocalSearchParams<{ serverId?: string }>();
  return <Proactivity key={serverId} serverId={serverId} />;
}

function Proactivity({ serverId }: { serverId: string }) {
  const { t } = useText();
  const state = usePersonalFollowUps();
  const [tab, setTab] = useState<ProactivityTab>(serverId ? "list" : "topics");
  const { preferences, pending, failure, save } = state;
  return (
    <SettingsContent>
      <SettingsSection failure={failure}>
        <SettingsRow
          leading={<ProactivityArt size={40} />}
          supportingText={t(followUpDescription(preferences))}
          trailing={
            <RoutineActiveSwitch
              label={t("followUps.title")}
              value={preferences.enabled}
              disabled={pending}
              onValueChange={(enabled) => void save({ ...preferences, enabled })}
            />
          }
        >
          <Typography.Paragraph>{t("followUps.title")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
      <ProactivityTabs value={tab} onChange={setTab} />
      {tab === "topics" ? <TopicsTab state={state} /> : null}
      {tab === "list" ? <FollowUpsTab state={state} serverId={serverId} /> : null}
      {tab === "alerts" ? <AlertHours state={state} /> : null}
      {tab === "sources" ? <FollowUpSourceList state={state} /> : null}
    </SettingsContent>
  );
}

function TopicsTab({ state }: { state: PersonalFollowUps }) {
  const { t, format } = useText();
  const { preferences, pending, save, groups } = state;
  const servers = useFollowUpSelection();
  const syncError = servers.find((server) => server.syncFailed);
  const primary = groups.filter((group) => group.online && group.hasAssistance);
  const onlyServer = primary.length === 1 ? primary[0] : undefined;
  return (
    <>
      <SettingsSection footer={t("followUps.howReviews")}>
        {FOLLOW_UP_TOPICS.map((topic) => (
          <SettingsRow
            key={topic}
            leading={<TopicArt topic={topic} />}
            supportingText={t(topicDescription[topic])}
            trailing={
              <RoutineActiveSwitch
                label={t(topicLabel[topic])}
                value={preferences.enabled && preferences.topics.includes(topic)}
                disabled={pending}
                onValueChange={(checked) => void save(withFollowUpTopic(preferences, topic, checked))}
              />
            }
          >
            <Typography.Paragraph>{t(topicLabel[topic])}</Typography.Paragraph>
          </SettingsRow>
        ))}
      </SettingsSection>
      <SettingsSection>
        {syncError ? (
          <SettingsRow
            onPress={syncError.retry}
            value={t("common.retry")}
            disclosure={false}
            supportingText={t("error.agent.followUpsChange")}
          >
            <Typography.Paragraph>{syncError.name}</Typography.Paragraph>
          </SettingsRow>
        ) : null}
        <SettingsRow
          value={followUpCoverage(servers, t, format) ?? undefined}
          onPress={() => router.push("/settings/proactivity-servers")}
        >
          <Typography.Paragraph>{t("mobile.server.drawer.title")}</Typography.Paragraph>
        </SettingsRow>
        {primary.length ? (
          <SettingsRow
            value={primaryAgentSummary(primary, t, format)}
            onPress={() =>
              router.push({
                pathname: "/settings/proactivity-primary",
                params: onlyServer ? { serverId: onlyServer.id } : {},
              })
            }
          >
            <Typography.Paragraph>{t("followUps.primary")}</Typography.Paragraph>
          </SettingsRow>
        ) : null}
      </SettingsSection>
    </>
  );
}

export function FollowUpServersScreen() {
  const { t } = useText();
  const { pending, failure, include } = useFollowUpActions();
  const servers = useFollowUpSelection();
  const [search, setSearch] = useState("");
  const searchable = servers.length > SEARCHABLE_SERVERS;
  const term = searchable ? search.trim().toLocaleLowerCase() : "";
  const matches = term ? servers.filter((entry) => entry.name.toLocaleLowerCase().includes(term)) : servers;
  return (
    <SettingsContent>
      {searchable ? (
        <SheetFormField
          label={t("common.search")}
          hideLabel
          placeholder={t("common.search")}
          value={search}
          onChangeText={setSearch}
        />
      ) : null}
      {matches.length ? (
        <SettingsSection failure={failure} footer={t("followUps.personal")}>
          {matches.map(({ id, name, online, server, status, failed, syncFailed, retry, unavailable }) => {
            const avatar = <ServerAvatar server={server} size={28} showStatus={false} />;
            if (status)
              return (
                <SettingsRow
                  key={id}
                  leading={avatar}
                  trailing={
                    <RoutineActiveSwitch
                      label={name}
                      value={status.included}
                      disabled={pending}
                      onValueChange={(included) => void include(id, { revision: status.revision, included })}
                    />
                  }
                >
                  <Typography.Paragraph>{name}</Typography.Paragraph>
                </SettingsRow>
              );
            return (
              <SettingsRow
                key={id}
                leading={avatar}
                disclosure={false}
                value={t(failed ? "common.retry" : online ? "common.loading" : unavailableReason({ unavailable }))}
                {...(failed
                  ? {
                      onPress: retry,
                      supportingText: t(syncFailed ? "error.agent.followUpsChange" : "error.agent.followUpsRead"),
                    }
                  : {})}
              >
                <Typography.Paragraph>{name}</Typography.Paragraph>
              </SettingsRow>
            );
          })}
        </SettingsSection>
      ) : (
        <SettingsNote>{t("common.noMatches")}</SettingsNote>
      )}
    </SettingsContent>
  );
}

function FollowUpsTab({ state, serverId }: { state: PersonalFollowUps; serverId: string }) {
  const { t, format } = useText();
  const { groups, preferences } = state;
  const [scope, setScope] = useState(serverId);
  const showing = followUpScope(groups, scope);
  const scopedName = scope ? showing[0]?.name : undefined;
  const topics = followUpTopics(showing, preferences);
  const today = followUpOverview(showing, "today");
  const summary = followUpSummary(showing);
  const views = scope ? today.views.filter((view) => view !== "today") : topics.views;
  const suggestionsSettled = showing.every(
    (server) => !server.assistance?.offers.length && (!server.hasAssistance || server.assistance),
  );
  const nothingOpen = scope
    ? preferences.enabled && summary.active > 0
    : !topics.count && !topics.views.includes("following");
  const allServers = (
    <SettingsRow disclosure={false} onPress={() => setScope("")}>
      <Typography.Paragraph>{t("followUps.allServers")}</Typography.Paragraph>
    </SettingsRow>
  );
  if (scope && !showing.length)
    return (
      <>
        <SettingsNote>{t("error.agent.followUpsRead")}</SettingsNote>
        <SettingsSection>{allServers}</SettingsSection>
      </>
    );
  return (
    <>
      <Suggestions groups={showing} state={state} />
      <ServerNotes groups={showing} retry={state.retry} />
      <FollowUpEntries
        key={scope}
        rows={scope ? today.rows : Object.values(topics.previews)}
        groups={showing}
        view="today"
        title={scopedName ? `${scopedName} · ${t(today.title)}` : undefined}
        state={state}
        empty={
          !summary.incomplete && !stillChecking(summary) && suggestionsSettled && nothingOpen ? (
            <EmptyFollowUps
              title={t(scope ? "followUps.clear" : "followUps.empty")}
              description={t(followUpDescription(preferences))}
            />
          ) : null
        }
      />
      {views.length || (scope && groups.length > 1) ? (
        <SettingsSection>
          {views.map((view) => (
            <SettingsRow
              key={view}
              value={view === "following" && topics.count ? format.number(topics.count) : undefined}
              onPress={() =>
                router.push({
                  pathname: "/settings/proactivity-list",
                  params: scope ? { view, serverId: scope } : { view },
                })
              }
            >
              <Typography.Paragraph>{t(viewLabel[view])}</Typography.Paragraph>
            </SettingsRow>
          ))}
          {scope && groups.length > 1 ? allServers : null}
        </SettingsSection>
      ) : null}
    </>
  );
}

function stillChecking({ loading, reviewing, pending }: ReturnType<typeof followUpSummary>) {
  return loading || reviewing || pending > 0;
}

function EmptyFollowUps({ title, description }: { title: string; description: string }) {
  return (
    <View className="items-center gap-2 px-6 py-4">
      <ProactivityArt size={88} />
      <Typography.Paragraph weight="semibold" align="center">
        {title}
      </Typography.Paragraph>
      <Typography.Paragraph type="body-sm" align="center" className="text-grouped-secondary">
        {description}
      </Typography.Paragraph>
    </View>
  );
}

function ServerNotes({ groups, retry }: { groups: readonly FollowUpGroup[]; retry: () => void }) {
  const { t, format } = useText();
  const summary = followUpSummary(groups);
  const notes: ReactNode[] = groups.map((server) => {
    const { snapshot } = server;
    if (!server.online)
      return (
        <SettingsNote key={server.id}>
          {server.name} · {t(unavailableReason(server))}
        </SettingsNote>
      );
    if (server.failed)
      return (
        <SettingsSection key={server.id} title={server.name}>
          <SettingsRow onPress={retry} disclosure={false} supportingText={t("error.agent.followUpsRead")}>
            <Typography.Paragraph>{t("common.retry")}</Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      );
    if (!snapshot) return null;
    const issue =
      !snapshot.included && (groups.length === 1 || !summary.active)
        ? t("followUps.off")
        : snapshot.settings.enabled && snapshot.issue
          ? t(issueLabel[snapshot.issue])
          : snapshot.items.filter((item) => item.state === "open").length >= FOLLOW_UP_LIMITS.items
            ? t("followUps.full")
            : null;
    return issue ? (
      <SettingsNote key={server.id}>
        {server.name} · {issue}
      </SettingsNote>
    ) : null;
  });
  const progress = summary.reviewing
    ? t("followUps.reviewing")
    : summary.loading
      ? t("common.loading")
      : summary.pending
        ? t("followUps.pending", { total: format.number(summary.pending) })
        : null;
  return (
    <>
      {notes}
      {progress ? <SettingsNote>{progress}</SettingsNote> : null}
    </>
  );
}

export function FollowUpListScreen() {
  const { t } = useText();
  const { theme } = useUniwind();
  const params = useLocalSearchParams<{ view?: string; serverId?: string }>();
  const view = followUpViews.find((entry) => entry === params.view) ?? "following";
  const state = usePersonalFollowUps();
  const { groups, pending, failure, preferences } = state;
  const [picked, setPicked] = useState(params.serverId ?? "");
  const scope = groups.some((server) => server.id === picked) ? picked : "";
  const showing = followUpScope(groups, scope);
  const { rows, title, hasContent } = followUpOverview(showing, view);
  const summary = followUpSummary(showing);
  const clearToday = preferences.enabled && summary.active > 0 && !summary.incomplete;
  const showEmpty =
    view !== "history" && !hasContent && !stillChecking(summary) && (view === "following" || clearToday);
  return (
    <SettingsContent>
      <Stack.Screen options={{ title: t(title) }} />
      <SaveError failure={failure} className="px-4" />
      {groups.length > 1 ? (
        <View className="px-4">
          <SettingsPicker
            fullWidth
            value={scope}
            label={t("followUps.allServers")}
            dark={theme === "dark"}
            enabled={!pending}
            options={[
              { value: "", label: t("followUps.allServers") },
              ...groups.map((server) => ({ value: server.id, label: server.name })),
            ]}
            onChange={setPicked}
          />
        </View>
      ) : null}
      <ServerNotes groups={showing} retry={state.retry} />
      <FollowUpEntries
        key={scope}
        rows={rows}
        groups={showing}
        view={view}
        state={state}
        empty={
          showEmpty ? <SettingsNote>{t(view === "today" ? "followUps.clear" : "followUps.empty")}</SettingsNote> : null
        }
      />
      {view === "following" ? <WatchedPullRequests groups={showing} state={state} /> : null}
      {view === "history" && !summary.loading ? <SettingsNote>{t("followUps.emptyHistory")}</SettingsNote> : null}
    </SettingsContent>
  );
}

function WatchedPullRequests({ groups, state }: { groups: readonly FollowUpGroup[]; state: PersonalFollowUps }) {
  const { t, format } = useText();
  const { change, pending, preferences } = state;
  const date = (at: string) => format.date(new Date(at), followUpDateFormat(at, preferences.timezone));
  return groups.map(({ id, name, online, failed, snapshot }) => {
    if (!online || failed || !snapshot || !(snapshot.watches.length || snapshot.unwatched.length)) return null;
    return (
      <SettingsSection key={id} title={`${name} · ${t("followUps.github")}`}>
        {snapshot.watches.map(({ repo, number, nextCheck }) => (
          <SettingsRow
            key={JSON.stringify([repo, number])}
            supportingText={t("followUps.next", { time: date(nextCheck) })}
            trailing={
              <InlineAction
                label={t("followUps.dismiss")}
                disabled={pending}
                onPress={() => void change(id, { kind: "unwatch", repo, number })}
              />
            }
          >
            <Typography.Paragraph>
              {repo}#{number}
            </Typography.Paragraph>
          </SettingsRow>
        ))}
        {snapshot.unwatched.map(({ repo, number }) => (
          <SettingsRow
            key={JSON.stringify(["unwatched", repo, number])}
            trailing={
              <InlineAction
                label={t("followUps.watchAgain")}
                disabled={pending}
                onPress={() => void change(id, { kind: "watch", repo, number })}
              />
            }
          >
            <Typography.Paragraph>
              {repo}#{number}
            </Typography.Paragraph>
          </SettingsRow>
        ))}
      </SettingsSection>
    );
  });
}
