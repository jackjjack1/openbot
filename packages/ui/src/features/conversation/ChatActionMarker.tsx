import type { AgentProviderId } from "@openbot/contracts/agent-providers";
import { GOOGLE_APP_NAMES } from "@openbot/contracts/google-apps-usage";
import type { QueueDeliveryStatus, WithdrawFeedbackStatus } from "@openbot/contracts/ipc";
import type { AppFormat, AppTextKey, AppTranslate } from "@openbot/i18n";
import {
  Button,
  CalendarClock,
  ChevronDown,
  CircleCheck,
  CirclePause,
  CircleX,
  Clock3,
  DropdownMenu,
  Globe2,
  Layers,
  LoaderCircle,
  LogIn,
  Marker,
  MarkerContent,
  MarkerIcon,
  MessageCircle,
  MessagesSquare,
  Play,
  Puzzle,
  TriangleAlert,
  X,
} from "@openbot/ui";
import { Dynamic, type JSX } from "@solidjs/web";
import { createMemo, createSignal, createUniqueId, For, Show, untrack } from "solid-js";
import { avatarHeadColor } from "../../bloub-avatar";
import type {
  AgentMessageMarkerModel,
  AgentProfile,
  ChatActionMarkerModel,
  ChatActionMarkerStatus,
  RoutineRunCardControls,
  RoutineRunMarkerModel,
} from "../../data";
import { useText } from "../../text";
import { prefersReducedMotion } from "../../utils";
import { AgentAvatar } from "../agents/AgentAvatar";
import type { AgentInstructionsFileCalls } from "./AgentInstructionsView";
import { routineCards } from "./chat-grouping";
import { formatChatTimestamp } from "./chat-timestamp";
import { FeedbackSentCard } from "./FeedbackSentCard";
import { InstructionsChangeActions } from "./InstructionsChangeActions";
import { LegacyRoutineRunCard, RoutineRunCard } from "./RoutineRunCard";
import { MAIN_THREAD_ID } from "./threads/thread-types";

interface ChatActionMarkerProps {
  marker: ChatActionMarkerModel;
  agents: AgentProfile[];
  announce?: boolean | undefined;
  onOpenSkill?: ((skill: { skillId: string }) => void) | undefined;
  routineAvailable?: boolean | undefined;
  hasRoutine?: ((marker: ChatActionMarkerModel) => boolean) | undefined;
  onSelectAgent: (agentId: string, tabId?: string) => void;
  threadTitle?: ((taskId: string) => string | undefined) | undefined;
  onOpenRoutine?: ((routine: { routineId: string; name: string }) => void) | undefined;
  openRoutineThread?: ((routineId: string) => (() => void) | undefined) | undefined;
  routineCard?: ((marker: RoutineRunMarkerModel) => RoutineRunCardControls) | undefined;
  routineRunFailure?: ((runId: string) => string | undefined) | undefined;
  onOpenHostedSite?: ((url: string) => void) | undefined;
  onOpenLink?: ((url: string) => void) | undefined;
  onWithdrawFeedback?: ((messageId: string) => Promise<WithdrawFeedbackStatus>) | undefined;
  onRequestFeedbackChange?: ((request: { number: number; change: "fix" | "remove" }) => void) | undefined;
  onToggleRoutineRun?: ((marker: RoutineRunToggleMarkerModel) => void) | undefined;
  onToggleActivityGroup?: ((marker: ActivityGroupMarkerModel) => void) | undefined;
  onToggleAgentMessage?: ((messageId: string) => void) | undefined;
  agentMessageText?: ((messageId: string) => JSX.Element) | undefined;
  instructions?: AgentInstructionsFileCalls | undefined;
  onOpenInstructions?: ((agentId: string) => void) | undefined;
  onSignInProvider?: ((provider: AgentProviderId) => void) | undefined;
  onKeepWorking?: (() => void) | undefined;
}

export type ChangeMarkerActions = Pick<
  ChatActionMarkerProps,
  "hasRoutine" | "routineCard" | "onOpenRoutine" | "onOpenSkill" | "instructions" | "onOpenInstructions"
>;

type AgentMessageTextProps = Pick<ChatActionMarkerProps, "onToggleAgentMessage" | "agentMessageText">;

const STATUS_LABELS = {
  queued: "chat.marker.status.queued",
  "in-progress": "chat.marker.status.inProgress",
  "needs-attention": "chat.marker.status.needsAttention",
  completed: "chat.marker.status.completed",
  partial: "chat.marker.status.partial",
  failed: "chat.marker.status.failed",
  interrupted: "chat.marker.status.interrupted",
  cancelled: "chat.marker.status.cancelled",
  unavailable: "chat.marker.status.unavailable",
} as const satisfies Record<ChatActionMarkerStatus, AppTextKey>;

type SingleChatActionMarkerModel = Exclude<
  ChatActionMarkerModel,
  {
    kind: "agent-message-group" | "routine-run-group" | "routine-run-cards" | "activity-group" | "feedback-sent";
  }
>;
type FeedbackSentMarkerModel = Extract<ChatActionMarkerModel, { kind: "feedback-sent" }>;
type AgentMessageGroupMarkerModel = Extract<ChatActionMarkerModel, { kind: "agent-message-group" }>;
type RoutineRunGroupMarkerModel = Exclude<RoutineRunToggleMarkerModel, RoutineRunMarkerModel>;
export type RoutineRunToggleMarkerModel = Extract<ChatActionMarkerModel, { kind: "routine-run" | "routine-run-group" }>;
export type ActivityGroupMarkerModel = Extract<ChatActionMarkerModel, { kind: "activity-group" }>;

function agentMessageGroup(marker: ChatActionMarkerModel): AgentMessageGroupMarkerModel | undefined {
  return marker.kind === "agent-message-group" ? marker : undefined;
}

function activityGroup(marker: ChatActionMarkerModel): ActivityGroupMarkerModel | undefined {
  return marker.kind === "activity-group" ? marker : undefined;
}

function feedbackSent(marker: ChatActionMarkerModel): FeedbackSentMarkerModel | undefined {
  return marker.kind === "feedback-sent" ? marker : undefined;
}

