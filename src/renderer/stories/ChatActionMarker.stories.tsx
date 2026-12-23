import type { FeedbackOutcome } from "@openbot/contracts/feedback";
import type { WithdrawFeedbackStatus } from "@openbot/contracts/ipc";
import { Heading, Text } from "@openbot/ui";
import type { AgentMessage, AgentProfile, ChatActionMarkerModel } from "@openbot/ui/data";
import { ChatActionMarker } from "@openbot/ui/features/conversation/ChatActionMarker";
import { createSignal, For } from "solid-js";
import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { AgentSkillsModal } from "../src/features/conversation/AgentSkillsModal";
import { groupRoutineRunMarkers } from "../src/features/conversation/routine-run-timeline";

const agents: AgentProfile[] = [
  agent("research", "Research"),
  agent("sales", "Sales"),
  agent("social", "OpenBot SM manager for very long names"),
];
const onSelectAgent = fn();
const onOpenRoutine = fn();
const onOpenHostedSite = fn();
const onSignInProvider = fn();

const meta = {
  title: "Conversation/Chat Action Marker",
  component: ChatActionMarker,
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta<typeof ChatActionMarker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllStates: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Chat action markers
      </Heading>
      <Text tone="secondary">Agent actions and permanent routine history use one marker.</Text>
      <section class="chat-primitives-gallery chat-action-marker-gallery" aria-label="Chat action marker states">
        <ChatActionMarker
          marker={agentMarker(
            [
              { agentId: "research", status: "completed" },
              { agentId: "sales", status: "running" },
            ],
            "in-progress",
          )}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <ChatActionMarker
          marker={{
            ...agentMarker([{ agentId: "chief", status: "completed" }], "completed"),
            direction: "incoming",
            sourceAgentId: "research",
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <ChatActionMarker
          marker={{ ...agentMarker([{ agentId: "sales", status: "completed" }], "completed"), expectsReply: false }}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <ChatActionMarker
          marker={{
            ...agentMarker([{ agentId: "chief", status: "completed" }], "completed"),
            direction: "incoming",
            sourceAgentId: "research",
            expectsReply: false,
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <SkillMarkers />
        {routineStatuses.map((status) => (
          <ChatActionMarker
            marker={routineMarker(status)}
            agents={agents}
            onSelectAgent={onSelectAgent}
            onOpenRoutine={onOpenRoutine}
            routineRunFailure={(runId) =>
              runId === "run-failed" ? "The calendar service did not answer, so the brief has no meetings." : undefined
            }
          />
        ))}
        <ChatActionMarker
          marker={{ ...routineMarker("failed"), runId: "run-failed-long" }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onOpenRoutine={onOpenRoutine}
          routineRunFailure={() => longRunError}
        />
        {routineActions.map((action) => (
          <ChatActionMarker
            marker={lifecycleMarker(action)}
            agents={agents}
            routineAvailable={action !== "deleted"}
            onSelectAgent={onSelectAgent}
            onOpenRoutine={onOpenRoutine}
          />
        ))}
        {siteActions.flatMap((action) =>
          siteStatuses.map((status) => (
            <ChatActionMarker
              marker={siteMarker(action, status)}
              agents={agents}
              onSelectAgent={onSelectAgent}
              onOpenHostedSite={onOpenHostedSite}
            />
          )),
        )}
        <ChatActionMarker
          marker={{ kind: "unavailable", label: "Action unavailable", timestamp: timestamp }}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <ChatActionMarker marker={{ kind: "context-reset", timestamp }} agents={agents} onSelectAgent={onSelectAgent} />
        <ChatActionMarker
          marker={{
            kind: "sign-in-failure",
            provider: "claude",
            text: "Your Claude sign-in expired. Sign in again to continue.",
            timestamp,
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onSignInProvider={onSignInProvider}
        />
      </section>
    </main>
  ),
};

export const CompactAndUnavailable: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Compact markers
      </Heading>
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Compact chat action markers">
        <ChatActionMarker
          marker={{
            ...routineMarker("needs-attention"),
            routineName: "Portfolio review with a long unavailable routine name",
          }}
          agents={agents}
          routineAvailable={false}
          onSelectAgent={onSelectAgent}
          onOpenRoutine={onOpenRoutine}
        />
        <ChatActionMarker
          marker={agentMarker([{ agentId: "missing", status: "failed" }], "failed")}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
        <ChatActionMarker
          marker={{
            ...siteMarker("publish", "running"),
            title: "A very long public launch page title that must remain compact in a narrow conversation",
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onOpenHostedSite={onOpenHostedSite}
        />
      </section>
    </main>
  ),
};

export const AgentRecipientsMenu: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Recipient menu
      </Heading>
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Chat marker recipient menu">
        <ChatActionMarker
          marker={agentMarker(
            [
              { agentId: "research", status: "completed" },
              { agentId: "social", status: "completed" },
              { agentId: "sales", status: "running" },
            ],
            "in-progress",
          )}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
      </section>
    </main>
  ),
};

export const ReducedMotion: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Reduced motion marker
      </Heading>
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Reduced motion chat marker">
        <ChatActionMarker
          marker={siteMarker("replace", "running")}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onOpenHostedSite={onOpenHostedSite}
        />
      </section>
    </main>
  ),
  parameters: { chromatic: { prefersReducedMotion: "reduce" } },
};

function FeedbackSentStory(props: {
  withdrawn: boolean;
  outcome?: FeedbackOutcome;
  result?: WithdrawFeedbackStatus;
  remote?: boolean;
}) {
  return (
    <main class="foundation-story">
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Feedback sent card">
        <ChatActionMarker
          marker={{
            kind: "feedback-sent",
            messageId: "feedback-card",
            title: "The chat stops scrolling after a long reply",
            number: 5712,
            url: "https://github.com/openbot-hub/openbot/issues/5712",
            withdrawn: props.withdrawn,
            outcome: props.outcome ?? null,
            timestamp: "2026-11-08T10:02:00.000Z",
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onWithdrawFeedback={
            props.remote
              ? undefined
              : () =>
                  new Promise<WithdrawFeedbackStatus>((resolve) =>
                    setTimeout(() => resolve(props.result ?? "withdrawn"), 1200),
                  )
          }
          onRequestFeedbackChange={() => {}}
        />
      </section>
    </main>
  );
}

export const FeedbackSent: Story = { render: () => <FeedbackSentStory withdrawn={false} /> };

export const FeedbackSentRemoveFails: Story = {
  render: () => <FeedbackSentStory withdrawn={false} result="unavailable" />,
};

export const FeedbackSentJoinedServer: Story = { render: () => <FeedbackSentStory withdrawn={false} remote /> };

export const FeedbackKnown: Story = {
  render: () => <FeedbackSentStory withdrawn={false} outcome={{ kind: "known", original: 4210 }} />,
};

export const FeedbackKnownWithoutIssue: Story = {
  render: () => <FeedbackSentStory withdrawn={false} outcome={{ kind: "known", original: null }} />,
};

export const FeedbackDone: Story = {
  render: () => <FeedbackSentStory withdrawn={false} outcome={{ kind: "done", version: "0.94.0" }} />,
};

export const FeedbackDoneWithoutVersion: Story = {
  render: () => <FeedbackSentStory withdrawn={false} outcome={{ kind: "done", version: null }} />,
};

export const FeedbackWithdrawn: Story = { render: () => <FeedbackSentStory withdrawn /> };

function OlderRoutineRunStory() {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Routine run from an older host
      </Heading>
      <Text tone="secondary">
        A run without a routine card uses the card row. The chevron shows or hides the messages of the run.
      </Text>
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Routine run from an older host">
        <ChatActionMarker
          marker={{
            ...routineMarker("succeeded"),
            runId: "run-summary",
            expanded: expanded(),
            previousTransitions: [
              { status: "queued", timestamp: "2026-09-01T07:58:00.000Z" },
              { status: "running", timestamp: "2026-09-01T07:58:10.000Z" },
            ],
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onOpenRoutine={onOpenRoutine}
          onToggleRoutineRun={() => setExpanded((open) => !open)}
        />
      </section>
    </main>
  );
}

export const RoutineRunSummary: Story = { render: () => <OlderRoutineRunStory /> };

export const RoutineRunGroup: Story = {
  render: () => {
    const title = "Routine run group";
    const markers = groupRoutineRunMarkers(watchMessages()).flatMap(({ actionMarker }) => actionMarker ?? []);
    return (
      <main class="foundation-story">
        <Heading as="h1" size="lg">
          {title}
        </Heading>
        <Text tone="secondary">
          Open either group to see the completed runs. The failed run stays between the groups.
        </Text>
        <section aria-label={title} class="chat-primitives-stage chat-primitives-stage-narrow">
          <For each={markers}>
            {(marker) => (
              <ChatActionMarker
                agents={agents}
                marker={marker}
                onOpenRoutine={onOpenRoutine}
                onSelectAgent={onSelectAgent}
              />
            )}
          </For>
        </section>
      </main>
    );
  },
};

const LONG_ROUTINE_NAMES = [
  "Deploy check",
  "Error budget",
  "Queue depth",
  "Cert expiry",
  "Disk space",
  "Backup verify",
];
const LONG_ROUTINE_FAILED_RUNS = new Set([7, 31]);

function longRoutineRuns(): Extract<ChatActionMarkerModel, { kind: "routine-run-cards" }> {
  const runs = Array.from({ length: 40 }, (_, index) => {
    const routineName = LONG_ROUTINE_NAMES[index % LONG_ROUTINE_NAMES.length] ?? "Deploy check";
    const marker: Extract<ChatActionMarkerModel, { kind: "routine-run" }> = {
      ...routineMarker(LONG_ROUTINE_FAILED_RUNS.has(index) ? "failed" : "succeeded"),
      routineId: `routine-${index % LONG_ROUTINE_NAMES.length}`,
      runId: `long-run-${index}`,
      routineName,
      card: true,
      timestamp: new Date(Date.parse(timestamp) + index * 5 * 60_000).toISOString(),
    };
    return { id: `long-card-${index}`, marker };
  });
  return { kind: "routine-run-cards", runs, timestamp };
}

export const RoutineRunCardsLong: Story = {
  render: () => {
    const title = "Long routine run group";
    return (
      <main class="foundation-story">
        <Heading as="h1" size="lg">
          {title}
        </Heading>
        <Text tone="secondary">
          Open the group of 40 finished runs. The list shows one line for each of the 5 newest runs. "Show earlier runs"
          at the top adds 10 more.
        </Text>
        <section aria-label={title} class="chat-primitives-stage chat-primitives-stage-narrow">
          <ChatActionMarker
            agents={agents}
            marker={longRoutineRuns()}
            onOpenRoutine={onOpenRoutine}
            onSelectAgent={onSelectAgent}
            routineRunFailure={() => "The check did not finish in time."}
          />
        </section>
      </main>
    );
  },
};

export const AgentMessageGroup: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Agent message group
      </Heading>
      <Text tone="secondary">Consecutive messages with other agents show as one row that opens.</Text>
      <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Agent message group">
        <ChatActionMarker
          marker={{
            kind: "agent-message-group",
            timestamp,
            messages: [
              { id: "group-1", marker: agentMarker([{ agentId: "research", status: "completed" }], "completed") },
              {
                id: "group-2",
                marker: {
                  ...agentMarker([{ agentId: "chief", status: "completed" }], "completed"),
                  direction: "incoming",
                  sourceAgentId: "research",
                },
              },
              {
                id: "group-3",
                marker: agentMarker(
                  [
                    { agentId: "sales", status: "completed" },
                    { agentId: "social", status: "running" },
                  ],
                  "in-progress",
                ),
              },
            ],
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
        />
      </section>
    </main>
  ),
};

export const AgentMessageText: Story = {
  render: () => {
    const [open, setOpen] = createSignal(true);
    return (
      <main class="foundation-story">
        <Heading as="h1" size="lg">
          Agent message text
        </Heading>
        <Text tone="secondary">The chevron of an agent message opens its text under the marker.</Text>
        <section class="chat-primitives-stage chat-primitives-stage-narrow" aria-label="Agent message text">
          <ChatActionMarker
            marker={{ ...agentMarker([{ agentId: "research", status: "completed" }], "completed"), expanded: open() }}
            agents={agents}
            onSelectAgent={onSelectAgent}
            onToggleAgentMessage={() => setOpen((value) => !value)}
            agentMessageText={() => <Text>Which launch sources are still not confirmed?</Text>}
          />
        </section>
      </main>
    );
  },
};

export const RoutineCards: Story = {
  render: () => (
    <main class="foundation-story">
      <section class="chat-primitives-gallery chat-action-marker-gallery" aria-label="Routine cards">
        {routineStatuses.map((status) => (
          <ChatActionMarker
            marker={{
              ...routineMarker(status),
              card: true,
              routineName:
                status === "running"
                  ? "Morning brief for the customer support team and account managers"
                  : "Morning brief",
            }}
            agents={agents}
            routineAvailable
            onSelectAgent={onSelectAgent}
            onOpenRoutine={onOpenRoutine}
            routineRunFailure={() => "The calendar service did not answer."}
            routineCard={() => ({
              progress: status === "running" ? "Reading the calendar" : undefined,
              request: status === "needs-attention" ? "question" : undefined,
              question: status === "needs-attention" ? "Which calendar should I use?" : undefined,
              details: () => ({
                instruction: "Prepare a list of meetings for today.",
                steps: status === "queued" ? [] : [{ id: "calendar", text: "Check the team calendar" }],
                answer: status === "succeeded" ? "Your first meeting starts at 10 AM." : undefined,
              }),
              onOpenThread: fn(),
              onStop: status === "queued" || status === "running" || status === "needs-attention" ? fn() : undefined,
            })}
          />
        ))}
      </section>
    </main>
  ),
};

const timestamp = "2026-09-01T08:00:00.000Z";
const routineStatuses: Array<Extract<ChatActionMarkerModel, { kind: "routine-run" }>["status"]> = [
  "queued",
  "running",
  "needs-attention",
  "succeeded",
  "failed",
  "interrupted",
  "cancelled",
];
const routineActions: Array<Extract<ChatActionMarkerModel, { kind: "routine-lifecycle" }>["action"]> = [
  "created",
  "updated",
  "deleted",
];
const siteActions: Array<Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["action"]> = [
  "publish",
  "replace",
  "delete",
];
const siteStatuses: Array<Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["status"]> = [
  "running",
  "succeeded",
  "failed",
  "interrupted",
  "cancelled",
];

function agentMarker(
  targetDeliveries: Extract<ChatActionMarkerModel, { kind: "agent-message" }>["targetDeliveries"],
  status: Extract<ChatActionMarkerModel, { kind: "agent-message" }>["status"],
): Extract<ChatActionMarkerModel, { kind: "agent-message" }> {
  return {
    kind: "agent-message",
    direction: "outgoing",
    sourceAgentId: "chief",
    targetDeliveries,
    status,
    timestamp,
    messageId: "message-1",
    replyToMessageId: null,
    expectsReply: true,
  };
}

const longRunError = `Provider request failed: 529 overloaded_error. ${"The service is busy now. Try the request again later. ".repeat(12)}request_id=req_011CXa9`;

function routineMarker(
  status: Extract<ChatActionMarkerModel, { kind: "routine-run" }>["status"],
): Extract<ChatActionMarkerModel, { kind: "routine-run" }> {
  return {
    kind: "routine-run",
    sourceAgentId: "chief",
    routineId: "routine-1",
    runId: `run-${status}`,
    routineName: "Morning brief",
    status,
    timestamp,
  };
}

function watchMessages(): AgentMessage[] {
  return ["17:15", "17:30", "17:45", "18:00", "18:15", "18:30", "18:45"].map((time): AgentMessage => {
    const id = `watch-${time}`;
    const at = `2026-09-01T${time}:00.000Z`;
    const marker = routineMarker(time === "18:15" ? "failed" : "succeeded");
    return {
      id,
      time,
      author: "agent",
      body: "",
      actionMarker: {
        ...marker,
        runId: id,
        routineName: "Watchdog",
        routineId: "routine-watch",
        sourceAgentId: "research",
        timestamp: at,
        previousTransitions: [{ timestamp: at, status: "running" }],
      },
    };
  });
}

function lifecycleMarker(
  action: Extract<ChatActionMarkerModel, { kind: "routine-lifecycle" }>["action"],
): Extract<ChatActionMarkerModel, { kind: "routine-lifecycle" }> {
  return {
    kind: "routine-lifecycle",
    action,
    sourceAgentId: "chief",
    routineId: "routine-1",
    routineName: "Morning brief",
    status: "completed",
    timestamp,
  };
}

function siteMarker(
  action: Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["action"],
  status: Extract<ChatActionMarkerModel, { kind: "hosted-site" }>["status"],
): Extract<ChatActionMarkerModel, { kind: "hosted-site" }> {
  const hasPublishedSite = action !== "publish" || status === "succeeded";
  return {
    kind: "hosted-site",
    sourceAgentId: "chief",
    action,
    status,
    operationId: `${action}-${status}`,
    siteId: hasPublishedSite ? "site-1" : null,
    title: "Launch page",
    hostname: hasPublishedSite ? "launch-page-23456789ab.openbot.site" : null,
    url: hasPublishedSite ? "https://launch-page-23456789ab.openbot.site" : null,
    timestamp,
  };
}

function agent(id: string, name: string): AgentProfile {
  return {
    id,
    name,
    title: name,
    description: "",
    notifications: true,
    provider: "codex",
    model: "gpt-5.6-luna",
    reasoningEffort: "medium",
    threadId: null,
    avatarSeed: id,
    avatarHue: null,
    avatarUrl: null,
    time: "",
    preview: "",
  };
}

export const MessageDates: Story = {
  render: () => (
    <main class="foundation-story">
      <Heading as="h1" size="lg">
        Daily routine history
      </Heading>
      {[1, 0].map((daysAgo) => {
        const date = new Date();
        date.setDate(date.getDate() - daysAgo);
        return (
          <ChatActionMarker
            marker={{ ...routineMarker("succeeded"), timestamp: date.toISOString() }}
            agents={agents}
            onSelectAgent={onSelectAgent}
            onOpenRoutine={onOpenRoutine}
          />
        );
      })}
    </main>
  ),
};

function SkillMarkers() {
  const [selected, setSelected] = createSignal<{ skillId: string } | null>(null);
  return (
    <>
      {(["created", "revised", "installed"] as const).map((action) => (
        <ChatActionMarker
          marker={{
            kind: "skill-lifecycle",
            action,
            skillId: "skill-release-notes",
            revision: 2,
            skillName: "Release notes",
            timestamp: "2026-09-13T12:00:00Z",
          }}
          agents={agents}
          onSelectAgent={onSelectAgent}
          onOpenSkill={setSelected}
        />
      ))}
      <ChatActionMarker
        marker={{
          kind: "skill-lifecycle",
          action: "installed",
          skillId: "skill-release-notes",
          revision: 3,
          skillName: "Release notes",
          timestamp: "2026-09-13T12:01:00Z",
          installMessageIds: Array.from({ length: 38 }, (_, index) => `install-${index}`),
        }}
        agents={agents}
        onSelectAgent={onSelectAgent}
        onOpenSkill={setSelected}
      />
      <AgentSkillsModal
        open={Boolean(selected())}
        selectionRequest={selected()}
        agentId="chief"
        agentName="Chief"
        agentProvider="claude"
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        onCountChange={() => {}}
      />
    </>
  );
}
