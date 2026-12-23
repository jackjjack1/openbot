import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type QueueDeliveryStatus } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { AgentClient } from "../src/backend/agent-client";
import { installFakeAgent, readJsonl, startThread, stopClients } from "./provider-fakes/host";

const out = resolve(import.meta.dirname, "../.openbot-build/acp-provider-exit-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-acp-provider-exit-"));
process.env.HOME = root;
const executable = join(root, "opencode");
process.env.OPENBOT_OPENCODE_PATH = executable;

const { AgentService } = await import("../src/backend/agent-service");
const { AgentProcessExitError, ProviderExitedBeforeStartError } = await import("../src/backend/agent-client");
const { AgentStore } = await import("../src/backend/agent-store");
const { ProviderAccountStore } = await import("../src/backend/agent/provider-account-store");
const { CustomAcpAgentsClient } = await import("../src/backend/custom-acp-agents-client");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { WORKSPACE_ONLY_HINT } = await import("../src/backend/process-confinement");
const { requireProviderDriver } = await import("../src/backend/provider-drivers");

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  prepareSecret: unused,
  beginTakeover: unused,
  endTakeover: () => {},
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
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

async function run(
  scenario:
    | "once"
    | "always"
    | "sent"
    | "resume"
    | "held-errors"
    | "held-output"
    | "own-process"
    | "limit"
    | "broken"
    | "broken-second"
    | "repaired",
) {
  const home = join(root, scenario);
  const userData = join(home, "user-data");
  const log = join(home, "requests.jsonl");
  const accountsRoot = join(home, "accounts");
  const provider = scenario === "own-process" ? "grok" : "opencode";
  const program = provider === "grok" ? join(home, "grok") : executable;
  await mkdir(home);
  if (provider === "grok") process.env.OPENBOT_GROK_PATH = program;
  await installFakeAgent(program, "acp-provider-exit", {
    FAKE_LOG: log,
    FAKE_AGENTS_ROOT: join(home, "OpenBot", "Agents"),
    FAKE_ACCOUNTS_ROOT: accountsRoot,
    FAKE_SCENARIO: scenario,
  });
  const second = scenario === "once" || scenario === "broken-second";
  if (second) {
    const grok = join(home, "grok");
    process.env.OPENBOT_GROK_PATH = grok;
    await installFakeAgent(grok, "acp-provider-exit", { FAKE_LOG: log, FAKE_SCENARIO: "catalog" });
  }
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const providerAccounts = new ProviderAccountStore(join(userData, "accounts.json"), accountsRoot);
  await runCauseEffect(providerAccounts.load());
  const account = provider === "grok" ? await runCauseEffect(providerAccounts.create(provider)) : null;
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    providerAccounts,
    preferredProvider: provider,
    offProviders: AGENT_PROVIDERS.filter((id) => id !== provider && !(second && id === "grok")),
  });
  const errors: string[] = [];
  agents.on("event", (event) => {
    if (event.type === "error" && event.agentId) errors.push(event.code);
  });
  try {
    await runCauseEffect(agents.initialize());
    const agent = await runCauseEffect(
      agents.createAgent({
        name: "Exit check",
        description: "Checks message delivery.",
        avatarSeed: "exit-check",
        avatarHue: null,
        initialMessage: "Check once.",
      }),
    );
    const deadline = Date.now() + 45_000;
    async function waitForDelivery(index: number): Promise<QueueDeliveryStatus> {
      const first = mailbox.listQueue(agent.id).deliveries[index];
      assert.ok(first);
      for (;;) {
        const deliveries = mailbox.listQueue(agent.id).deliveries;
        assert.equal(deliveries.length, index + 1);
        const delivery = deliveries[index];
        assert.ok(delivery);
        assert.equal(delivery.id, first.id);
        assert.equal(delivery.messageId, first.messageId);
        if (["completed", "failed", "interrupted"].includes(delivery.status)) return delivery.status;
        if (Date.now() > deadline) throw new Error(`The ${scenario} delivery did not finish.`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    let status = await waitForDelivery(0);
    if (scenario === "resume" || account) {
      assert.equal(status, "completed");
      if (account) await runCauseEffect(agents.updateAgent({ agentId: agent.id, providerAccountId: account.id }));
      else await runCauseEffect(agents.restartProvider("opencode"));
      await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Continue." }));
      status = await waitForDelivery(1);
    }
    if (scenario === "limit" || scenario === "repaired") {
      assert.equal(status, "failed");
      if (scenario === "repaired") {
        await writeFile(`${log}.repaired`, "");
        await runCauseEffect(agents.restartProvider("opencode"));
      }
      await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Again." }));
      status = await waitForDelivery(1);
    }
    const records = await readJsonl<{ event: string; session?: string }>(log);
    if (scenario === "resume") assert.equal(new Set(records.flatMap((item) => item.session ?? [])).size, 1);
    const snapshot = await runCauseEffect(agents.readConversation(agent.id));
    const replies = snapshot.messages.filter(
      (message) => message.author === "assistant" && message.text === "Done.",
    ).length;
    return { status, events: records.map((item) => item.event), errors, replies };
  } finally {
    await runCauseEffect(agents.stop());
    database.close();
  }
}

async function openFailure(scenario: "always" | "denied", workspaceOnly: boolean): Promise<Error[]> {
  const home = join(root, `${scenario}-client`);
  await mkdir(home);
  await installFakeAgent(executable, "acp-provider-exit", {
    FAKE_LOG: join(home, "requests.jsonl"),
    FAKE_AGENTS_ROOT: home,
    FAKE_SCENARIO: scenario,
  });
  const driver = requireProviderDriver("opencode");
  const cli = await runCauseEffect(driver.resolveCli());
  const provider = () =>
    driver.createClient(cli, 20_000, { apiKey: () => null, customProviders: () => [], mcpServers: () => [] });
  const custom = { id: "gamma", name: "Gamma", command: executable, args: [], env: [], usagePrompt: null };
  const client: AgentClient = workspaceOnly
    ? new CustomAcpAgentsClient(() => [custom], provider, undefined, undefined, true)
    : provider();
  const failures: Error[] = [];
  try {
    client.start();
    await runCauseEffect(client.request("initialize", {}, (value) => value));
    const model = workspaceOnly ? "gamma/default" : "opencode/big-pickle";
    for (let attempt = 0; attempt < (workspaceOnly ? 1 : 2); attempt += 1) {
      const failure = await startThread(client, { model, cwd: home }).then(
        () => null,
        (error: unknown) => error,
      );
      assert.ok(failure instanceof Error);
      failures.push(failure);
    }
    return failures;
  } finally {
    await stopClients([client]);
  }
}

type Result = Awaited<ReturnType<typeof run>>;
const report: {
  passed: boolean;
  once?: Result;
  always?: Result;
  sent?: Result;
  resume?: Result;
  heldErrors?: Result;
  heldOutput?: Result;
  ownProcess?: Result;
  limit?: Result;
  broken?: Result;
  brokenSecond?: Result;
  repaired?: Result;
  afterExit?: string[];
  workspaceOnly?: string;
} = { passed: false };
try {
  report.once = await run("once");
  assert.deepEqual(report.once, {
    status: "completed",
    events: ["open", "open", "prompt", "models"],
    errors: [],
    replies: 1,
  });
  report.always = await run("always");
  assert.deepEqual(report.always, {
    status: "failed",
    events: ["open", "open"],
    errors: ["delivery_start_failed"],
    replies: 0,
  });
  const sent = await run("sent");
  report.sent = sent;
  assert.ok(sent.status === "failed" || sent.status === "interrupted");
  assert.ok(sent.errors.includes("agent_error"));
  assert.deepEqual(sent.events, ["open", "prompt"]);
  report.resume = await run("resume");
  assert.deepEqual(report.resume, {
    status: "completed",
    events: ["open", "prompt", "resume", "resume", "prompt"],
    errors: [],
    replies: 2,
  });
  const retried = { status: "completed", events: ["open", "open", "prompt"], errors: [], replies: 1 };
  report.heldErrors = await run("held-errors");
  assert.deepEqual(report.heldErrors, retried);
  report.heldOutput = await run("held-output");
  assert.deepEqual(report.heldOutput, retried);
  report.ownProcess = await run("own-process");
  assert.deepEqual(report.ownProcess, {
    ...retried,
    events: ["open", "prompt", "open", "own-open", "open", "prompt"],
    errors: ["grok_exited"],
    replies: 2,
  });
  const stopped = { status: "failed", events: ["open"], errors: ["delivery_start_failed"], replies: 0 };
  report.limit = await run("limit");
  assert.deepEqual(report.limit, {
    ...stopped,
    events: ["open", "open", "open"],
    errors: ["delivery_start_failed", "delivery_start_failed"],
  });
  report.broken = await run("broken");
  assert.deepEqual(report.broken, stopped);
  report.brokenSecond = await run("broken-second");
  assert.deepEqual(report.brokenSecond, stopped);
  report.repaired = await run("repaired");
  assert.deepEqual(report.repaired, {
    ...retried,
    events: ["open", "open", "open", "open", "prompt"],
    errors: ["delivery_start_failed"],
  });
  const afterExit = await openFailure("always", false);
  report.afterExit = afterExit.map((failure) => failure.message);
  assert.equal(afterExit.length, 2);
  assert.ok(afterExit.every((failure) => failure instanceof ProviderExitedBeforeStartError));
  const [denied] = await openFailure("denied", true);
  assert.ok(denied instanceof AgentProcessExitError);
  report.workspaceOnly = denied.message;
  assert.ok(denied.message.includes(WORKSPACE_ONLY_HINT.trim()), denied.message);
  report.passed = true;
} finally {
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.exit(0);
