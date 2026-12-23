import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { installFakeAgent, xorCipher } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-lead-late-model-list-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-channel-lead-late-list-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const executable = join(root, "bin", "fake-acp-agent");
const MODEL = "slow/deep";
const SESSION_DELAY_MS = 3_000;
const PERSON = { id: "member-e2e", name: "Owner" };

process.env.HOME = home;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");
const { CustomAgentStore } = await import("../src/main/custom-agent-store");

interface Report {
  passed: boolean;
  error?: string;
  listedAtSend?: boolean;
  task?: { ownerAgentId: string | null; state: string; error: string | null };
  leadId?: string;
  coordinatorMessages?: string[];
  listedAfterTask?: boolean;
}
const report: Report = { passed: false };

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await installFakeAgent(executable, "custom-acp");
const customAgents = new CustomAgentStore({ path: join(root, "custom-agents.json"), cipher: xorCipher });
await runCauseEffect(customAgents.load());
await runCauseEffect(
  customAgents.save({
    id: "slow",
    name: "Slow",
    command: executable,
    args: ["--acp"],
    env: [
      { name: "FAKE_LOG", value: join(root, "slow.jsonl") },
      { name: "FAKE_TITLE", value: "Slow" },
      { name: "FAKE_MODELS", value: "1" },
      { name: "FAKE_SESSION_DELAY_MS", value: String(SESSION_DELAY_MS) },
    ],
    usagePrompt: null,
  }),
);

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const startService = () =>
  new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "acp",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "acp"),
    credentials: { ...NO_PROVIDER_CREDENTIALS, customAgents: () => customAgents.configs() },
  });
const listed = (service: InstanceType<typeof AgentService>) =>
  service.listModels().some((model) => model.provider === "acp" && model.id === MODEL);

let agents = startService();
try {
  await runCauseEffect(agents.initialize());
  await waitFor("the first full model list", () => listed(agents));
  const create = async (name: string) => {
    const agent = await runCauseEffect(
      agents.createAgent({
        name,
        description: "Checks channel routing while the custom agent lists its models.",
        avatarSeed: name.toLowerCase(),
        avatarHue: null,
        initialMessage: "Hello.",
        provider: "acp",
        model: MODEL,
      }),
    );
    await waitFor(
      `the first turn of ${name}`,
      () =>
        !agents
          .listQueue(agent.id)
          .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status)),
    );
    return agent;
  };
  const lead = await create("Lead");
  const writer = await create("Writer");
  report.leadId = lead.id;
  const channelId = randomUUID();
  await runCauseEffect(
    agents.channels.command(
      {
        type: "save",
        operationId: randomUUID(),
        channelId,
        draft: {
          name: "Team",
          title: "Late model list",
          instructions: "",
          members: [{ agentId: lead.id }, { agentId: writer.id }],
          leadAgentId: lead.id,
        },
      },
      PERSON,
    ),
  );

  await runCauseEffect(agents.stop());
  agents = startService();
  const restarted = agents;
  const initialized = runCauseEffect(restarted.initialize());
  await waitFor("the custom agent provider to be available", () =>
    restarted.getStatus().providers?.some((provider) => provider.id === "acp" && provider.state === "available"),
  );
  report.listedAtSend = listed(agents);
  assert.equal(report.listedAtSend, false, "The custom agent listed its models before the message, so no race ran.");
  const service = agents;
  await runCauseEffect(
    service.channels.command(
      {
        type: "send",
        operationId: randomUUID(),
        channelId,
        text: "Who can check the release notes?",
        recipientAgentId: null,
        replyToMessageId: null,
        attachmentDraftIds: [],
      },
      PERSON,
    ),
  );
  const task = await waitFor("the routed or stopped request", () =>
    service.channels.store
      .tasks(channelId)
      .find((item) => item.parentTaskId === null && (item.ownerAgentId !== null || item.state === "paused")),
  );
  report.task = { ownerAgentId: task.ownerAgentId, state: task.state, error: task.error };
  report.coordinatorMessages = service.channels.store
    .messages(channelId)
    .filter((entry) => entry.author.kind === "coordinator")
    .map((entry) => entry.message.text);
  await initialized;
  report.listedAfterTask = listed(service);
  assert.notEqual(task.state, "paused", `The request stopped: ${task.error}`);
  assert.equal(task.ownerAgentId, lead.id, "The lead did not take the request.");
  assert.ok(
    !report.coordinatorMessages.includes(sourceText("error.backend.channelLeadModelUnavailable")),
    "The coordinator said that the lead model is unavailable.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => undefined);
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