function singleMarker(marker: ChatActionMarkerModel): SingleChatActionMarkerModel | undefined {
  return marker.kind === "agent-message-group" ||
    marker.kind === "routine-run-group" ||
    marker.kind === "routine-run-cards" ||
    marker.kind === "activity-group" ||
    marker.kind === "feedback-sent"
    ? undefined
    : marker;
}

function legacyRoutineRun(marker: ChatActionMarkerModel): RoutineRunMarkerModel | undefined {
  return marker.kind === "routine-run" && !marker.card ? marker : undefined;
}

function LegacyRoutineRunMarker(props: ChatActionMarkerProps & { run: RoutineRunMarkerModel }) {
  const toggle = () => {
    const run = props.run;
    const onToggle = props.onToggleRoutineRun;
    return run.expanded !== undefined && onToggle ? () => onToggle(run) : undefined;
  };
  const routineShown = () => (props.hasRoutine ? props.hasRoutine(props.run) : props.routineAvailable !== false);
  return (
    <LegacyRoutineRunCard
      run={props.run}
      failure={props.routineRunFailure}
      onToggleMessages={toggle()}
      onOpenThread={props.openRoutineThread?.(props.run.routineId)}
      onOpenRoutine={routineShown() ? props.onOpenRoutine : undefined}
    />
  );
}

export function ChatActionMarker(props: ChatActionMarkerProps) {
  const cards = createMemo(() => routineCards(props.marker));
  const otherMarker = () => (
    <Show when={legacyRoutineRun(props.marker)} fallback={<OtherChatActionMarker {...props} />}>
      {(run) => <LegacyRoutineRunMarker {...props} run={run()} />}
    </Show>
  );
  return (
    <Show when={cards()} fallback={otherMarker()}>
      {(runs) => (
        <RoutineRunCard
          runs={runs()}
          controls={props.routineCard}
          failure={props.routineRunFailure}
          hasRoutine={props.hasRoutine}
          onOpenRoutine={props.onOpenRoutine}
        />
      )}
    </Show>
  );
}

function OtherChatActionMarker(props: ChatActionMarkerProps) {
  const alreadyShown = untrack(() => (props.announce ? 0 : activityEntryCount(props.marker)));
  const runs = () => (props.marker.kind === "routine-run-group" ? props.marker : undefined);
  const toggleRuns = () => {
    const group = runs();
    if (group) props.onToggleRoutineRun?.(group);
  };
  const runAction = () => (props.onToggleRoutineRun ? toggleRuns : undefined);
  return (
    <>
      <Show when={runs()}>
        {(group) => (
          <RoutineRunGroupMarker
            agents={props.agents}
            group={group()}
            initialCount={alreadyShown}
            routineAvailable={props.routineAvailable}
            onSelectAgent={props.onSelectAgent}
            onOpenRoutine={props.onOpenRoutine}
            openRoutineThread={props.openRoutineThread}
            onToggle={runAction()}
          />
        )}
      </Show>
      <Show
        when={agentMessageGroup(props.marker)}
        fallback={
          <Show
            when={feedbackSent(props.marker)}
            fallback={
              <Show
                when={singleMarker(props.marker)}
                fallback={
                  <Show when={activityGroup(props.marker)}>
                    {(group) => (
                      <ActivityGroupMarker
                        group={group()}
                        agents={props.agents}
                        onToggle={() => props.onToggleActivityGroup?.(group())}
                      />
                    )}
                  </Show>
                }
              >
                {(marker) => (
                  <SingleChatActionMarker
                    marker={marker()}
                    agents={props.agents}
                    announce={props.announce}
                    onOpenSkill={props.onOpenSkill}
                    routineAvailable={props.routineAvailable}
                    onSelectAgent={props.onSelectAgent}
                    threadTitle={props.threadTitle}
                    onOpenRoutine={props.onOpenRoutine}
                    openRoutineThread={props.openRoutineThread}
                    routineRunFailure={props.routineRunFailure}
                    onOpenHostedSite={props.onOpenHostedSite}
                    onOpenLink={props.onOpenLink}
                    onToggleRoutineRun={props.onToggleRoutineRun}
                    onToggleAgentMessage={props.onToggleAgentMessage}
                    agentMessageText={props.agentMessageText}
                    instructions={props.instructions}
                    onOpenInstructions={props.onOpenInstructions}
                    onSignInProvider={props.onSignInProvider}
                    onKeepWorking={props.onKeepWorking}
                  />
                )}
              </Show>
            }
          >
            {(sent) => (
              <FeedbackSentCard
                title={sent().title}
                number={sent().number}
                url={sent().url}
                withdrawn={sent().withdrawn}
                outcome={sent().outcome}
                onOpenLink={props.onOpenLink}
                onWithdraw={
                  props.onWithdrawFeedback
                    ? () => props.onWithdrawFeedback?.(sent().messageId) ?? Promise.resolve("notFound")
                    : undefined
                }
                onFix={
                  props.onRequestFeedbackChange
                    ? () => props.onRequestFeedbackChange?.({ number: sent().number, change: "fix" })
                    : undefined
                }
                onAskRemove={
                  props.onRequestFeedbackChange
                    ? () => props.onRequestFeedbackChange?.({ number: sent().number, change: "remove" })
                    : undefined
                }
              />
            )}
          </Show>
        }
      >
        {(group) => (
          <AgentMessageGroupMarker
            group={group()}
            agents={props.agents}
            initialCount={alreadyShown}
            onSelectAgent={props.onSelectAgent}
            threadTitle={props.threadTitle}
            onToggleAgentMessage={props.onToggleAgentMessage}
            agentMessageText={props.agentMessageText}
          />
        )}
      </Show>
    </>
  );
}

function useGroupHistory(external?: () => (() => void) | undefined, isExpanded?: () => boolean) {
  const panelId = createUniqueId();
  const [phase, setPhase] = createSignal<"open" | "closing" | "hidden">("hidden");
  const expanded = () => (external?.() ? Boolean(isExpanded?.()) : phase() === "open");
  const toggle = () => {
    const request = external?.();
    if (request) request();
    else if (phase() !== "open") setPhase("open");
    else setPhase(prefersReducedMotion() ? "hidden" : "closing");
  };
  return {
    panelId,
    expanded,
    visible: () => phase() !== "hidden",
    finish(event: AnimationEvent) {
      if (event.currentTarget === event.target && phase() === "closing") setPhase("hidden");
    },
    button: {
      get "aria-expanded"(): "true" | "false" {
        return expanded() ? "true" : "false";
      },
      get "aria-controls"() {
        return external?.() ? undefined : panelId;
      },
      get "data-cuelume-tap"() {
        return expanded() ? "close" : "open";
      },
      onClick: toggle,
    },
  };
}

