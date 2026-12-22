import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";
import { installFakeAgent } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/antigravity-wake-restart-e2e");
const PROVIDER = "antigravity";
const REQUEST = "WAIT-TEXT-WAKE-HANG";
const REPLY = "The report is ready: 3 files changed.";
const hostRoot = process.env.WAKE_RESTART_ROOT;
const root = hostRoot ?? (await mkdtemp(join(tmpdir(), "openbot-antigravity-wake-restart-")));
const userData = join(root, "user-data");
const home = join(root, "home");
const executable = join(root, "bin", "antigravity");
const logPath = join(root, "agent.jsonl");

process.env.HOME = home;
process.env.GEMINI_HOME = join(home, ".gemini");
process.env.OPENBOT_ANTIGRAVITY_PATH = executable;
mkdirSync(home, { recursive: true });
if (hostRoot === undefined) await installFakeAgent(executable, "antigravity-reply-before-step", { FAKE_LOG: logPath });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function startHost() {
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: PROVIDER,
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== PROVIDER),
    cacheExpiryCompaction: () => false,
  });
  return { database, store, agents };
}

const logged = (event: string): boolean =>
  existsSync(logPath) &&
  completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .some((line) => JSON.parse(line).event === event);

if (hostRoot !== undefined) {
  const { agents } = startHost();
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Wake restart",
      description: "Checks a restart after a wake.",
      avatarSeed: "wake-restart",
      avatarHue: null,
      initialMessage: "First message.",
      provider: PROVIDER,
      model: "gemini-fake",
    }),
  );
  await waitFor("the first turn to end", () =>
    agents.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
  );
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: REQUEST }));
  await new Promise(() => {});
}

const report: { passed: boolean; status?: string; messages?: string[][]; error?: string } = { passed: false };
const child = spawn(process.execPath, [import.meta.filename], {
  env: { ...process.env, WAKE_RESTART_ROOT: root },
  stdio: "ignore",
});
const exited = new Promise((done) => child.once("exit", done));
try {
  await waitFor("the woken agent to work", () => logged("working-after-wake"), 60_000);
  await new Promise((done) => setTimeout(done, 1_000));
  child.kill("SIGKILL");
  await exited;

  const { database, store, agents } = startHost();
  try {
    await runCauseEffect(agents.initialize());
    const agent = store.list()[0];
    if (!agent?.threadId) throw new Error("The agent has no chat thread.");
    const threadId = agent.threadId;
    const delivery = await waitFor("the request to settle after the restart", () =>
      agents
        .listQueue(agent.id)
        .deliveries.find(
          (item) => item.text === REQUEST && ["completed", "failed", "interrupted"].includes(item.status),
        ),
    );
    report.status = delivery.status;
    const { messages } = database.readConversationPage(agent.id, threadId, { type: "latest" }, 200);
    report.messages = messages.map((message) => [message.author, message.itemType ?? "", message.text]);
    assert.equal(delivery.status, "completed", "The agent must continue its work after the restart.");
    assert.ok(
      messages.some((message) => message.text === REPLY && message.itemType === "final_answer"),
      "The reply after the restart must show.",
    );
  } finally {
    await runCauseEffect(agents.stop());
    database.close();
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
