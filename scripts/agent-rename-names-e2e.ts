import assert from "node:assert/strict";
import { ChannelClient, connectChannelE2e, waitFor, writeReport } from "./channel-e2e-support";

const NAMES = { chief: "Captain", research: "Scout", builder: "Maker", launch: "Herald" } as const;
const EXPECTED = {
  agentChat: "Hold publication until @Scout closes the open claim.",
  groupChat: "Assigned to Maker.",
  groupChatAuthor: "Captain",
};
const UI_WAIT_MS = 30_000;

const session = await connectChannelE2e("agent-rename-names-e2e");
const { page } = session;
const client = new ChannelClient(page);
const before = await client.agents();
const originalName = (id: string) => before.find((agent) => agent.id === id)?.name;

const shown = async () => {
  const [agents, channels] = [await client.agents(), await client.list()];
  const channel = channels.find(({ id }) => id === "channel-launch-room");
  return {
    agentChat: agents.find(({ id }) => id === "launch")?.preview,
    groupChat: channel?.lastMessage?.text,
    groupChatAuthor: channel?.lastMessage?.authorName,
  };
};

const saveProfile = (id: string, name: string) =>
  page.evaluate(
    async (input) => {
      const agent = (await window.openbot.agent.listAgents()).find((candidate) => candidate.id === input.id);
      if (!agent) throw new Error(`The seeded agent ${input.id} is missing.`);
      await window.openbot.agent.saveProfile({
        operationId: crypto.randomUUID(),
        agentId: input.id,
        draft: {
          name: input.name,
          title: agent.title,
          description: agent.description,
          avatarSeed: agent.avatarSeed,
          avatarHue: agent.avatarHue ?? null,
          sectionId: null,
        },
      });
    },
    { id, name },
  );

type ShownNames = Awaited<ReturnType<typeof shown>>;
const report: { passed: boolean } & Partial<Record<"original" | "updateAgent" | "saveProfile", ShownNames>> = {
  passed: false,
};
try {
  const original = await shown();
  report.original = original;
  for (const [path, rename] of [
    ["updateAgent", (id: string, name: string) => client.update(id, { name })],
    ["saveProfile", saveProfile],
  ] as const) {
    for (const [id, name] of Object.entries(NAMES)) await rename(id, name);
    const renamed = await shown();
    report[path] = renamed;
    assert.deepEqual(renamed, EXPECTED, `${path} leaves an old name.`);
    const sidebar = page.getByRole("navigation", { name: "Chat list" });
    await waitFor(
      page,
      `${path}: the sidebar shows the new names`,
      () => sidebar.innerText(),
      (text) => text.includes(EXPECTED.agentChat) && text.includes(EXPECTED.groupChat),
      UI_WAIT_MS,
    );
    for (const id of Object.keys(NAMES)) await rename(id, originalName(id) ?? id);
    assert.deepEqual(await shown(), original, `${path}: the rename back leaves a new name.`);
  }
  report.passed = true;
} finally {
  for (const id of Object.keys(NAMES)) {
    const name = originalName(id);
    if (name) await client.update(id, { name }).catch(() => undefined);
  }
  writeReport("agent-rename-names-e2e", report);
  await session.close();
}

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