type GroupLinks = Pick<
  ChatActionMarkerProps,
  | "agents"
  | "onSelectAgent"
  | "threadTitle"
  | "onOpenRoutine"
  | "routineAvailable"
  | "onToggleAgentMessage"
  | "agentMessageText"
>;

interface HistoryEntry {
  id: string;
  marker: SingleChatActionMarkerModel;
}

function GroupHistory(props: {
  class: string;
  label: string;
  listLabel: string;
  entries: readonly HistoryEntry[];
  initialCount: number;
  history: ReturnType<typeof useGroupHistory>;
  links: GroupLinks;
  children: JSX.Element;
}) {
  const text = useText();
  const lastArrival = () => (props.entries.length > props.initialCount ? props.entries.slice(-1) : []);
  const key = (entry: HistoryEntry) => entry.id;
  const announcement = (entry: HistoryEntry) =>
    markerAccessibleLabel(entry.marker, props.links.agents, text.format.list, text.t, text.sourceText);
  return (
    <Marker role="group" aria-label={props.label} class={props.class}>
      <div class="chat-action-marker-summary">
        <MarkerContent class="chat-action-marker-content">{props.children}</MarkerContent>
        <Show when={props.history.visible()}>
          <div
            class="chat-action-history-panel"
            onAnimationEnd={props.history.finish}
            inert={!props.history.expanded()}
            data-state={props.history.expanded() ? "open" : "closed"}
          >
            <div class="chat-action-history-clip">
              <ol
                aria-label={props.listLabel}
                id={props.history.panelId}
                class="chat-action-history chat-action-group-list"
              >
                <For each={props.entries} keyed={key}>
                  {(row) => (
                    <li class="chat-action-history-entry">
                      <SingleChatActionMarker
                        marker={row().marker}
                        agents={props.links.agents}
                        routineAvailable={props.links.routineAvailable}
                        onSelectAgent={props.links.onSelectAgent}
                        threadTitle={props.links.threadTitle}
                        onOpenRoutine={props.links.onOpenRoutine}
                        onToggleAgentMessage={props.links.onToggleAgentMessage}
                        agentMessageText={props.links.agentMessageText}
                      />
                    </li>
                  )}
                </For>
              </ol>
            </div>
          </div>
        </Show>
      </div>
      <span role="status" aria-live="polite" class="sr-only">
        <For each={lastArrival()} keyed={key}>
          {(row) => <span>{announcement(row())}</span>}
        </For>
      </span>
    </Marker>
  );
}

function AgentMessageGroupMarker(
  props: AgentMessageTextProps & {
    group: AgentMessageGroupMarkerModel;
    agents: AgentProfile[];
    initialCount: number;
    onSelectAgent: (agentId: string, tabId?: string) => void;
    threadTitle?: ((taskId: string) => string | undefined) | undefined;
  },
) {
  const { t, format } = useText();
  const history = useGroupHistory();
  const agentIds = () => [...new Set(activityEntryAgentIds(props.group))];
  const agents = () => agentIds().map((agentId) => props.agents.find((agent) => agent.id === agentId));
  const label = () => t("chat.marker.messageGroup", { count: props.group.messages.length });
  const agentsLabel = () => {
    const ids = agentIds();
    if (ids.length !== 1) return t("chat.marker.agentCount", { count: ids.length });
    return agents()[0]?.name ?? t("chat.marker.unavailableAgent");
  };
  const accessibleName = () => t("chat.marker.accessible.messageGroup", { agents: agentsLabel(), label: label() });
  const buttonName = () =>
    t(history.expanded() ? "chat.marker.hideMessages" : "chat.marker.showMessages", {
      agents: agentsLabel(),
      count: props.group.messages.length,
    });
  return (
    <GroupHistory
      class="chat-action-marker chat-action-marker-agent-message chat-action-marker-agent-message-group"
      links={props}
      history={history}
      initialCount={props.initialCount}
      entries={props.group.messages}
      label={accessibleName()}
      listLabel={t("chat.marker.groupMessages")}
    >
      <span class="chat-action-marker-label">{label()}</span>
      <Button
        variant="ghost"
        type="button"
        class="chat-action-target"
        style={agentTargetsStyle(agents())}
        {...history.button}
        aria-label={buttonName()}
      >
        <span class="chat-action-avatar-stack" aria-hidden="true">
          <For each={agentIds().slice(0, 3)}>
            {(agentId) => (
              <AgentAvatar
                agent={props.agents.find((agent) => agent.id === agentId)}
                class="chat-action-agent-avatar"
              />
            )}
          </For>
        </span>
        <span>{agentsLabel()}</span>
      </Button>
      <time class="chat-action-marker-time" datetime={props.group.timestamp}>
        {formatMarkerTime(props.group.timestamp, t, format)}
      </time>
    </GroupHistory>
  );
}

function activityEntryCount(marker: ChatActionMarkerModel): number {
  if (marker.kind === "routine-run-group") return marker.runs.length;
  if (marker.kind === "agent-message-group") return marker.messages.length;
  return 1;
}

function activityEntryAgentIds(marker: ChatActionMarkerModel): string[] {
  if (marker.kind === "agent-message-group")
    return marker.messages.flatMap((entry) => messageCounterparts(entry.marker));
  if (marker.kind === "agent-message") return messageCounterparts(marker);
  return [];
}

function messageCounterparts(marker: AgentMessageMarkerModel): string[] {
  return marker.direction === "incoming"
    ? [marker.sourceAgentId]
    : marker.targetDeliveries.map((delivery) => delivery.agentId);
}

const FAILED_RUN_STATUSES: ReadonlySet<RoutineRunMarkerModel["status"]> = new Set([
  "failed",
  "interrupted",
  "cancelled",
]);

