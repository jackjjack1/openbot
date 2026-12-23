import type { FollowUpChange } from "@openbot/contracts/team-protocol/follow-ups-v1";
import {
  type FollowUpGroup,
  type FollowUpListRow,
  type FollowUpMove,
  type FollowUpView,
  followUpCheckBack,
  followUpDateFormat,
  followUpMove,
  followUpTopicTime,
  movedFollowUp,
  snoozeChoices,
  snoozeLabel,
  snoozeUntil,
  topicLabel,
} from "@openbot/team-client/follow-ups";
import { router } from "expo-router";
import { Button, Typography } from "heroui-native";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { FollowUpDraft, FollowUpEvidence } from "@/features/servers/components/follow-up-draft";
import { MenuButton } from "@/features/servers/components/menu-button";
import { TopicArt } from "@/features/servers/components/proactivity-art";
import type { PersonalFollowUps } from "@/features/servers/model/use-follow-ups";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { InlineAction } from "@/shared/components/states/state-views";
import { useText } from "@/shared/lib/text";
import { ChevronDown, ChevronUp } from "@/shared/ui/icons";

type EntryState = Pick<PersonalFollowUps, "change" | "pending" | "preferences">;

export function FollowUpEntries({
  rows,
  groups,
  view,
  title,
  state,
  empty,
}: {
  rows: readonly FollowUpListRow[];
  groups: readonly FollowUpGroup[];
  view: FollowUpView;
  title?: string;
  state: EntryState;
  empty: ReactNode;
}) {
  const { t, format, sourceText } = useText();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<FollowUpMove | null>(null);
  const recent = movedFollowUp(groups, lastMove, view);
  const date = (at: string) => format.date(new Date(at), followUpDateFormat(at, state.preferences.timezone));
  async function change(serverId: string, command: FollowUpChange) {
    if (!(await state.change(serverId, command))) return;
    const move = followUpMove(serverId, command);
    setLastMove(move);
    if (move) setExpanded(null);
  }
  return (
    <>
      {recent ? (
        <SettingsSection>
          <SettingsRow
            supportingText={
              recent.item.snoozedUntil
                ? t("followUps.snoozed", { time: date(recent.item.snoozedUntil) })
                : t(recent.item.state === "done" ? "common.done" : "followUps.dismissed")
            }
            trailing={
              <InlineAction
                label={t(recent.item.snoozedUntil ? "followUps.unsnooze" : "followUps.reopen")}
                disabled={state.pending}
                onPress={() => void change(recent.serverId, recent.reverse)}
              />
            }
          >
            <Typography.Paragraph>
              {recent.item.source === "github" ? sourceText(recent.item.title) : recent.item.title}
            </Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      ) : null}
      {rows.length ? (
        <SettingsSection title={title}>
          {rows.map((row) => (
            <FollowUpEntry
              key={row.key}
              row={row}
              pending={state.pending}
              expanded={expanded === row.key}
              onToggle={() => setExpanded(expanded === row.key ? null : row.key)}
              change={(command) => void change(row.serverId, command)}
            />
          ))}
        </SettingsSection>
      ) : recent ? null : (
        empty
      )}
    </>
  );
}

type EntryProps = {
  row: FollowUpListRow;
  pending: boolean;
  change: (command: FollowUpChange) => void;
};

function FollowUpEntry({ expanded, onToggle, ...props }: EntryProps & { expanded: boolean; onToggle: () => void }) {
  const { t, format, sourceText } = useText();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const { item, snapshot, serverName } = props.row;
  const { timezone } = snapshot.settings;
  const open = item.state === "open";
  const title = item.source === "github" ? sourceText(item.title) : item.title;
  const snoozed = item.snoozedUntil
    ? t("followUps.snoozed", {
        time: format.date(new Date(item.snoozedUntil), followUpDateFormat(item.snoozedUntil, timezone)),
      })
    : null;
  const details = [
    followUpCheckBack(item) ? t("followUps.checkBack") : null,
    open ? followUpTopicTime(props.row, t, format) : t(item.state === "done" ? "common.done" : "followUps.dismissed"),
    open ? snoozed : null,
    snapshot.agents.find((entry) => entry.id === item.agentId)?.name,
    serverName,
  ]
    .filter(Boolean)
    .join(" · ");
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View>
      <SettingsRow
        onPress={onToggle}
        expanded={expanded}
        disclosure={false}
        leading={<TopicArt topic={item.topic} />}
        accessibilityLabel={[t(topicLabel[item.topic]), title, details].join(", ")}
        supportingText={details}
        trailing={<Chevron size={18} color={muted} />}
      >
        <Typography.Paragraph>{title}</Typography.Paragraph>
      </SettingsRow>
      {expanded ? <EntryDetails {...props} /> : null}
    </View>
  );
}

