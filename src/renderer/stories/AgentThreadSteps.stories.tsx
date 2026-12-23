import type { AgentTask } from "@openbot/contracts/ipc";
import type { AgentMessage } from "@openbot/ui/data";
import type { AgentStep } from "@openbot/ui/features/conversation/AgentSteps";
import { AgentThreadView } from "@openbot/ui/features/conversation/threads/AgentThreadView";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { STORY_AGENT } from "./fixtures";
import "./agent-threads-story.css";

interface ThreadStepsArgs {
  messages: AgentMessage[];
  steps: AgentStep[];
  answerId: string | null;
  running: boolean;
}

const task: AgentTask = {
  id: "thread-steps",
  agentId: STORY_AGENT.id,
  threadId: "thread-steps",
  origin: "user",
  title: "Release plan",
  state: "running",
  outcome: null,
  hold: null,
  activeTurnId: "thread-steps-turn",
  progress: null,
  error: null,
  queuedMessages: [],
  createdAt: "2026-08-19T10:00:00.000Z",
  updatedAt: "2026-08-19T10:00:00.000Z",
  closedAt: null,
};
const idleTask: AgentTask = { ...task, state: "idle", activeTurnId: null };
const noAction = () => undefined;

function ThreadSteps(props: ThreadStepsArgs) {
  const shownTask = () => (props.running ? task : idleTask);
  const activeSteps = () => (props.answerId === null ? props.steps : []);
  return (
    <div class="agent-threads-story" style={{ display: "flex", "flex-direction": "column" }}>
      <AgentThreadView
        task={shownTask()}
        limit={4}
        agent={STORY_AGENT}
        agents={[STORY_AGENT]}
        messages={props.messages}
        draft=""
        activeSteps={activeSteps()}
        stepsAbove={(messageId) => (messageId === props.answerId ? props.steps : undefined)}
        stepsOpenByDefault
        onDraftChange={noAction}
        onSend={async () => true}
        onStop={noAction}
        onOpenLink={noAction}
        onPreview={noAction}
        onAttachmentAction={noAction}
        onRespondApproval={async () => true}
      />
    </div>
  );
}

const meta = {
  title: "Conversation/Agent thread steps",
  component: ThreadSteps,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ThreadSteps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StepsBecomeAnswer: Story = {
  args: {
    messages: [{ id: "ask", author: "you", kind: "text", time: "10:00", body: "Check the release plan." }],
    steps: [{ id: "step-1", kind: "thinking", text: "Reading the plan" }],
    answerId: null,
    running: true,
  },
};