function ActivityGroupMarker(props: { group: ActivityGroupMarkerModel; agents: AgentProfile[]; onToggle: () => void }) {
  const { t, format } = useText();
  const count = () => props.group.entries.reduce((total, entry) => total + activityEntryCount(entry.marker), 0);
  const agentIds = () => [...new Set(props.group.entries.flatMap((entry) => activityEntryAgentIds(entry.marker)))];
  const failed = () =>
    props.group.entries.some(
      (entry) => entry.marker.kind === "routine-run" && FAILED_RUN_STATUSES.has(entry.marker.status),
    );
  const icon = () => (failed() ? CircleX : Layers);
  const toggleClass = () =>
    `chat-action-target chat-action-activity-toggle${failed() ? " chat-action-target-status-failed" : ""}`;
  const timeRange = () => markerRange(props.group.startedAt, props.group.timestamp, t, format);
  return (
    <Marker
      class="chat-action-marker chat-action-marker-activity-group"
      role="group"
      aria-label={t("chat.marker.activityGroup.earlier", { count: count() })}
    >
      <div class="chat-action-marker-summary">
        <MarkerContent class="chat-action-marker-content">
          <Button
            variant="ghost"
            type="button"
            class={toggleClass()}
            aria-expanded={props.group.expanded ? "true" : "false"}
            aria-label={t(props.group.expanded ? "chat.marker.activityGroup.hide" : "chat.marker.activityGroup.show", {
              count: count(),
            })}
            data-cuelume-tap={props.group.expanded ? "close" : "open"}
            onClick={() => props.onToggle()}
          >
            <MarkerIcon>
              <Dynamic component={icon()} aria-hidden="true" />
            </MarkerIcon>
            <span>{t("chat.marker.activityGroup.earlier", { count: count() })}</span>
            <Show when={agentIds().length > 0}>
              <span class="chat-action-avatar-stack" aria-hidden="true">
                <For each={agentIds().slice(0, 3)}>
                  {(agentId) => (
                    <AgentAvatar
                      agent={props.agents.find((agent) => agent.id === agentId)}
                      class="chat-action-agent-avatar"
                    />
                  )}
                </For>
              </span>
            </Show>
            <ChevronDown class="chat-action-activity-chevron" aria-hidden="true" />
          </Button>
          <time class="chat-action-marker-time" datetime={props.group.timestamp}>
            {timeRange()}
          </time>
        </MarkerContent>
      </div>
    </Marker>
  );
}

function RoutineRunGroupMarker(props: {
  group: RoutineRunGroupMarkerModel;
  agents: AgentProfile[];
  initialCount: number;
  routineAvailable?: boolean | undefined;
  hasRoutine?: ((marker: ChatActionMarkerModel) => boolean) | undefined;
  onSelectAgent: (agentId: string, tabId?: string) => void;
  onOpenRoutine?: ((routine: { routineId: string; name: string }) => void) | undefined;
  openRoutineThread?: ((routineId: string) => (() => void) | undefined) | undefined;
  onToggle?: (() => void) | undefined;
}) {
  const { t, format } = useText();
  const summary = createMemo(() => {
    const { runs, timestamp, routineName } = props.group;
    const count = activityEntryCount(props.group);
    const start = runs.at(0)?.marker.timestamp ?? timestamp;
    const time = markerRange(start, timestamp, t, format);
    return {
      label: t("chat.marker.runGroup.accessible", { name: routineName, count, time }),
      countText: t("chat.marker.runGroup.count", { count }),
      time,
      count,
      name: routineName,
    };
  });
  const history = useGroupHistory(
    () => (props.group.expanded === undefined ? undefined : props.onToggle),
    () => props.group.expanded === true,
  );
  const buttonName = () => {
    const { name, count } = summary();
    return t(history.expanded() ? "chat.marker.runGroup.hide" : "chat.marker.runGroup.show", { name, count });
  };
  return (
    <GroupHistory
      class="chat-action-marker chat-action-marker-routine-run chat-action-marker-routine-run-group"
      links={props}
      history={history}
      initialCount={props.initialCount}
      entries={props.group.runs}
      label={summary().label}
      listLabel={t("chat.marker.runGroup.runs")}
    >
      <RoutineTarget
        routineId={props.group.routineId}
        routineName={props.group.routineName}
        icon={CircleCheck}
        status="completed"
        available={props.routineAvailable !== false}
        onOpenRoutine={props.onOpenRoutine}
      />
      <span class="chat-action-run-group-details">
        <span class="chat-action-marker-label chat-action-run-group-count">{summary().countText}</span>
        <time class="chat-action-marker-time chat-action-run-group-time" datetime={props.group.timestamp}>
          {summary().time}
        </time>
        <RoutineThreadLink
          routineName={props.group.routineName}
          open={props.openRoutineThread?.(props.group.routineId)}
        />
        <Button
          variant="ghost"
          size="icon-xs"
          class="chat-action-history-toggle"
          type="button"
          {...history.button}
          aria-label={buttonName()}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
      </span>
    </GroupHistory>
  );
}

