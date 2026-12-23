import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentProviderId, ServerSummary } from "@openbot/contracts/ipc";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY } from "@openbot/contracts/team-protocol/agent-delete-provider-history-v1";
import { TEAM_CURRENT_CAPABILITIES } from "@openbot/contracts/team-protocol/current";
import { TEAM_PROTOCOL_V9_CAPABILITIES } from "@openbot/contracts/team-protocol/v9";
import { Effect } from "effect";
import { messages as sidebarText } from "../packages/i18n/src/messages/en/sidebar";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { serverSupportsCapability } from "../src/renderer/src/features/servers/server-capabilities";

const OUT = resolve(import.meta.dirname, "../.openbot-build/agent-delete-provider-history-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-delete-history-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const claudeConfig = join(root, "claude-config");
const piAgent = join(root, "pi-agent");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = join(root, "missing-codex");
process.env.CLAUDE_CONFIG_DIR = claudeConfig;
process.env.PI_CODING_AGENT_DIR = piAgent;
mkdirSync(home, { recursive: true });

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

const report: { checks: { name: string; passed: boolean }[]; passed: boolean; error?: string } = {
  checks: [],
  passed: false,
};

function pass(name: string, condition: boolean) {
  report.checks.push({ name, passed: condition });
  assert.ok(condition, name);
}

function file(path: string, text = "{}\n") {
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, text);
  return path;
}

const claudeFile = (folder: string, id: string) => file(join(claudeConfig, "projects", folder, `${id}.jsonl`));
const claudeSubagent = (folder: string, id: string) =>
  file(join(claudeConfig, "projects", folder, id, "subagents", "agent-1.jsonl"));
const piFile = (name: string) => file(join(piAgent, "sessions", "--workspace--", name));

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  timezone: () => "UTC",
  approvalAutomation: {
    autoApproves: () => true,
    set: () => Effect.succeed({ defaultAutoApprove: true, autoApproveOverrides: {} }),
  },
});

function bind(threadId: string, provider: AgentProviderId, externalSessionId: string) {
  store.database.bindProviderSession({ threadId, provider, externalSessionId, model: "model", effort: "medium" });
}

function extraThread(agentId: string, threadId: string) {
  const now = new Date().toISOString();
  store.database.connection
    .prepare("INSERT INTO projection_threads VALUES (?, ?, ?, NULL, ?, ?, ?)")
    .run(threadId, agentId, "Task", now, now, 0);
}

const profile = (name: string) =>
  runCauseEffect(
    agents.createAgentProfile({ name, description: name, avatarSeed: name.toLowerCase(), avatarHue: null }),
  );

function server(kind: ServerSummary["kind"], capabilities: readonly string[] | null): ServerSummary {
  return {
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    id: kind,
    name: kind,
    kind,
    state: "online",
    apiUrl: null,
    remoteDesktopAvailable: false,
    logoUrl: null,
    role: "owner",
    active: true,
    compatibility: capabilities && {
      localAppVersion: "1.0.0",
      hostAppVersion: "1.0.0",
      localProtocol: { minimum: 9, maximum: 10 },
      hostProtocol: { minimum: 9, maximum: 10 },
      negotiatedProtocol: 10,
      capabilities: [...capabilities],
    },
  };
}

