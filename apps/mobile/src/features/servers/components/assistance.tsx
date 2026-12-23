import {
  type AssistanceChange,
  type AssistanceOffer,
  type AssistanceSettings,
  type AssistanceSnapshot,
  CONTACT_FREQUENCIES,
  type ContactFrequency,
} from "@openbot/contracts/team-protocol/proactive-assistance-v1";
import {
  type AssistanceDraft,
  alertHours,
  assistanceCosts,
  assistanceDraft,
  assistanceLimit,
  assistanceReport,
  assistanceStatus,
  assistanceUpdate,
  editedAssistance,
  type FollowUpGroup,
  followUpDateFormat,
  formatAlertHour,
  frequencyLabel,
  offerLabel,
  primarySelection,
  unavailableReason,
} from "@openbot/team-client/follow-ups";
import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { EditableDraft, FollowUpEvidence } from "@/features/servers/components/follow-up-draft";
import { FollowUpToggle, ReloadSettings, useFinish } from "@/features/servers/components/follow-up-forms";
import { MenuButton } from "@/features/servers/components/menu-button";
import { ProactivityArt } from "@/features/servers/components/proactivity-art";
import { ServerAvatar } from "@/features/servers/components/server-avatar";
import { ServerLoadFailedView } from "@/features/servers/components/server-load-failed-view";
import { ServerUnavailableView } from "@/features/servers/components/server-unavailable-view";
import {
  type FollowUpsScreenState,
  type PersonalFollowUps,
  useAgentAssistance,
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
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { RetryLine } from "@/shared/components/states/state-views";
import { type MobileText, useText } from "@/shared/lib/text";

type Page = FollowUpsScreenState & { data: AssistanceSnapshot };

export function AlertHours({ state }: { state: PersonalFollowUps }) {
  const { t, format } = useText();
  const { theme } = useUniwind();
  const { preferences, pending, save } = state;
  return (
    <SettingsSection footer={preferences.alerts ? preferences.timezone : t("followUps.silent")}>
      <FollowUpToggle
        label={t("followUps.alerts")}
        disabled={pending}
        value={preferences.alerts}
        onChange={(alerts) => void save({ ...preferences, alerts })}
      />
      {preferences.alerts
        ? (["startHour", "endHour"] as const).map((field) => {
            const label = t(field === "startHour" ? "followUps.contactFrom" : "followUps.contactTo");
            const hours = alertHours.filter((hour) =>
              field === "startHour" ? hour < preferences.endHour : hour > preferences.startHour,
            );
            return (
              <SettingsRow
                key={field}
                trailing={
                  <SettingsPicker
                    label={label}
                    value={preferences[field]}
                    dark={theme === "dark"}
                    enabled={!pending}
                    options={hours.map((value) => ({ value, label: formatAlertHour(value, format) }))}
                    onChange={(value: number) => void save({ ...preferences, [field]: value })}
                  />
                }
              >
                <Typography.Paragraph>{label}</Typography.Paragraph>
              </SettingsRow>
            );
          })
        : null}
    </SettingsSection>
  );
}

function primaryAgentName({ assistance, snapshot }: FollowUpGroup) {
  const agentId = assistance?.settings.agentId;
  if (!agentId) return null;
  const agent = snapshot?.agents.find((entry) => entry.id === agentId);
  return agent?.name ?? assistance.choices.find((entry) => entry.agentId === agentId)?.model ?? null;
}

export function primaryAgentSummary(
  groups: readonly FollowUpGroup[],
  t: MobileText["t"],
  format: MobileText["format"],
) {
  if (groups.some((group) => !group.assistance)) return undefined;
  const chosen = groups.filter((group) => group.assistance?.settings.agentId);
  if (!chosen.length) return t("followUps.off");
  const name = chosen.length === 1 && chosen[0] ? primaryAgentName(chosen[0]) : null;
  return (
    name ?? t("followUps.serverCount", { included: format.number(chosen.length), total: format.number(groups.length) })
  );
}

export function PrimaryAgentList() {
  const { t } = useText();
  const { groups } = usePersonalFollowUps();
  return (
    <SettingsContent>
      <SettingsSection footer={t("followUps.primaryInfo")}>
        {groups.map((group) => {
          const { id, name, server, online, hasAssistance, assistance } = group;
          const leading = <ServerAvatar server={server} size={28} showStatus={false} />;
          if (!online || !hasAssistance)
            return (
              <SettingsRow
                key={id}
                leading={leading}
                value={t(online ? "followUps.updateServer" : unavailableReason(group))}
                disclosure={false}
              >
                <Typography.Paragraph>{name}</Typography.Paragraph>
              </SettingsRow>
            );
          const chosen = assistance?.settings.agentId ? "followUps.agent" : "followUps.off";
          return (
            <SettingsRow
              key={id}
              leading={leading}
              value={assistance ? (primaryAgentName(group) ?? t(chosen)) : undefined}
              onPress={() => router.push({ pathname: "/settings/proactivity-primary", params: { serverId: id } })}
            >
              <Typography.Paragraph>{name}</Typography.Paragraph>
            </SettingsRow>
          );
        })}
      </SettingsSection>
    </SettingsContent>
  );
}

export function AssistanceSettingsPage(props: FollowUpsScreenState) {
  const { t } = useText();
  const { account } = useLocalSearchParams<{ account?: string }>();
  const { enabled, query } = useAgentAssistance(props.serverId);
  if (!enabled)
    return (
      <SettingsContent>
        <ServerUnavailableView serverId={props.serverId} cause="update" />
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
  if (account) {
    if (!query.data.account)
      return (
        <SettingsContent>
          <SettingsNote>{t("error.agent.followUpsStale")}</SettingsNote>
        </SettingsContent>
      );
    return <SharedLimit {...props} data={query.data} account={query.data.account} />;
  }
  return <PrimaryForm {...props} data={query.data} />;
}

function LimitField({
  value,
  set,
  disabled,
  shared,
}: {
  value: string;
  set: (value: string) => void;
  disabled: boolean;
  shared?: boolean;
}) {
  const { t } = useText();
  return (
    <SheetFormField
      label={t(shared ? "followUps.accountLimit" : "followUps.limit")}
      value={value}
      inputMode="numeric"
      editable={!disabled}
      onChangeText={set}
      {...(assistanceLimit(value) === undefined ? { error: t("followUps.invalidLimit") } : {})}
    />
  );
}

function SharedLimit({
  data,
  account,
  pending,
  assistance,
  failure,
  serverName,
}: Page & { account: NonNullable<AssistanceSnapshot["account"]> }) {
  const { t, format } = useText();
  const initial = () => ({
    revision: data.revision,
    accountRevision: account.revision,
    value: String(account.dailyLimitCents ?? ""),
  });
  const [edit, setEdit] = useState<{ base: ReturnType<typeof initial>; value: string } | null>(null);
  const base = edit?.base ?? initial();
  const value = edit?.value ?? base.value;
  const setValue = (next: string) => setEdit(next === base.value ? null : { base, value: next });
  const stale = data.revision !== base.revision || base.accountRevision !== account.revision;
  const limit = assistanceLimit(value);
  const dirty = !!edit;
  const finish = useFinish(dirty, pending);
  const save = () => {
    if (limit === undefined || stale) return;
    void assistance({
      kind: "account",
      dailyLimitCents: limit,
      revision: base.revision,
      accountRevision: base.accountRevision,
    }).then(finish);
  };
  return (
    <SettingsContent>
      <SheetSaveAction dirty={dirty} pending={pending} canSave={!stale && limit !== undefined} onSave={save} />
      {stale && !pending ? <ReloadSettings reload={() => setEdit(null)} /> : null}
      <SettingsNote>{serverName}</SettingsNote>
      <LimitField shared value={value} set={setValue} disabled={pending || stale} />
      <SettingsNote>{t("followUps.estimate")}</SettingsNote>
      <SettingsNote>{assistanceCosts(account, t, format).join("\n")}</SettingsNote>
      <SaveError failure={failure} />
    </SettingsContent>
  );
}

function PrimaryForm({ data, snapshot, agents, serverName, serverId, assistance, pending, failure, clear }: Page) {
  const { t, format } = useText();
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const [edit, setEdit] = useState<AssistanceDraft | null>(null);
  const [expanded, setExpanded] = useState(false);
  const initial = assistanceDraft(data);
  const draft = edit ?? initial;
  const setDraft = (next: AssistanceDraft) => setEdit(editedAssistance(data, next));
  const dirty = !!edit;
  const stale = draft.revision !== data.revision;
  const disabled = pending || stale;
  const finish = useFinish(dirty, pending);
  const update = (patch: Partial<AssistanceSettings>) =>
    setDraft({ ...draft, settings: { ...draft.settings, ...patch } });
  const settings = draft.settings;
  const choice = data.choices.find((entry) => entry.selection === settings.selection);
  const command = assistanceUpdate(data, draft);
  const zone = snapshot.settings.timezone;
  const date = (time: string) => format.date(new Date(time), followUpDateFormat(time, zone));
  const options = data.choices.map((entry) => ({
    value: entry.selection,
    label: agents.find((agent) => agent.id === entry.agentId)?.name ?? entry.model,
  }));
  const status = assistanceStatus(data, zone, t, format, settings);
  return (
    <SettingsContent>
      <SheetSaveAction
        dirty={dirty}
        canSave={!!command}
        pending={pending}
        onSave={() => {
          if (command) void assistance(command).then(finish);
        }}
      />
      {stale && !pending ? (
        <ReloadSettings
          reload={() => {
            setDraft(initial);
            clear();
          }}
        />
      ) : null}
      <SettingsSection title={serverName} footer={t("followUps.smart")}>
        <SettingsRow
          supportingText={
            choice
              ? [choice.provider, choice.model].join(" / ")
              : t(options.length ? "followUps.selectModel" : "followUps.noAgents")
          }
          trailing={
            <SettingsPicker
              value={settings.selection ?? ""}
              label={t("followUps.primary")}
              enabled={!disabled}
              dark={dark}
              options={[{ value: "", label: t("followUps.off") }, ...options]}
              onChange={(selection: string) => update(primarySelection(data, selection))}
            />
          }
        >
          <Typography.Paragraph>{t("followUps.primary")}</Typography.Paragraph>
        </SettingsRow>
        {choice && !choice.priced ? (
          <FollowUpToggle
            value={settings.allowUnpriced}
            label={t("followUps.unpriced")}
            disabled={disabled}
            onChange={(allowUnpriced) => update({ allowUnpriced })}
          />
        ) : null}
        {choice ? (
          <FollowUpToggle
            value={settings.contact}
            label={t("followUps.contact")}
            disabled={disabled}
            onChange={(contact) => update({ contact })}
          />
        ) : null}
        {choice && settings.contact ? (
          <SettingsRow
            trailing={
              <SettingsPicker
                label={t("followUps.frequency")}
                enabled={!disabled}
                dark={dark}
                value={settings.frequency}
                options={CONTACT_FREQUENCIES.map((value) => ({ value, label: t(frequencyLabel[value]) }))}
                onChange={(frequency: ContactFrequency) => update({ frequency })}
              />
            }
          >
            <Typography.Paragraph>{t("followUps.frequency")}</Typography.Paragraph>
          </SettingsRow>
        ) : null}
      </SettingsSection>
      {!choice && !dirty && (data.issue === "access" || data.issue === "model") ? (
        <SettingsSection>
          <SettingsRow
            disabled={disabled || !command}
            disclosure={false}
            onPress={() => {
              if (command) void assistance(command).then(finish);
            }}
          >
            <Typography.Paragraph>{t("followUps.off")}</Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      ) : null}
      {choice && !choice.priced && assistanceLimit(draft.limit) !== null ? (
        <SettingsNote>{t("followUps.priceNeeded")}</SettingsNote>
      ) : null}
      {choice && settings.contact ? (
        <SettingsNote>{t(snapshot.settings.alerts ? "followUps.adaptive" : "followUps.silent")}</SettingsNote>
      ) : null}
      {status.length ? <SettingsNote>{status.join("\n")}</SettingsNote> : null}
      {choice?.remainingPercent != null ? (
        <SettingsNote>
          {t("followUps.remaining", { value: format.percent(choice.remainingPercent / 100) })}
        </SettingsNote>
      ) : null}
      <Offers
        serverId={serverId}
        serverName={serverName}
        timezone={zone}
        pending={disabled || dirty}
        data={data}
        assistance={assistance}
      />
      {choice ? <SettingsNote>{t("followUps.independent")}</SettingsNote> : null}
      {settings.selection === data.settings.selection && data.routines.length ? (
        <SettingsSection>
          {data.routines.map((routine) => (
            <SettingsRow
              key={routine.id}
              supportingText={[
                routine.id,
                routine.expression,
                routine.timezone,
                t("followUps.next", { time: date(routine.nextRunAt) }),
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Typography.Paragraph>{routine.name}</Typography.Paragraph>
            </SettingsRow>
          ))}
        </SettingsSection>
      ) : null}
      <SettingsSection>
        <SettingsRow
          disabled={disabled || dirty}
          onPress={() => router.push({ pathname: "/settings/proactivity-sources", params: { serverId } })}
        >
          <Typography.Paragraph>{t("followUps.sources")}</Typography.Paragraph>
        </SettingsRow>
        <SettingsRow expanded={expanded} disclosure={false} onPress={() => setExpanded(!expanded)}>
          <Typography.Paragraph>{t(expanded ? "followUps.hide" : "followUps.details")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
      {expanded ? (
        <>
          <LimitField value={draft.limit} disabled={disabled} set={(limit) => setDraft({ ...draft, limit })} />
          <SettingsNote>{t("followUps.estimate")}</SettingsNote>
          <SettingsSection>
            <SettingsRow
              trailing={
                <SettingsPicker
                  value={settings.reservePercent}
                  label={t("followUps.reserve")}
                  enabled={!disabled}
                  dark={dark}
                  options={Array.from({ length: 101 }, (_, value) => ({ value, label: format.percent(value / 100) }))}
                  onChange={(reservePercent: number) => update({ reservePercent })}
                />
              }
            >
              <Typography.Paragraph>{t("followUps.reserve")}</Typography.Paragraph>
            </SettingsRow>
            {data.account ? (
              <SettingsRow
                disabled={disabled || dirty}
                onPress={() =>
                  router.push({ pathname: "/settings/proactivity-primary", params: { serverId, account: "1" } })
                }
              >
                <Typography.Paragraph>{t("followUps.accountLimit")}</Typography.Paragraph>
              </SettingsRow>
            ) : null}
          </SettingsSection>
          <SettingsNote>{assistanceReport(data, zone, t, format).join("\n")}</SettingsNote>
          {data.stopped.length + data.quiet.length + data.ratings.length > 0 ? (
            <SettingsSection>
              {data.ratings
                .filter((entry) => entry.accepted)
                .map(({ kind }) => (
                  <SettingsRow key={`rating-${kind}`} value={t("followUps.useful")}>
                    <Typography.Paragraph>{t(offerLabel[kind])}</Typography.Paragraph>
                  </SettingsRow>
                ))}
              {data.stopped.map((kind) => (
                <SettingsRow key={kind} value={t("followUps.off")}>
                  <Typography.Paragraph>{t(offerLabel[kind])}</Typography.Paragraph>
                </SettingsRow>
              ))}
              {data.quiet.map(({ kind, until }) => (
                <SettingsRow key={kind} value={t("followUps.fewerAlerts", { time: date(until) })}>
                  <Typography.Paragraph>{t(offerLabel[kind])}</Typography.Paragraph>
                </SettingsRow>
              ))}
              <SettingsRow
                disabled={disabled || dirty}
                disclosure={false}
                onPress={() => void assistance({ kind: "reset", revision: data.revision })}
              >
                <Typography.Paragraph>{t("followUps.restore")}</Typography.Paragraph>
              </SettingsRow>
            </SettingsSection>
          ) : null}
        </>
      ) : null}
      <SaveError failure={failure} />
    </SettingsContent>
  );
}

export function Suggestions({ groups, state }: { groups: readonly FollowUpGroup[]; state: PersonalFollowUps }) {
  const { t } = useText();
  return (
    <>
      {groups.map((server) => {
        if (!server.online || !server.hasAssistance || server.failed) return null;
        if (state.assistanceFailed(server.id))
          return <RetryLine key={server.id} message={t("error.agent.followUpsRead")} onRetry={state.retry} />;
        const data = server.assistance;
        if (!data) return null;
        return (
          <Offers
            key={server.id}
            serverId={server.id}
            serverName={server.name}
            timezone={state.preferences.timezone}
            pending={state.pending}
            data={data}
            assistance={(command) => state.assistance(server.id, command)}
          />
        );
      })}
    </>
  );
}

type OfferControls = Pick<Page, "data" | "serverId" | "serverName" | "pending" | "assistance"> & { timezone: string };

function Offers(props: OfferControls) {
  return props.data.offers.map((offer) => <Offer key={offer.id} {...props} offer={offer} />);
}

function Offer({
  offer,
  data,
  serverId,
  serverName,
  pending,
  timezone,
  assistance,
}: OfferControls & {
  offer: AssistanceOffer;
}) {
  const { t, format } = useText();
  const [draft, setDraft] = useState(offer.draft);
  const [showWhy, setShowWhy] = useState(false);
  const date = (time: string) => format.date(new Date(time), followUpDateFormat(time, timezone));
  const act = (action: Extract<AssistanceChange, { kind: "offer" }>["action"]) =>
    void assistance({
      kind: "offer",
      action,
      id: offer.id,
      version: offer.version,
      revision: data.revision,
    });
  const openSource = (messageId: string | null) => {
    const { agentId } = data.settings;
    return agentId && messageId
      ? () =>
          router.dismissTo({
            pathname: "/chat/[agentId]",
            params: { agentId, serverId, messageId, focusAt: String(Date.now()) },
          })
      : undefined;
  };
  function choose(action: string) {
    if (action === "why") setShowWhy((shown) => !shown);
    if (action === "later") act(offer.laterUntil ? "resume" : "later");
    if (action === "useful") act("accept");
    if (action === "dismiss") act("dismiss");
    if (action === "stop") act("stop");
  }
  return (
    <SettingsSection>
      <View className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <ProactivityArt size={28} />
          <View className="min-w-0 flex-1">
            <Typography.Paragraph weight="semibold">{t(offerLabel[offer.kind])}</Typography.Paragraph>
            <Typography.Paragraph type="body-xs" className="text-grouped-secondary">
              {[serverName, offer.laterUntil ? t("followUps.snoozed", { time: date(offer.laterUntil) }) : null]
                .filter(Boolean)
                .join(" · ")}
            </Typography.Paragraph>
          </View>
          <MenuButton
            iconOnly
            label={`${t("followUps.more")} · ${t(offerLabel[offer.kind])}`}
            disabled={pending}
            actions={[
              { id: "why", title: t(showWhy ? "followUps.hide" : "followUps.why") },
              { id: "later", title: t(offer.laterUntil ? "followUps.unsnooze" : "followUps.later") },
              { id: "useful", title: t("followUps.useful") },
              { id: "dismiss", title: t("followUps.skip") },
              { id: "stop", title: t("followUps.stop"), attributes: { destructive: true } },
            ]}
            onAction={choose}
          />
        </View>
        <Typography.Paragraph>{offer.message}</Typography.Paragraph>
        <EditableDraft text={draft} disabled={pending} onChange={setDraft} />
        {showWhy
          ? offer.sources.map((source) => (
              <FollowUpEvidence
                key={JSON.stringify([source.messageId, source.at])}
                text={source.evidence}
                caption={date(source.at)}
                onOpen={openSource(source.messageId)}
              />
            ))
          : null}
      </View>
    </SettingsSection>
  );
}