function SingleChatActionMarker(
  props: Omit<ChatActionMarkerProps, "marker"> & { marker: SingleChatActionMarkerModel },
) {
  const { t, format, sourceText } = useText();
  const label = () => markerLabel(props.marker, t, sourceText);
  const textMessage = () =>
    props.marker.kind === "agent-message" &&
    props.marker.expanded !== undefined &&
    props.onToggleAgentMessage &&
    props.agentMessageText
      ? props.marker
      : undefined;
  const openTextMessage = () => {
    const marker = textMessage();
    return marker?.expanded === true ? marker : undefined;
  };
  return (
    <Marker
      class={`chat-action-marker chat-action-marker-${props.marker.kind}`}
      role={props.announce ? "status" : "group"}
      aria-live={props.announce ? "polite" : "off"}
      aria-label={markerAccessibleLabel(props.marker, props.agents, format.list, t, sourceText)}
    >
      <div class="chat-action-marker-summary">
        <MarkerContent class="chat-action-marker-content">
          <span class="chat-action-marker-label">{label()}</span>
          <Show when={props.marker.kind === "agent-message" && props.marker}>
            {(marker) => <AgentTarget marker={marker()} agents={props.agents} onSelectAgent={props.onSelectAgent} />}
          </Show>
          <Show when={senderThread(props.marker, props.threadTitle)}>
            {(thread) => (
              <ActionTarget
                available
                name={thread().title}
                icon={MessagesSquare}
                actionLabel={t("chat.marker.openThread", { name: thread().title })}
                onOpen={() => props.onSelectAgent(thread().agentId, thread().taskId)}
              />
            )}
          </Show>
          <Show when={props.marker.kind === "routine-lifecycle" && props.marker}>
            {(marker) => (
              <RoutineTarget
                routineId={marker().routineId}
                routineName={marker().routineName}
                available={marker().action !== "deleted" && props.routineAvailable !== false}
                onOpenRoutine={props.onOpenRoutine}
              />
            )}
          </Show>
          <Show when={props.marker.kind === "routine-run" && props.marker}>
            {(marker) => (
              <RoutineTarget
                routineId={marker().routineId}
                routineName={marker().routineName}
                icon={statusIcon(routineMarkerStatus(marker().status))}
                status={routineMarkerStatus(marker().status)}
                available={props.routineAvailable !== false}
                onOpenRoutine={props.onOpenRoutine}
              />
            )}
          </Show>
          <Show when={props.marker.kind === "channel-routing" && props.marker}>
            {(marker) => (
              <RoutingTargets
                agentIds={marker().agentIds}
                agents={props.agents}
                list={format.list}
                onSelectAgent={props.onSelectAgent}
              />
            )}
          </Show>
          <Show when={props.marker.kind === "hosted-site" && props.marker}>
            {(marker) => <HostedSiteTarget marker={marker()} onOpenHostedSite={props.onOpenHostedSite} />}
          </Show>
          <Show when={props.marker.kind === "skill-lifecycle" && props.marker}>
            {(marker) => (
              <ActionTarget
                available={Boolean(props.onOpenSkill)}
                actionLabel={t("chat.marker.openSkill", { name: marker().skillName })}
                name={marker().skillName}
                icon={Puzzle}
                onOpen={props.onOpenSkill ? () => props.onOpenSkill?.({ skillId: marker().skillId }) : undefined}
              />
            )}
          </Show>
          <Show when={skillInstallCount(props.marker)}>
            {(count) => (
              <span class="chat-action-marker-label chat-action-run-group-count">
                {t("chat.marker.agentCount", { count: count() })}
              </span>
            )}
          </Show>
          <Show when={props.marker.kind === "sign-in-failure" && props.onSignInProvider && props.marker}>
            {(marker) => (
              <ActionTarget
                available
                actionLabel={t("provider.action.signIn")}
                name={t("provider.action.signIn")}
                icon={LogIn}
                onOpen={() => props.onSignInProvider?.(marker().provider)}
              />
            )}
          </Show>
          <Show when={props.marker.kind === "plan-continuation" && props.marker.stopped && props.onKeepWorking}>
            {(keepWorking) => (
              <ActionTarget
                available
                actionLabel={t("chat.marker.keepWorking")}
                name={t("chat.marker.keepWorking")}
                icon={Play}
                onOpen={keepWorking()}
              />
            )}
          </Show>
          <Show when={instructionsChange(props.marker, props.instructions, props.onOpenInstructions)}>
            {(target) => (
              <InstructionsChangeActions
                agentId={target().agentId}
                change={target().change}
                calls={target().calls}
                onView={props.onOpenInstructions}
              />
            )}
          </Show>
          <time
            class={
              skillInstallCount(props.marker)
                ? "chat-action-marker-time chat-action-run-group-time"
                : "chat-action-marker-time"
            }
            datetime={props.marker.timestamp}
          >
            {formatMarkerTime(props.marker.timestamp, t, format)}
          </time>
          <Show when={props.marker.kind === "routine-run" && props.marker}>
            {(marker) => (
              <RoutineThreadLink
                routineName={marker().routineName}
                open={props.openRoutineThread?.(marker().routineId)}
              />
            )}
          </Show>
          <Show when={textMessage()}>
            {(marker) => (
              <AgentMessageTextToggle
                marker={marker()}
                agents={props.agents}
                onToggle={() => props.onToggleAgentMessage?.(marker().messageId)}
              />
            )}
          </Show>
        </MarkerContent>
        <Show when={openTextMessage()?.messageId}>
          {(messageId) => <div class="chat-action-message-text">{props.agentMessageText?.(messageId())}</div>}
        </Show>
      </div>
    </Marker>
  );
}

function AgentMessageTextToggle(props: {
  marker: AgentMessageMarkerModel;
  agents: AgentProfile[];
  onToggle: () => void;
}) {
  const { t } = useText();
  const expanded = () => props.marker.expanded === true;
  const name = () => counterpartName(props.marker, props.agents, t);
  const label = () => {
    if (props.marker.direction === "incoming") {
      return t(expanded() ? "chat.marker.hideMessageFrom" : "chat.marker.showMessageFrom", { name: name() });
    }
    return t(expanded() ? "chat.marker.hideMessageTo" : "chat.marker.showMessageTo", { name: name() });
  };
  const expandedState = () => (expanded() ? "true" : "false");
  const tap = () => (expanded() ? "close" : "open");
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      class="chat-action-history-toggle"
      type="button"
      aria-expanded={expandedState()}
      aria-label={label()}
      data-cuelume-tap={tap()}
      onClick={() => props.onToggle()}
    >
      <ChevronDown aria-hidden="true" />
    </Button>
  );
}

function agentName(agents: AgentProfile[], agentId: string | undefined, t: AppTranslate): string {
  return agents.find((agent) => agent.id === agentId)?.name ?? t("chat.marker.unavailableAgent");
}

function counterpartName(marker: AgentMessageMarkerModel, agents: AgentProfile[], t: AppTranslate): string {
  if (marker.direction === "incoming") return agentName(agents, marker.sourceAgentId, t);
  const recipients = marker.targetDeliveries;
  if (recipients.length !== 1) return t("chat.marker.agentCount", { count: recipients.length });
  return agentName(agents, recipients[0]?.agentId, t);
}

