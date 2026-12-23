import { Checkbox, Heading } from "@openbot/ui";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { agentTint } from "@openbot/ui/features/agents/agent-tint";
import { createSignal, For } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";

const meta = {
  title: "Foundations/Checkbox",
  component: Checkbox,
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta<typeof Checkbox>;
export default meta;
type Story = StoryObj<typeof meta>;

const AGENTS = [
  { id: "chief", name: "Chief of Staff", avatarSeed: "chief", avatarHue: 245, avatarColor: null, avatarUrl: null },
  { id: "launch", name: "Launch Desk", avatarSeed: "launch", avatarHue: 320, avatarColor: null, avatarUrl: null },
  { id: "builder", name: "Builder", avatarSeed: "builder", avatarHue: 30, avatarColor: null, avatarUrl: null },
  { id: "ledger", name: "Ledger", avatarSeed: "ledger", avatarHue: null, avatarColor: "#34479c", avatarUrl: null },
] as const;

const ROW = { display: "flex", "align-items": "center", gap: "10px" } as const;

export const Gallery: Story = {
  args: {},
  render: () => {
    const [picked, setPicked] = createSignal<readonly string[]>(["chief", "ledger"]);
    const all = () => picked().length === AGENTS.length;
    const toggle = (id: string, on: boolean) =>
      setPicked((current) => (on ? [...current, id] : current.filter((one) => one !== id)));
    return (
      <main class="foundation-story">
        <Heading as="h1" size="lg">
          Checkboxes
        </Heading>
        <div class="foundation-story-stack" style={{ "max-width": "440px" }}>
          <div style={{ ...ROW, gap: "16px" }}>
            <Checkbox aria-label="Off" />
            <Checkbox defaultChecked aria-label="On" />
            <Checkbox mixed aria-label="Mixed" />
            <Checkbox disabled aria-label="Disabled off" />
            <Checkbox disabled defaultChecked aria-label="Disabled on" />
          </div>
          <label for="checkbox-story-all" style={ROW}>
            <Checkbox
              id="checkbox-story-all"
              checked={all()}
              mixed={!all() && picked().length > 0}
              onChange={(event) => setPicked(event.currentTarget.checked ? AGENTS.map((agent) => agent.id) : [])}
            />
            All agents
          </label>
          <For each={AGENTS}>
            {(agent) => (
              <label for={`checkbox-story-${agent.id}`} style={ROW}>
                <Checkbox
                  id={`checkbox-story-${agent.id}`}
                  checked={picked().includes(agent.id)}
                  tint={agentTint(agent)}
                  onChange={(event) => toggle(agent.id, event.currentTarget.checked)}
                />
                <AgentAvatar agent={agent} />
                {agent.name}
              </label>
            )}
          </For>
        </div>
      </main>
    );
  },
};