let lockedFolder: string | null = null;
try {
  pass(
    "the host lists the provider history capability",
    TEAM_CURRENT_CAPABILITIES.some((capability) => capability === AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY),
  );
  pass(
    "a joined host without the capability keeps the released dialog text",
    !serverSupportsCapability(
      server("remote", TEAM_PROTOCOL_V9_CAPABILITIES),
      AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY,
    ),
  );
  pass(
    "a joined host with the capability gets the new dialog text",
    serverSupportsCapability(
      server("remote", [...TEAM_PROTOCOL_V9_CAPABILITIES, AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY]),
      AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY,
    ),
  );
  pass(
    "the local server gets the new dialog text",
    serverSupportsCapability(server("local", null), AGENT_DELETE_PROVIDER_HISTORY_CAPABILITY),
  );
  pass(
    "the released dialog text still says provider history is not deleted",
    sidebarText["sidebar.delete.agentDescription"].includes("is not deleted") &&
      !sidebarText["sidebar.delete.agentDescriptionWithProviderHistory"].includes("is not deleted"),
  );
  await runCauseEffect(agents.initialize());
  const doomed = await profile("Doomed");
  const keeper = await profile("Keeper");
  const stubborn = await profile("Stubborn");
  const olderClient = await profile("Older");
  const doomedThread = store.ensureThreadIdNow(doomed.id);
  const keeperThread = store.ensureThreadIdNow(keeper.id);
  const stubbornThread = store.ensureThreadIdNow(stubborn.id);
  extraThread(doomed.id, "doomed-task-thread");

  const mainClaude = "11111111-1111-4111-8111-111111111111";
  const taskClaude = "22222222-2222-4222-8222-222222222222";
  const otherClaude = "44444444-4444-4444-8444-444444444444";
  const lockedClaude = "55555555-5555-4555-8555-555555555555";
  const keptClaude = "66666666-6666-4666-8666-666666666666";
  const files = {
    mainClaude: claudeFile("-agents-doomed", mainClaude),
    mainClaudeSubagent: claudeSubagent("-agents-doomed", mainClaude),
    taskClaude: claudeFile("-agents-doomed-task", taskClaude),
    otherClaude: claudeFile("-agents-doomed", otherClaude),
    piInside: piFile("2026-12-22T00-00-00-000Z_aaaa.jsonl"),
    piOutside: file(join(root, "elsewhere", "2026-12-22T00-00-00-000Z_bbbb.jsonl")),
    lockedClaude: claudeFile("-agents-stubborn", lockedClaude),
    keptClaude: claudeFile("-agents-older-client", keptClaude),
  };

  bind(doomedThread, "claude", mainClaude);
  bind("doomed-task-thread", "claude", taskClaude);
  bind(doomedThread, "pi", files.piInside);
  bind(doomedThread, "pi", files.piOutside);
  bind(doomedThread, "opencode", "ses_opencode_without_client");
  bind(keeperThread, "claude", otherClaude);
  bind(stubbornThread, "claude", lockedClaude);
  bind(store.ensureThreadIdNow(olderClient.id), "claude", keptClaude);

  await runCauseEffect(agents.deleteAgent(doomed.id));
  pass("the agent is deleted", !agents.listAgents().some((agent) => agent.id === doomed.id));
  pass("the main chat's Claude transcript is deleted", !existsSync(files.mainClaude));
  pass(
    "the main chat's Claude subagent folder is deleted",
    !existsSync(join(resolve(files.mainClaude, ".."), mainClaude)),
  );
  pass("a second thread's Claude transcript is deleted", !existsSync(files.taskClaude));
  pass("another agent's Claude transcript in the same folder stays", existsSync(files.otherClaude));
  pass("the Pi session file in the Pi sessions folder is deleted", !existsSync(files.piInside));
  pass("a recorded Pi path outside the Pi sessions folder stays", existsSync(files.piOutside));
  pass(
    "the main chat's provider session records are gone",
    store.database.listProviderSessions(doomedThread).length === 0,
  );

  await runCauseEffect(agents.deleteAgent(olderClient.id, "keep"));
  pass(
    "a delete that keeps the provider history deletes the agent",
    !agents.listAgents().some((agent) => agent.id === olderClient.id),
  );
  pass("a delete that keeps the provider history leaves the Claude transcript", existsSync(files.keptClaude));

  lockedFolder = resolve(files.lockedClaude, "..");
  await chmod(lockedFolder, 0o500);
  await runCauseEffect(agents.deleteAgent(stubborn.id));
  pass(
    "a Claude transcript that cannot be removed does not stop the delete",
    !agents.listAgents().some((agent) => agent.id === stubborn.id),
  );
  pass("the Claude transcript that could not be removed stays", existsSync(files.lockedClaude));
  pass(
    "the other agent stays",
    agents.listAgents().some((agent) => agent.id === keeper.id),
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  if (lockedFolder) await chmod(lockedFolder, 0o700).catch(() => {});
  await Promise.race([runCauseEffect(agents.stop()).catch(() => {}), new Promise((done) => setTimeout(done, 5_000))]);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
process.exit(process.exitCode ?? 0);