function HostedSiteTarget(props: {
  marker: Extract<ChatActionMarkerModel, { kind: "hosted-site" }>;
  onOpenHostedSite?: ((url: string) => void) | undefined;
}) {
  const { t } = useText();
  const name = () => props.marker.hostname ?? props.marker.title;
  const status = () => hostedSiteMarkerStatus(props.marker.status);
  const interactive = () =>
    props.marker.status === "succeeded" &&
    props.marker.action !== "delete" &&
    Boolean(props.marker.url) &&
    Boolean(props.onOpenHostedSite);
  const content = (
    <>
      <MarkerIcon>
        <Dynamic component={hostedSiteIcon(props.marker.status)} aria-hidden="true" />
      </MarkerIcon>
      <span class="chat-action-target-name">{name()}</span>
    </>
  );
  return (
    <Show
      when={interactive()}
      fallback={<span class={`chat-action-target chat-action-target-status-${status()}`}>{content}</span>}
    >
      <Button
        variant="ghost"
        type="button"
        class={`chat-action-target chat-action-target-status-${status()}`}
        aria-label={t("chat.marker.openSite", { name: name() })}
        onClick={() => {
          if (props.marker.url) props.onOpenHostedSite?.(props.marker.url);
        }}
      >
        {content}
      </Button>
    </Show>
  );
}

function AgentTarget(props: {
  marker: Extract<ChatActionMarkerModel, { kind: "agent-message" }>;
  agents: AgentProfile[];
  onSelectAgent: (agentId: string, tabId?: string) => void;
}) {
  const { t } = useText();
  const openSource = (agentId: string) => props.onSelectAgent(agentId, props.marker.senderTaskId ?? MAIN_THREAD_ID);
  const openRecipient = (agentId: string) => props.onSelectAgent(agentId, MAIN_THREAD_ID);
  const source = () => props.agents.find((agent) => agent.id === props.marker.sourceAgentId);
  const recipients = () => props.marker.targetDeliveries;
  const singleRecipient = () => {
    const delivery = recipients()[0];
    return delivery ? props.agents.find((agent) => agent.id === delivery.agentId) : undefined;
  };
  return (
    <Show
      when={props.marker.direction === "outgoing"}
      fallback={<AgentButton agent={source()} fallbackId={props.marker.sourceAgentId} onSelectAgent={openSource} />}
    >
      <Show
        when={recipients().length > 1}
        fallback={
          <AgentButton agent={singleRecipient()} fallbackId={recipients()[0]?.agentId} onSelectAgent={openRecipient} />
        }
      >
        <DropdownMenu.Root placement="bottom" gutter={8} modal={false}>
          <DropdownMenu.Trigger
            class="chat-action-target chat-action-agent-menu-trigger"
            style={agentTargetsStyle(
              recipients().map((delivery) => props.agents.find((agent) => agent.id === delivery.agentId)),
            )}
          >
            <span class="chat-action-avatar-stack" aria-hidden="true">
              <For each={recipients().slice(0, 3)}>
                {(delivery) => (
                  <AgentAvatar
                    agent={props.agents.find((agent) => agent.id === delivery.agentId)}
                    class="chat-action-agent-avatar"
                  />
                )}
              </For>
            </span>
            <span>{t("chat.marker.agentCount", { count: recipients().length })}</span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content class="chat-action-agent-menu">
            <For each={recipients()}>
              {(delivery) => {
                const agent = () => props.agents.find((candidate) => candidate.id === delivery.agentId);
                return (
                  <DropdownMenu.Item
                    class="chat-action-agent-menu-item"
                    disabled={!agent()}
                    onSelect={() => openRecipient(delivery.agentId)}
                  >
                    <AgentAvatar agent={agent()} class="chat-action-agent-avatar" />
                    <span class="chat-action-agent-menu-name">
                      {agent()?.name ?? t("chat.marker.unavailableAgent")}
                    </span>
                    <span class="chat-action-agent-menu-status">{deliveryStatusLabel(delivery.status, t)}</span>
                  </DropdownMenu.Item>
                );
              }}
            </For>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </Show>
    </Show>
  );
}

const LIST_ITEM_MARKER = /(\u{E000}\d+\u{E001})/u;

function RoutingTargets(props: {
  agentIds: string[];
  agents: AgentProfile[];
  list: AppFormat["list"];
  onSelectAgent: (agentId: string) => void;
}) {
  const shownFirst = new Set(untrack(() => props.agentIds));
  const parts = () => {
    const markers = props.agentIds.map((_, index) => `\u{E000}${index}\u{E001}`);
    return props
      .list(markers)
      .split(LIST_ITEM_MARKER)
      .flatMap((part): Array<{ agentId: string } | { text: string }> => {
        const agentId = props.agentIds[markers.indexOf(part)];
        if (agentId) return [{ agentId }];
        return part ? [{ text: part }] : [];
      });
  };
  return (
    <span class="chat-action-routing-targets">
      <For each={parts()}>
        {(part) =>
          "agentId" in part ? (
            <AgentButton
              agent={props.agents.find((agent) => agent.id === part.agentId)}
              fallbackId={part.agentId}
              onSelectAgent={props.onSelectAgent}
              class={shownFirst.has(part.agentId) ? undefined : "chat-action-target-entering"}
            />
          ) : (
            <span class="chat-action-routing-separator">{part.text}</span>
          )
        }
      </For>
    </span>
  );
}

function AgentButton(props: {
  agent: AgentProfile | undefined;
  fallbackId: string | undefined;
  onSelectAgent: (agentId: string) => void;
  class?: string | undefined;
}) {
  const { t } = useText();
  return (
    <Show
      when={props.agent}
      fallback={
        <span
          class={`chat-action-target chat-action-target-unavailable${props.class ? ` ${props.class}` : ""}`}
          title={props.fallbackId}
        >
          <AgentAvatar class="chat-action-agent-avatar" />
          <span>{t("chat.marker.unavailableAgent")}</span>
        </span>
      }
    >
      {(agent) => (
        <Button
          variant="ghost"
          type="button"
          class={`chat-action-target${props.class ? ` ${props.class}` : ""}`}
          style={agentTargetStyle(agent())}
          aria-label={t("chat.marker.openChat", { name: agent().name })}
          data-cuelume-tap="navigate"
          onClick={() => props.onSelectAgent(agent().id)}
        >
          <AgentAvatar agent={agent()} class="chat-action-agent-avatar" />
          <span>{agent().name}</span>
        </Button>
      )}
    </Show>
  );
}

function RoutineThreadLink(props: { routineName: string; open: (() => void) | undefined }) {
  const { t } = useText();
  return (
    <Show when={props.open}>
      {(open) => (
        <Button
          variant="ghost"
          size="xs"
          class="chat-action-routine-thread"
          type="button"
          aria-label={t("chat.marker.openRoutineThreadOf", { name: props.routineName })}
          onClick={() => open()()}
        >
          {t("chat.marker.openRoutineThread")}
        </Button>
      )}
    </Show>
  );
}

