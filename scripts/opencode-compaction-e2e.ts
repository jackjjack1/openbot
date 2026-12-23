import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentContextState } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-compaction-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-opencode-compaction-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const logPath = join(root, "fake.jsonl");
const executable = join(root, "opencode", "bin", "opencode");
const COMPACTED_TOKENS = 20_000;

process.env.HOME = home;
process.env.OPENBOT_OPENCODE_PATH = executable;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

interface FakeLine {
  event: string;
  sessionId?: string;
  text?: string;
  blocks?: number;
  failed?: boolean;
}

interface UnmarkedResult {
  message: string;
  statuses: string[];
  errors: string[];
  compactionsAfterNextTurn: number;
  usedAfterNextTurn: number | null;
  showsSummary: boolean;
}

interface Report {
  passed: boolean;
  failures: string[];
  automatic?: { compaction: AgentContextState["compaction"]; usedTokens: number | null };
  manual?: { compaction: AgentContextState["compaction"]; usedTokens: number | null };
  failed?: { compaction: AgentContextState["compaction"]; errors: string[] };
  unmarked?: UnmarkedResult[];
  fake?: FakeLine[];
  error?: string;
}

const report: Report = { passed: false, failures: [] };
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

await installFakeAgent(executable, "opencode-compaction", { FAKE_LOG: logPath });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const errors: { agentId: string | undefined; code: string }[] = [];
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "opencode",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "opencode"),
  cacheExpiryCompaction: () => false,
});
agents.on("event", (event) => {
  if (event.type === "error") errors.push({ agentId: event.agentId, code: event.code });
});
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const contextState = (agentId: string): AgentContextState | undefined =>
  agents.getRuntimeSnapshot().contextStates?.find((state) => state.agentId === agentId);
const finished = (agentId: string, previous: string | null = null) => {
  const compaction = contextState(agentId)?.compaction;
  return compaction && compaction.status !== "running" && compaction.id !== previous ? compaction : null;
};
async function unmarkedCompactions(message: string): Promise<UnmarkedResult> {
  const agent = await runCauseEffect(
    agents.createAgent({
      name: message,
      description: "Checks an OpenCode 1 compaction, which sends no marker.",
      avatarSeed: "opencode-compaction-unmarked",
      avatarHue: null,
      initialMessage: message,
    }),
  );
  const statuses: string[] = [];
  let previous: string | null = null;
  if (message !== "Unmarked uncounted.") {
    const automatic = await waitFor(`${message} automatic`, () => idle(agent.id) && finished(agent.id));
    statuses.push(automatic.status);
    previous = automatic.id;
  } else await waitFor(`${message} first turn`, () => idle(agent.id) && contextState(agent.id)?.usage);
  await runCauseEffect(agents.compactAgentContext(agent.id));
  const manual = await waitFor(`${message} manual`, () => idle(agent.id) && finished(agent.id, previous));
  statuses.push(manual.status);
  const messageErrors = errors.filter((error) => error.agentId === agent.id).map((error) => error.code);
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "After the summary." }));
  await waitFor(
    `${message} next turn`,
    () => idle(agent.id) && contextState(agent.id)?.usage?.usedTokens === COMPACTED_TOKENS,
  );
  const conversation = await runCauseEffect(agents.readConversation(agent.id));
  return {
    message,
    statuses,
    errors: messageErrors,
    compactionsAfterNextTurn: contextState(agent.id)?.compaction?.id === manual.id ? 0 : 1,
    usedAfterNextTurn: contextState(agent.id)?.usage?.usedTokens ?? null,
    showsSummary: JSON.stringify(conversation).includes("Unmarked summary text"),
  };
}
const fake = () => readJsonl<FakeLine>(logPath);

