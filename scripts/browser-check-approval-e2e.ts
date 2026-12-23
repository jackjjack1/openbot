import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type BrowserTab } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { installFakeAgent, readJsonl, waitForProvider } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/browser-check-approval-e2e");
const SITE = "shop.example.test";
const root = await mkdtemp(join(tmpdir(), "openbot-check-approval-"));
const home = join(root, "home");
const log = join(root, "agent.jsonl");
process.env.HOME = home;
process.env.XDG_CONFIG_HOME = join(home, ".config");
process.env.XDG_DATA_HOME = join(home, ".local/share");
process.env.XDG_CACHE_HOME = join(home, ".cache");
process.env.XDG_STATE_HOME = join(home, ".local/state");
mkdirSync(home, { recursive: true });
const executable = join(root, "bin", "opencode");
await installFakeAgent(executable, "opencode-takeover", { FAKE_LOG: log });
process.env.OPENBOT_OPENCODE_PATH = executable;

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const tabs: BrowserTab[] = [];
const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => tabs,
  toolCanUseTab: () => true,
  untriedCheckHost: () => `www.${SITE}`,
  beginTakeover: () => Effect.succeed(false),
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
const database = new OpenBotDatabase(join(root, "user-data"));
const store = new AgentStore(join(root, "user-data"), home, database);
const mailbox = new MailboxStore(join(root, "user-data"), store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  requestTimeoutMs: 5_000,
  preferredProvider: "opencode",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "opencode"),
});
const report: { passed: boolean; answers: string[]; memory?: string; error?: string } = { passed: false, answers: [] };

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Shopper",
      description: "Checks the approval of a security check.",
      avatarSeed: "shopper",
      avatarHue: null,
      initialMessage: "hello",
    }),
  );
  tabs.push({
    id: "tab-1",
    title: "Check",
    url: `https://www.${SITE}/login`,
    loading: false,
    ownerThreadId: agent.threadId,
    ownerAgentId: agent.id,
  });
  const idle = () =>
    !agents
      .listQueue(agent.id)
      .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
  const answers = async () =>
    (await readJsonl<{ event: string; answer: string }>(log)).filter((entry) => entry.event === "takeover");
  const ask = async () => {
    await waitForProvider("the agent to be idle", async () => idle());
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "ask-takeover" }));
  };
  const answered = async (count: number) => {
    await waitForProvider("the tool answer", async () => (await answers()).length === count);
    const answer = (await answers())[count - 1]?.answer ?? "";
    report.answers.push(answer);
    return answer;
  };
  const approval = async () => {
    await waitForProvider("the approval card", async () => agents.getRuntimeSnapshot().pendingApprovals.length === 1);
    const [card] = agents.getRuntimeSnapshot().pendingApprovals;
    assert(card);
    assert.match(card.reason ?? "", new RegExp(SITE.replaceAll(".", "\\."), "u"));
    return card.requestId;
  };

  await ask();
  await runCauseEffect(agents.respondToApproval({ requestId: await approval(), decision: "accept" }));
  assert.match(await answered(1), /The user allows you to solve/u);
  const [memory] = agents.listMemories(agent.id);
  assert(memory, "The approval saved no memory.");
  assert.equal(memory.site, SITE);
  assert.equal(memory.origin, "manual");
  report.memory = memory.text;

  await ask();
  await waitForProvider(
    "the takeover without an approval card",
    async () => agents.getRuntimeSnapshot().pendingBrowserTakeovers.length === 1,
  );
  assert.equal(agents.getRuntimeSnapshot().pendingApprovals.length, 0, "An approved site asked again.");
  const [takeover] = agents.getRuntimeSnapshot().pendingBrowserTakeovers;
  assert(takeover);
  await runCauseEffect(agents.respondToBrowserTakeover({ requestId: takeover.requestId, decision: "cancel" }));
  await answered(2);

  agents.deleteMemory({ agentId: agent.id, memoryId: memory.id });
  await ask();
  await runCauseEffect(agents.respondToApproval({ requestId: await approval(), decision: "decline" }));
  assert.match(await answered(3), /Do not try it yourself/u);
  assert.equal(agents.listMemories(agent.id).length, 0, "A decline saved a memory.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