function RoutineTarget(props: {
  routineId: string;
  routineName: string;
  icon?: ReturnType<typeof statusIcon>;
  status?: ChatActionMarkerStatus;
  available: boolean;
  onOpenRoutine?: ((routine: { routineId: string; name: string }) => void) | undefined;
}) {
  const { t } = useText();
  return (
    <ActionTarget
      name={props.routineName}
      icon={props.icon ?? CalendarClock}
      status={props.status}
      available={props.available}
      actionLabel={t("chat.marker.openRoutine", { name: props.routineName })}
      onOpen={
        props.onOpenRoutine
          ? () => props.onOpenRoutine?.({ routineId: props.routineId, name: props.routineName })
          : undefined
      }
    />
  );
}

function ActionTarget(props: {
  name: string;
  icon: ReturnType<typeof statusIcon>;
  status?: ChatActionMarkerStatus | undefined;
  available: boolean;
  actionLabel: string;
  onOpen?: (() => void) | undefined;
}) {
  const { t } = useText();
  const interactive = () => props.available && Boolean(props.onOpen);
  const content = (
    <>
      <MarkerIcon>
        <Dynamic component={props.icon} aria-hidden="true" />
      </MarkerIcon>
      <span class="chat-action-target-name">{props.name}</span>
    </>
  );
  return (
    <Show
      when={interactive()}
      fallback={
        <span
          class={`chat-action-target chat-action-target-unavailable${props.status ? ` chat-action-target-status-${props.status}` : ""}`}
        >
          {content}
          <span class="sr-only">{t("chat.marker.unavailable")}</span>
        </span>
      }
    >
      <Button
        variant="ghost"
        type="button"
        class={`chat-action-target${props.status ? ` chat-action-target-status-${props.status}` : ""}`}
        aria-label={props.actionLabel}
        onClick={() => props.onOpen?.()}
      >
        {content}
      </Button>
    </Show>
  );
}

const SKILL_ACTION_LABELS = {
  created: "chat.marker.skill.created",
  revised: "chat.marker.skill.revised",
  installed: "chat.marker.skill.installed",
} as const satisfies Record<Extract<ChatActionMarkerModel, { kind: "skill-lifecycle" }>["action"], AppTextKey>;

function skillInstallCount(marker: SingleChatActionMarkerModel): number | undefined {
  if (marker.kind !== "skill-lifecycle") return undefined;
  const count = marker.installMessageIds?.length ?? 0;
  return count > 1 ? count : undefined;
}

function senderThread(
  marker: SingleChatActionMarkerModel,
  threadTitle: ((taskId: string) => string | undefined) | undefined,
) {
  if (marker.kind !== "agent-message" || marker.direction !== "incoming" || !marker.senderTaskId) return undefined;
  const title = threadTitle?.(marker.senderTaskId);
  return title ? { agentId: marker.sourceAgentId, taskId: marker.senderTaskId, title } : undefined;
}

function instructionsChange(
  marker: SingleChatActionMarkerModel,
  calls: AgentInstructionsFileCalls | undefined,
  onView: ((agentId: string) => void) | undefined,
) {
  if (marker.kind !== "instructions-change" || !marker.agentId || (!calls && !onView)) return undefined;
  return { agentId: marker.agentId, change: marker.change, calls };
}

function markerLabel(
  marker: SingleChatActionMarkerModel,
  t: AppTranslate,
  sourceText: (text: string) => string,
): string {
  if (marker.kind === "unavailable") return marker.label;
  if (
    marker.kind === "model-switch" ||
    marker.kind === "channel-change" ||
    marker.kind === "vault-change" ||
    marker.kind === "plan-continuation" ||
    marker.kind === "no-answer" ||
    marker.kind === "instructions-change" ||
    marker.kind === "sign-in-failure"
  )
    return sourceText(marker.text);
  if (marker.kind === "context-reset") return t("chat.marker.contextReset");
  if (marker.kind === "marketplace-suggestion") return t("chat.marker.marketplaceSuggestion");
  if (marker.kind === "setting-link") return t("chat.marker.settingLink");
  if (marker.kind === "google-apps-stop")
    return marker.stop === "limit"
      ? t("chat.marker.googleAppsLimit", { app: GOOGLE_APP_NAMES[marker.app] })
      : t("chat.marker.googleAppsCredits", { app: GOOGLE_APP_NAMES[marker.app] });
  if (marker.kind === "dashboard-page") return t("chat.marker.dashboardPage");
  if (marker.kind === "custom-widget")
    return marker.action === "created"
      ? t("chat.marker.customWidgetCreated", { name: marker.name })
      : t("chat.marker.customWidgetUpdated", { name: marker.name });
  if (marker.kind === "skill-suggestion") return t("chat.marker.skillSuggestion");
  if (marker.kind === "mcp-sign-in") return t("chat.marker.mcpSignIn");
  if (marker.kind === "server-install") return t("chat.marker.serverInstall");
  if (marker.kind === "skill-lifecycle") return t(SKILL_ACTION_LABELS[marker.action]);
  if (marker.kind === "agent-message") {
    if (marker.expectsReply)
      return marker.direction === "outgoing" ? t("chat.marker.messaged") : t("chat.marker.messageFrom");
    return marker.direction === "outgoing" ? t("chat.marker.informed") : t("chat.marker.updateFrom");
  }
  if (marker.kind === "channel-routing")
    return marker.action === "assigned" ? t("chat.marker.assignedTo") : t("chat.marker.continuingWith");
  if (marker.kind === "routine-lifecycle") {
    return marker.action === "created"
      ? t("chat.marker.routine.created")
      : marker.action === "updated"
        ? t("chat.marker.routine.updated")
        : t("chat.marker.routine.deleted");
  }
  if (marker.kind === "hosted-site") {
    if (marker.action === "publish") {
      if (marker.status === "running") return t("chat.marker.site.deploying");
      if (marker.status === "succeeded") return t("chat.marker.site.published");
      if (marker.status === "failed") return t("chat.marker.site.deployFailed");
      if (marker.status === "interrupted") return t("chat.marker.site.deployInterrupted");
      return t("chat.marker.site.deployCancelled");
    }
    if (marker.action === "replace") {
      if (marker.status === "running") return t("chat.marker.site.updating");
      if (marker.status === "succeeded") return t("chat.marker.site.updated");
      if (marker.status === "failed") return t("chat.marker.site.updateFailed");
      if (marker.status === "interrupted") return t("chat.marker.site.updateInterrupted");
      return t("chat.marker.site.updateCancelled");
    }
    if (marker.status === "running") return t("chat.marker.site.deleting");
    if (marker.status === "succeeded") return t("chat.marker.site.deleted");
    if (marker.status === "failed") return t("chat.marker.site.deleteFailed");
    if (marker.status === "interrupted") return t("chat.marker.site.deleteInterrupted");
    return t("chat.marker.site.deleteCancelled");
  }
  if (marker.status === "queued") return t("chat.marker.run.invoked");
  if (marker.status === "running") return t("chat.marker.run.running");
  if (marker.status === "needs-attention") return t("chat.marker.run.needsAttention");
  if (marker.status === "succeeded") return t("chat.marker.run.completed");
  if (marker.status === "failed") return t("chat.marker.run.failed");
  if (marker.status === "interrupted") return t("chat.marker.run.interrupted");
  return t("chat.marker.run.cancelled");
}

