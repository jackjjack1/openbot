import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentEvent, type ConversationMessage } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";
import { installFakeAgent } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/antigravity-reply-before-step-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-antigravity-reply-before-step-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const executable = join(root, "bin", "antigravity");
const logPath = join(root, "agent.jsonl");
const PROVIDER = "antigravity";
const MODEL = "gemini-fake";
const REPLY = "The report is ready: 3 files changed.";
const NOTE = "I check the last file now.";
const LATER_REPLY = "All 4 files are correct.";
const WAKE_REPLY = "The command also ended.";
const WAIT_TEXT = "I report back when the tests end.";
const WAKE_SHAPES = [
  "COMMAND-WAKE",
  "COMMAND-WAKE-THOUGHT",
  "TIMER-WAKE",
  "TIMER-WAKE-THOUGHT",
  "NOTE-WAKE",
  "COMMAND-WAKE-NOTE",
  "TIMER-WAKE-RETRIED-NOTE",
  "MIDREPLY-WAKE",
  "BLANK-WAKE",
  "EARLY-WAKE",
  "EARLY-WAKE-THOUGHT",
  "SCHEDULE-WAKE",
  "WAIT-TEXT-WAKE",
  "WAIT-TEXT-WAKE-BLANK",
];

process.env.HOME = home;
process.env.GEMINI_HOME = join(home, ".gemini");
process.env.OPENBOT_ANTIGRAVITY_PATH = executable;
mkdirSync(home, { recursive: true });
await installFakeAgent(executable, "antigravity-reply-before-step", { FAKE_LOG: logPath });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { projectChatMessages } = await import("../apps/mobile/src/features/chat/model/chat-messages");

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

interface StoredMessage {
  author: string;
  itemType: string | null;
  text: string;
}

interface CaseResult {
  status: string;
  lastShownItemType: Record<string, string>;
  stored: StoredMessage[];
  reloaded: StoredMessage[];
  phoneReplies: string[];
  preview: string;
  phoneSteps: string[];
}

const report: {
  cases: Record<string, CaseResult>;
  teammateResult?: string;
  ownTurn?: StoredMessage[];
  passed: boolean;
  failures: string[];
  error?: string;
} = {
  cases: {},
  passed: false,
  failures: [],
};

const prompts = (): string[] =>
  existsSync(logPath)
    ? completeLines(readFileSync(logPath, "utf8"))
        .filter(Boolean)
        .flatMap((line) => {
          const entry = JSON.parse(line);
          return entry.event === "prompt" && typeof entry.text === "string" ? [entry.text] : [];
        })
    : [];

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