try {
  await runCauseEffect(agents.initialize());
  const full = await runCauseEffect(
    agents.createAgent({
      name: "Full context",
      description: "Checks that OpenCode compacts in its own session.",
      avatarSeed: "opencode-compaction",
      avatarHue: null,
      initialMessage: "Fill first.",
    }),
  );
  const automatic = await waitFor("the automatic compaction to end", () => idle(full.id) && finished(full.id));
  report.automatic = { compaction: automatic, usedTokens: contextState(full.id)?.usage?.usedTokens ?? null };
  if (automatic.status !== "completed") report.failures.push(`The automatic compaction ${automatic.status}.`);
  if (report.automatic.usedTokens !== COMPACTED_TOKENS)
    report.failures.push(`The usage after the compaction is ${report.automatic.usedTokens}, not ${COMPACTED_TOKENS}.`);

  await runCauseEffect(agents.compactAgentContext(full.id));
  const manual = await waitFor("the manual compaction to end", () => idle(full.id) && finished(full.id, automatic.id));
  report.manual = { compaction: manual, usedTokens: contextState(full.id)?.usage?.usedTokens ?? null };
  if (manual.status !== "completed") report.failures.push(`The manual compaction ${manual.status}.`);

  const failing = await runCauseEffect(
    agents.createAgent({
      name: "Failing compaction",
      description: "Checks a failed OpenCode compaction.",
      avatarSeed: "opencode-compaction-failure",
      avatarHue: null,
      initialMessage: "Fail first.",
    }),
  );
  const failed = await waitFor("the failed compaction to end", () => idle(failing.id) && finished(failing.id));
  report.failed = {
    compaction: failed,
    errors: errors.filter((error) => error.agentId === failing.id).map((error) => error.code),
  };
  if (failed.status !== "failed") report.failures.push(`The failed compaction shows ${failed.status}.`);
  if (!report.failed.errors.includes("context_compaction_failed"))
    report.failures.push("The failed compaction did not report context_compaction_failed.");

  const lines = await fake();
  report.fake = lines;
  const compacts = lines.filter((line) => line.event === "compact");
  const prompted = new Set(lines.filter((line) => line.event === "prompt").map((line) => line.sessionId));
  const lastPrompt = lines.findLastIndex((line) => line.event === "prompt");
  const opensAfterPrompt = lines.slice(lastPrompt + 1).filter((line) => line.event === "session-new").length;
  if (prompted.size !== 2) report.failures.push(`OpenCode got messages in ${prompted.size} sessions, not 2.`);
  if (opensAfterPrompt !== 0) report.failures.push(`OpenCode opened ${opensAfterPrompt} sessions after a compaction.`);
  if (compacts.length !== 3) report.failures.push(`OpenCode got ${compacts.length} compactions, not 3.`);
  if (compacts.some((line) => line.blocks !== 1 || line.text !== "/compact"))
    report.failures.push("A compaction prompt was not the bare /compact command.");
  if (compacts.some((line) => !prompted.has(line.sessionId)))
    report.failures.push("A compaction did not run in the session of its agent.");

  const FAILED_TWICE = ["context_compaction_failed", "context_compaction_failed", "context_compaction_stopped"];
  const expected = [
    { message: "Unmarked summary.", statuses: ["completed", "completed"], errors: [] },
    { message: "Unmarked refusal.", statuses: ["failed", "failed"], errors: FAILED_TWICE },
    { message: "Unmarked cut.", statuses: ["failed", "failed"], errors: FAILED_TWICE },
    { message: "Unmarked uncounted.", statuses: ["completed"], errors: [] },
  ];
  const outcomes = await Promise.all(
    expected.map(async (wanted) => ({ wanted, result: await unmarkedCompactions(wanted.message) })),
  );
  report.unmarked = outcomes.map(({ result }) => result);
  for (const { wanted, result } of outcomes) {
    const { message, statuses, errors: codes } = wanted;
    if (result.statuses.join() !== statuses.join() || result.errors.join() !== codes.join())
      report.failures.push(`${message} gave ${result.statuses.join()} with errors ${result.errors.join() || "none"}.`);
    if (statuses.includes("completed") && result.compactionsAfterNextTurn !== 0)
      report.failures.push(`${message} showed one more compaction after the next turn.`);
    if (result.showsSummary) report.failures.push(`${message} showed the summary as a message.`);
  }
  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