function agentTargetStyle(agent: AgentProfile | undefined): string | undefined {
  return agent
    ? `--chat-action-agent-color: ${avatarHeadColor(agent.avatarSeed, agent.avatarHue, agent.avatarColor ?? null)}`
    : undefined;
}

function agentTargetsStyle(agents: Array<AgentProfile | undefined>): string | undefined {
  const colors = agents.flatMap((agent) =>
    agent ? [avatarHeadColor(agent.avatarSeed, agent.avatarHue, agent.avatarColor ?? null)] : [],
  );
  const mixedColor = colors.reduce<string | undefined>((mix, color, index) => {
    if (!mix) return color;
    const previousColorsWeight = Math.round((index / (index + 1)) * 10_000) / 100;
    return `color-mix(in oklab, ${mix} ${previousColorsWeight}%, ${color})`;
  }, undefined);
  return mixedColor ? `--chat-action-agent-color: ${mixedColor}` : undefined;
}

function markerAccessibleLabel(
  marker: SingleChatActionMarkerModel,
  agents: AgentProfile[],
  list: AppFormat["list"],
  t: AppTranslate,
  sourceText: (text: string) => string,
): string {
  const label = markerLabel(marker, t, sourceText);
  if (
    marker.kind === "unavailable" ||
    marker.kind === "context-reset" ||
    marker.kind === "marketplace-suggestion" ||
    marker.kind === "setting-link" ||
    marker.kind === "google-apps-stop" ||
    marker.kind === "dashboard-page" ||
    marker.kind === "custom-widget" ||
    marker.kind === "mcp-sign-in" ||
    marker.kind === "server-install" ||
    marker.kind === "model-switch" ||
    marker.kind === "channel-change" ||
    marker.kind === "vault-change" ||
    marker.kind === "plan-continuation" ||
    marker.kind === "no-answer" ||
    marker.kind === "instructions-change" ||
    marker.kind === "sign-in-failure"
  )
    return label;
  if (marker.kind === "skill-lifecycle") {
    const count = skillInstallCount(marker);
    const named = t("chat.marker.accessible.named", { label, name: marker.skillName });
    if (!count) return named;
    return t("chat.marker.accessible.named", { label: named, name: t("chat.marker.agentCount", { count }) });
  }
  if (marker.kind === "skill-suggestion") return t("chat.marker.accessible.named", { label, name: marker.skillName });
  const unavailable = t("chat.marker.unavailableAgent");
  if (marker.kind === "agent-message") {
    const agent = counterpartName(marker, agents, t);
    return t("chat.marker.accessible.message", { label, agent, status: t(STATUS_LABELS[marker.status]) });
  }
  if (marker.kind === "channel-routing") {
    const names = marker.agentIds.map((id) => agents.find((candidate) => candidate.id === id)?.name ?? unavailable);
    return t("chat.marker.accessible.routing", { label, agent: list(names) });
  }
  if (marker.kind === "hosted-site")
    return t("chat.marker.accessible.named", { label, name: marker.hostname ?? marker.title });
  return t("chat.marker.accessible.named", { label, name: marker.routineName });
}

function hostedSiteMarkerStatus(
  status: Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["status"],
): ChatActionMarkerStatus {
  if (status === "running") return "in-progress";
  if (status === "succeeded") return "completed";
  return status;
}

function hostedSiteIcon(status: Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["status"]) {
  if (status === "running") return LoaderCircle;
  if (status === "succeeded") return Globe2;
  if (status === "failed") return X;
  return CirclePause;
}

function routineMarkerStatus(
  status: Extract<ChatActionMarkerModel, { kind: "routine-run" }>["status"],
): ChatActionMarkerStatus {
  if (status === "running") return "in-progress";
  if (status === "succeeded") return "completed";
  return status;
}

function deliveryStatusLabel(status: QueueDeliveryStatus, t: AppTranslate): string {
  if (status === "starting" || status === "running") return t(STATUS_LABELS["in-progress"]);
  return t(STATUS_LABELS[status]);
}

function statusIcon(status: ChatActionMarkerStatus) {
  if (status === "completed") return CircleCheck;
  if (status === "failed") return X;
  if (status === "cancelled" || status === "interrupted") return CirclePause;
  if (status === "partial" || status === "needs-attention" || status === "unavailable") return TriangleAlert;
  if (status === "in-progress") return LoaderCircle;
  if (status === "queued") return Clock3;
  return MessageCircle;
}

function formatMarkerTime(value: string, t: AppTranslate, format: AppFormat): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t("chat.marker.unknownTime");
  return formatChatTimestamp(date, format);
}

function markerRange(first: string, last: string, t: AppTranslate, format: AppFormat) {
  const finish = new Date(last);
  const day = finish.toDateString();
  const repeatDate =
    Number.isFinite(finish.valueOf()) && day === new Date(first).toDateString() && day !== new Date().toDateString();
  return t("chat.marker.runGroup.timeRange", {
    start: formatMarkerTime(first, t, format),
    end: repeatDate ? format.date(finish, { timeStyle: "short" }) : formatMarkerTime(last, t, format),
  });
}