function EntryDetails({ row, pending, change }: EntryProps) {
  const { t, format, sourceText } = useText();
  const { item, snapshot, serverId } = row;
  const { id, agentId, previous } = item;
  const open = item.state === "open";
  const reason = item.source === "github" ? sourceText(item.reason) : item.reason;
  const showReason = (open || !previous) && reason !== item.evidence && reason !== item.title;
  const date = (at: string) => format.date(new Date(at), followUpDateFormat(at, snapshot.settings.timezone));
  const openSource = (messageId: string | null) =>
    messageId
      ? () =>
          router.dismissTo({
            pathname: "/chat/[agentId]",
            params: { agentId, serverId, messageId, focusAt: String(Date.now()) },
          })
      : undefined;
  function more(action: string) {
    if (action === "edit") router.push({ pathname: "/settings/proactivity-edit", params: { serverId, id } });
    if (action === "undo") change({ kind: "undo", id, updatedAt: item.updatedAt });
    if (action === "pin") change({ kind: "item", id, action: item.pinned ? "unpin" : "pin" });
    if (action === "dismiss") change({ kind: "item", id, action: "dismiss" });
  }
  return (
    <View className="gap-3 px-4 pb-4">
      {showReason ? <Typography.Paragraph className="text-grouped-secondary">{reason}</Typography.Paragraph> : null}
      {previous ? (
        <FollowUpEvidence
          text={previous.evidence}
          caption={`${t("followUps.earlier")} · ${date(previous.sourceAt)}`}
          onOpen={openSource(previous.messageId)}
        />
      ) : null}
      <FollowUpEvidence
        text={item.evidence}
        caption={previous ? `${t("followUps.latest")} · ${date(item.sourceAt)}` : date(item.sourceAt)}
        onOpen={openSource(item.messageId)}
      />
      {item.draft ? <FollowUpDraft text={item.draft} /> : null}
      <View className="flex-row flex-wrap items-center gap-2">
        <Button
          size="sm"
          className="grow"
          isDisabled={pending}
          onPress={() => change({ kind: "item", id, action: open ? "done" : "reopen" })}
        >
          <Button.Label>{t(open ? "common.done" : "followUps.reopen")}</Button.Label>
        </Button>
        {open && item.snoozedUntil ? (
          <Button
            size="sm"
            variant="secondary"
            className="bg-control-active"
            isDisabled={pending}
            onPress={() => change({ kind: "item", id, action: "unsnooze" })}
          >
            <Button.Label>{t("followUps.unsnooze")}</Button.Label>
          </Button>
        ) : null}
        {open && !item.snoozedUntil ? (
          <MenuButton
            label={t("followUps.snooze")}
            disabled={pending}
            actions={snoozeChoices.map((choice) => ({ id: choice, title: t(snoozeLabel[choice]) }))}
            onAction={(action) => {
              const choice = snoozeChoices.find((entry) => entry === action);
              if (choice) change({ kind: "snooze", id, until: snoozeUntil(snapshot.settings, choice) });
            }}
          />
        ) : null}
        {open ? (
          <MenuButton
            iconOnly
            label={t("followUps.more")}
            disabled={pending}
            actions={[
              ...(previous ? [{ id: "undo", title: t("followUps.undo") }] : []),
              { id: "edit", title: t("common.edit") },
              { id: "pin", title: t(item.pinned ? "followUps.unpin" : "followUps.pin") },
              { id: "dismiss", title: t("followUps.dismiss"), attributes: { destructive: true } },
            ]}
            onAction={more}
          />
        ) : null}
      </View>
    </View>
  );
}