let watchedTurn: string | null = null;
const lastShown = new Map<string, string>();
agents.on("event", (event: AgentEvent) => {
  if (event.type === "turn-started" && watchedTurn === "next") watchedTurn = event.turnId;
  if (event.type !== "conversation") return;
  for (const message of event.snapshot.messages)
    if (message.author === "assistant" && message.turnId === watchedTurn)
      lastShown.set(message.text, message.itemType ?? "none");
});
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const stored = (messages: readonly ConversationMessage[]): StoredMessage[] =>
  messages.map((message) => ({ author: message.author, itemType: message.itemType ?? null, text: message.text }));

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Reply before step",
      description: "Checks a Gemini reply that comes before its last tool step.",
      avatarSeed: "reply-before-step",
      avatarHue: null,
      initialMessage: "First message.",
      provider: PROVIDER,
      model: MODEL,
    }),
  );
  await waitFor("the first turn to end", () => prompts().length > 0 && idle(agent.id));
  const threadId = store.list().find((item) => item.id === agent.id)?.threadId;
  if (!threadId) throw new Error("The agent has no chat thread.");

  const runCase = async (text: string): Promise<{ turnId: string; result: CaseResult }> => {
    lastShown.clear();
    watchedTurn = "next";
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text }));
    const delivery = await waitFor(`the message "${text}" to settle`, () => {
      const found = agents.listQueue(agent.id).deliveries.find((item) => item.text === text);
      return found && ["completed", "failed", "interrupted", "cancelled"].includes(found.status) && idle(agent.id)
        ? found
        : null;
    });
    const turnId = String(watchedTurn);
    const page = database
      .readConversationPage(agent.id, threadId, { type: "latest" }, 200)
      .messages.filter((message) => message.turnId === turnId);
    const rows = projectChatMessages(page, null, null, { provider: () => PROVIDER });
    const result: CaseResult = {
      status: delivery.status,
      lastShownItemType: Object.fromEntries(lastShown),
      stored: stored(page.filter((message) => message.author === "assistant")),
      reloaded: [],
      preview: store.list().find((item) => item.id === agent.id)?.preview ?? "",
      phoneReplies: rows.flatMap((row) =>
        row.kind === "message" && row.author === "agent" && row.progress !== true ? [row.body] : [],
      ),
      phoneSteps: rows.flatMap((row) => (row.kind === "thinking" ? row.steps.map((item) => item.text) : [])),
    };
    report.cases[text] = result;
    return { turnId, result };
  };

  const replyThenStep = await runCase("REPLY-THEN-STEP");
  const noteThenReply = await runCase("NOTE-THEN-REPLY");
  const retries: { turnId: string; text: string }[] = [];
  for (const text of [
    "RETRIED-NOTE",
    "INLINE-RETRIED-NOTE",
    "SLOW-INLINE-RETRIED-NOTE",
    "COMMAND-RETRIED-NOTE",
    "COMMAND-TWICE-RETRIED-NOTE",
  ])
    retries.push({ turnId: (await runCase(text)).turnId, text });
  const wakes: { turnId: string; text: string }[] = [];
  for (const text of WAKE_SHAPES) wakes.push({ turnId: (await runCase(text)).turnId, text });

  const { turnId: startTurnId } = await runCase("OWN-TURN");
  const ownTurn = await waitFor("the turn that the agent starts by itself", () => {
    const { messages } = database.readConversationPage(agent.id, threadId, { type: "latest" }, 200);
    const last = messages.findLast((message) => message.text === WAKE_REPLY && message.status === "completed");
    if (!last || wakes.some((wake) => wake.turnId === last.turnId)) return null;
    const own = messages.filter((message) => message.turnId === last.turnId && message.author === "assistant");
    return own.every((message) => message.itemType !== "agentMessage") ? own : null;
  });
  report.ownTurn = stored(ownTurn);
  if (ownTurn[0]?.turnId === startTurnId) report.failures.push("OWN-TURN did not open a turn of its own.");
  if (ownTurn.find((message) => message.text === REPLY)?.itemType !== "final_answer")
    report.failures.push("OWN-TURN: the reply before the second wake is not an answer.");

  const asker = await runCauseEffect(
    agents.createAgent({
      name: "Asker",
      description: "Asks the other agent for a report.",
      avatarSeed: "asker",
      avatarHue: null,
      initialMessage: "First message.",
      provider: PROVIDER,
      model: MODEL,
    }),
  );
  await waitFor("the asking agent to be ready", () => idle(asker.id));
  await runCauseEffect(agents.sendMessage({ agentId: asker.id, text: `SEND-TO ${agent.id} WAIT-TEXT-WAKE` }));
  const answer = await waitFor("the result to reach the asking agent", () =>
    prompts().find((text) => text.includes("teammate Reply before step")),
  );
  report.teammateResult = answer.split("--- collaborator message ---").at(-1)?.trim() ?? answer;
  if (report.teammateResult.includes(WAIT_TEXT))
    report.failures.push(`The asking agent got the text before the wake as the result: ${report.teammateResult}`);

  await runCauseEffect(agents.stop());
  database.close();
  const reopened = new OpenBotDatabase(userData);
  try {
    await runCauseEffect(reopened.initialize());
    for (const { turnId, text } of [
      { turnId: replyThenStep.turnId, text: "REPLY-THEN-STEP" },
      { turnId: noteThenReply.turnId, text: "NOTE-THEN-REPLY" },
      ...retries,
      ...wakes,
    ]) {
      const result = report.cases[text];
      if (result)
        result.reloaded = stored(
          reopened
            .readConversationPage(agent.id, threadId, { type: "latest" }, 200)
            .messages.filter((message) => message.turnId === turnId && message.author === "assistant"),
        );
    }
  } finally {
    reopened.close();
  }

  const fail = (message: string) => report.failures.push(message);
  const itemTypeOf = (messages: readonly StoredMessage[], text: string) =>
    messages.find((message) => message.text === text)?.itemType ?? "missing";

  const first = replyThenStep.result;
  if (first.status !== "completed") fail(`REPLY-THEN-STEP ended as ${first.status}.`);
  if (itemTypeOf(first.stored, REPLY) !== "final_answer")
    fail(`REPLY-THEN-STEP stored the reply as ${itemTypeOf(first.stored, REPLY)}, not final_answer.`);
  if (itemTypeOf(first.reloaded, REPLY) !== "final_answer")
    fail(`REPLY-THEN-STEP reloaded the reply as ${itemTypeOf(first.reloaded, REPLY)}, not final_answer.`);
  if (first.lastShownItemType[REPLY] !== "final_answer")
    fail(`REPLY-THEN-STEP last sent the reply to clients as ${first.lastShownItemType[REPLY] ?? "missing"}.`);
  if (!first.phoneReplies.includes(REPLY)) fail("REPLY-THEN-STEP: the phone chat shows no reply bubble.");
  if (first.stored.some((message) => message.text.includes("no answer")))
    fail("REPLY-THEN-STEP added a no-answer notice.");

  const second = noteThenReply.result;
  if (second.status !== "completed") fail(`NOTE-THEN-REPLY ended as ${second.status}.`);
  if (itemTypeOf(second.reloaded, LATER_REPLY) !== "final_answer")
    fail(`NOTE-THEN-REPLY reloaded the later reply as ${itemTypeOf(second.reloaded, LATER_REPLY)}.`);
  if (itemTypeOf(second.reloaded, NOTE) !== "commentary")
    fail(`NOTE-THEN-REPLY reloaded the note as ${itemTypeOf(second.reloaded, NOTE)}, not commentary.`);
  if (second.phoneReplies.join("\n") !== LATER_REPLY)
    fail(`NOTE-THEN-REPLY: the phone chat shows ${JSON.stringify(second.phoneReplies)} as replies.`);

  for (const { text } of retries) {
    const retry = report.cases[text];
    if (retry?.phoneReplies.join("\n") !== LATER_REPLY)
      fail(`${text}: the phone chat shows ${JSON.stringify(retry?.phoneReplies)} as replies.`);
    if (retry?.reloaded.some((message) => message.itemType === "final_answer" && message.text !== LATER_REPLY))
      fail(`${text} saved the retried note as an answer.`);
  }

  for (const text of WAKE_SHAPES) {
    const wake = report.cases[text];
    if (wake?.status !== "completed") fail(`${text} ended as ${wake?.status ?? "missing"}.`);
    if (!wake) continue;
    const replies = text.startsWith("WAIT-TEXT-WAKE")
      ? [WAIT_TEXT, REPLY]
      : text === "BLANK-WAKE"
        ? [REPLY]
        : [REPLY, WAKE_REPLY];
    if (wake.preview !== replies.at(-1)) fail(`${text}: the agent preview is ${JSON.stringify(wake.preview)}.`);
    if (wake.reloaded.some((message) => !message.text.trim())) fail(`${text} saved an empty message.`);
    for (const reply of replies)
      if (itemTypeOf(wake.reloaded, reply) !== "final_answer")
        fail(`${text} reloaded "${reply}" as ${itemTypeOf(wake.reloaded, reply)}, not final_answer.`);
    if (wake.lastShownItemType[REPLY] !== "final_answer")
      fail(`${text} last sent the reply to clients as ${wake.lastShownItemType[REPLY] ?? "missing"}.`);
    if (wake.phoneReplies.join("\n") !== replies.join("\n"))
      fail(`${text}: the phone chat shows ${JSON.stringify(wake.phoneReplies)} as replies.`);
    if (["NOTE-WAKE", "COMMAND-WAKE-NOTE"].includes(text) && itemTypeOf(wake.reloaded, NOTE) !== "commentary")
      fail(`${text} reloaded the note as ${itemTypeOf(wake.reloaded, NOTE)}, not commentary.`);
  }

  report.passed = report.failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  try {
    database.close();
  } catch {}
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
