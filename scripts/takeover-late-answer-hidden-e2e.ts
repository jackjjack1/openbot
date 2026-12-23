import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  type BrowserTab,
  type BusyMessageMode,
  type ConversationMessage,
  type ConversationSnapshot,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { getRecord, getString, isRecord } from "../src/backend/protocol";
import { conversationSnapshotForCapabilities } from "../src/main/team-api/request-helpers";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/takeover-late-answer-hidden-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-takeover-late-answer-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const logPath = join(root, "protocol.jsonl");
const controlPath = join(root, "control.json");
const fakeCodex = join(root, "codex");
const DESKTOP_PROJECTION_MODULE = "../src/renderer/src/app-message-projection";
const TAB = "tab-1";
const ANSWER_LIMIT_MS = 10 * 60_000;
const SHORT_ANSWER_LIMIT_MS = 300;
const FINISHED = `I finished the browser takeover in tab ${TAB}. Take a fresh snapshot and continue.`;
const CANCELLED = `I cancelled the browser takeover in tab ${TAB}. Do not try it again until I ask.`;
const TAKEOVER_TEXT = /browser takeover in tab/u;
const LONG_WORK = "HOLD-TURN for the long work.";
const QUESTION_ANSWER = "Use the blue plan";

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
process.env.OPENBOT_FAKE_CODEX_LOG = logPath;
process.env.OPENBOT_FAKE_CODEX_CONTROL = controlPath;
mkdirSync(home, { recursive: true });

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = new Proxy(realSetTimeout, {
  apply: (target, _self, [handler, delay, ...rest]) =>
    target(
      handler,
      delay > ANSWER_LIMIT_MS - 5_000 && delay <= ANSWER_LIMIT_MS ? SHORT_ANSWER_LIMIT_MS : delay,
      ...rest,
    ),
});

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const {
  toAgentMessages,
}: {
  toAgentMessages(messages: readonly ConversationMessage[], agentId?: string): { author: string; body: string }[];
} = await import(DESKTOP_PROJECTION_MODULE);

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.172.0\\n");
  process.exit(0);
}
const log = (entry) => fs.appendFileSync(process.env.OPENBOT_FAKE_CODEX_LOG, JSON.stringify(entry) + "\\n");
const control = () => JSON.parse(fs.readFileSync(process.env.OPENBOT_FAKE_CODEX_CONTROL, "utf8"));
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
let items = 0;
const toolCalls = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const textOf = (input) => (input || []).filter((part) => part.type === "text").map((part) => part.text).join("\\n");
const userItem = (threadId, turnId, input) => {
  const item = { type: "userMessage", id: "user-" + process.pid + "-" + (++items), content: input };
  write({ method: "item/started", params: { threadId, turnId, item } });
  write({ method: "item/completed", params: { threadId, turnId, item } });
};
const finishTurn = (threadId, turnId, text) => {
  const item = { type: "agentMessage", id: "message-" + turnId, text, phase: "final_answer" };
  write({ method: "item/completed", params: { threadId, turnId, item } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const callTool = (threadId, turnId, namespace, tool, args, done) => {
  const id = "tool-" + turnId;
  toolCalls.set(id, { threadId, turnId, done });
  write({ id, method: "item/tool/call", params: { threadId, turnId, callId: "call-" + turnId, namespace, tool, arguments: args } });
};
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-5.5", displayName: "GPT-5.5" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start":
    case "thread/resume": {
      const threadId = message.method === "thread/start" ? "thread-" + process.pid + "-" + (++threads) : params.threadId;
      return write({ id: message.id, result: { thread: { id: threadId, turns: [] } } });
    }
    case "thread/name/set": return write({ id: message.id, result: {} });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      const threadId = params.threadId;
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId, turn: { id: turnId } } });
      userItem(threadId, turnId, params.input);
      const text = textOf(params.input);
      if (text.includes("NEED-SIGN-IN"))
        return callTool(threadId, turnId, "openbot_browser", "request_takeover", { tabId: ${JSON.stringify(TAB)} }, "Please sign in.");
      if (text.includes("browser takeover in tab") && control().ask)
        return callTool(threadId, turnId, "openbot", "ask_user", { questions: [{ id: "plan", header: "Plan", question: "Which plan?", options: [{ label: ${JSON.stringify(QUESTION_ANSWER)}, description: "Blue" }, { label: "Use the red plan", description: "Red" }] }] }, "Plan noted.");
      if (text.includes("TELL-TEAMMATE"))
        return callTool(threadId, turnId, "openbot", "tool_call", { name: "openbot.send_message", arguments: { recipientAgentIds: [control().recipient], text: ${JSON.stringify(LONG_WORK)}, expectsReply: false } }, "Told.");
      if (text.includes("HOLD-TURN")) {
        const timer = setInterval(() => {
          if (!control().release) return;
          clearInterval(timer);
          finishTurn(threadId, turnId, "Long work done.");
        }, 25);
        return;
      }
      setTimeout(() => finishTurn(threadId, turnId, text.includes("browser takeover in tab") ? "Continued." : "Answered."), 30);
      return;
    }
    case "turn/steer": {
      write({ id: message.id, result: { turnId: params.expectedTurnId } });
      return userItem(params.threadId, params.expectedTurnId, params.input);
    }
    case "turn/interrupt": {
      write({ id: message.id, result: {} });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted" } } });
    }
    default:
      return write({ id: message.id, error: { code: -32601, message: "Method not found: " + message.method } });
  }
};
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line) {
      const message = JSON.parse(line);
      log({ method: message.method ?? null, id: message.id ?? null, params: message.params ?? null, result: message.result ?? null });
      if (message.method && message.id !== undefined) answer(message);
      else if (!message.method && toolCalls.has(message.id)) {
        const call = toolCalls.get(message.id);
        toolCalls.delete(message.id);
        finishTurn(call.threadId, call.turnId, call.done);
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

interface CaseReport {
  name: string;
  agentGotFullText: boolean;
  desktopBubbles: string[];
  joinedClientUserMessages: string[];
  passed: boolean;
}

const report: { cases: CaseReport[]; passed: boolean; error?: string } = { cases: [], passed: false };
const failures: string[] = [];

const tabOwner = { agentId: "", threadId: "" };
const tabs = (): BrowserTab[] => [
  {
    id: TAB,
    title: "Sign in",
    url: "https://example.test/login",
    loading: false,
    ownerThreadId: tabOwner.threadId,
    ownerAgentId: tabOwner.agentId,
  },
];
const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: tabs,
  toolCanUseTab: () => true,
  beginTakeover: () => Effect.succeed(false),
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

async function waitFor<T>(
  label: string,
  read: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => realSetTimeout(done, 25));
  }
}

async function setControl(control: { release?: boolean; ask?: boolean; recipient?: string }): Promise<void> {
  await writeFile(`${controlPath}.next`, JSON.stringify(control));
  await rename(`${controlPath}.next`, controlPath);
}

function modelInputs(): string[] {
  if (!existsSync(logPath)) return [];
  return completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) => {
      if (!isRecord(entry) || !["turn/start", "turn/steer"].includes(getString(entry, "method") ?? "")) return [];
      const input = getRecord(entry, "params")?.input;
      return Array.isArray(input) ? [input.map((part) => getString(part, "text") ?? "").join("\n")] : [];
    });
}

const inputsWith = (text: string) => modelInputs().filter((input) => input.includes(text)).length;

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
await setControl({});
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
let busyMessageMode: BusyMessageMode = "queue";
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  busyMessageMode: () => busyMessageMode,
});

const read = (agentId: string) => runCauseEffect(agents.readConversation(agentId));
const previewOf = (agentId: string) => agents.listAgents().find((agent) => agent.id === agentId)?.preview ?? "";
const pendingTakeover = (agentId: string) =>
  agents.getRuntimeSnapshot().pendingBrowserTakeovers.find((takeover) => takeover.agentId === agentId);

function desktopBubbles(messages: readonly ConversationMessage[], agentId: string): string[] {
  return toAgentMessages(messages, agentId)
    .filter((message) => message.author === "you")
    .map((message) => message.body);
}

function joinedClientUserMessages(snapshot: ConversationSnapshot): string[] {
  return conversationSnapshotForCapabilities(snapshot, new Set())
    .messages.filter((message) => message.author === "user")
    .map((message) => message.text);
}

function check(name: string, snapshot: ConversationSnapshot, agentGotFullText: boolean, expected: string[]): void {
  const result: CaseReport = {
    name,
    agentGotFullText,
    desktopBubbles: desktopBubbles(snapshot.messages, snapshot.agentId),
    joinedClientUserMessages: joinedClientUserMessages(snapshot),
    passed: false,
  };
  report.cases.push(result);
  verify(name, () => {
    assert.ok(agentGotFullText, "the agent did not get the full text one time");
    assert.deepEqual(result.desktopBubbles, expected, "wrong user bubbles on desktop");
    assert.deepEqual(result.joinedClientUserMessages, expected, "wrong user messages for a joined client");
    result.passed = true;
  });
}

function verify(name: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function agentWithReleasedTakeover(name: string): Promise<{ agentId: string; request: string }> {
  const request = `NEED-SIGN-IN for ${name}.`;
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: "Checks a late takeover answer.",
      avatarSeed: "late-takeover",
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await waitFor(`${name}: the first answer`, async () => {
    const snapshot = await read(agent.id);
    return snapshot.activeTurnId === null && snapshot.messages.some((message) => message.text === "Answered.");
  });
  tabOwner.agentId = agent.id;
  tabOwner.threadId = store.get(agent.id)?.threadId ?? "";
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: request }));
  await waitFor(`${name}: the released card`, async () => {
    const snapshot = await read(agent.id);
    return (
      snapshot.activeTurnId === null &&
      snapshot.messages.some((message) => message.text === "Please sign in.") &&
      pendingTakeover(agent.id)
    );
  });
  return { agentId: agent.id, request };
}

async function answerTakeover(agentId: string, decision: "complete" | "cancel"): Promise<void> {
  const requestId = pendingTakeover(agentId)?.requestId;
  assert(requestId !== undefined, "no takeover card");
  await runCauseEffect(agents.respondToBrowserTakeover({ requestId, decision }));
}

const settled = (agentId: string, answer: string) =>
  waitFor(`the answer "${answer}"`, async () => {
    const snapshot = await read(agentId);
    return snapshot.activeTurnId === null && snapshot.messages.some((message) => message.text === answer) && snapshot;
  });

let idleAgentId = "";
let waitingTaskId = "";

try {
  await runCauseEffect(agents.initialize());

  {
    const { agentId, request } = await agentWithReleasedTakeover("idle chat");
    idleAgentId = agentId;
    const before = inputsWith(FINISHED);
    await answerTakeover(agentId, "complete");
    const snapshot = await settled(agentId, "Continued.");
    check("idle chat", snapshot, inputsWith(FINISHED) === before + 1, ["Hello.", request]);
    verify("idle chat: lists", () => {
      assert.doesNotMatch(previewOf(agentId), TAKEOVER_TEXT, "the agent list shows the text");
      assert.ok(
        !agents.listQueue(agentId).deliveries.some((delivery) => TAKEOVER_TEXT.test(delivery.text)),
        "the queue shows the text",
      );
      const threadId = store.get(agentId)?.threadId ?? "";
      const page = database.readConversationPage(agentId, threadId, { type: "latest" }, 50, {});
      assert.ok(!page.messages.some((message) => TAKEOVER_TEXT.test(message.text)), "the Team API page has the text");
    });
  }

  {
    const { agentId, request } = await agentWithReleasedTakeover("cancelled");
    const before = inputsWith(CANCELLED);
    await answerTakeover(agentId, "cancel");
    check("cancelled", await settled(agentId, "Continued."), inputsWith(CANCELLED) === before + 1, ["Hello.", request]);
  }

  {
    const { agentId, request } = await agentWithReleasedTakeover("question");
    await setControl({ ask: true });
    const before = inputsWith(FINISHED);
    await answerTakeover(agentId, "complete");
    const prompt = await waitFor("the question", () =>
      agents.getRuntimeSnapshot().pendingPrompts.find((pending) => pending.agentId === agentId),
    );
    const questionId = prompt.questions[0]?.id;
    assert(questionId !== undefined);
    await runCauseEffect(
      agents.respondToPrompt({ requestId: prompt.requestId, answers: { [questionId]: [QUESTION_ANSWER] } }),
    );
    const snapshot = await settled(agentId, "Plan noted.");
    await setControl({});
    check("question in the same turn", snapshot, inputsWith(FINISHED) === before + 1, ["Hello.", request]);
  }

  const teammate = await runCauseEffect(
    agents.createAgent({
      name: "Teammate",
      description: "Gives long work to another agent.",
      avatarSeed: "teammate",
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await settled(teammate.id, "Answered.");
  for (const mode of ["queue", "steer"] as const) {
    const name = `busy chat, ${mode}`;
    const { agentId, request } = await agentWithReleasedTakeover(name);
    busyMessageMode = mode;
    const startedWork = inputsWith(LONG_WORK);
    await setControl({ recipient: agentId });
    await runCauseEffect(agents.sendMessage({ agentId: teammate.id, text: "TELL-TEAMMATE now." }));
    await waitFor(
      `${name}: the long turn`,
      async () => inputsWith(LONG_WORK) > startedWork && (await read(agentId)).activeTurnId !== null,
    );
    const before = inputsWith(FINISHED);
    await answerTakeover(agentId, "complete");
    if (mode === "queue") {
      await waitFor(`${name}: the waiting text`, () =>
        mailbox.conversationMessages(agentId).some((message) => message.delivery?.status === "queued"),
      );
      verify(`${name}: while it waits`, () => {
        const queues = [agents.listQueue(agentId), ...agents.listActiveQueues([agentId])];
        assert.ok(
          !queues.some((queue) => queue.deliveries.some((delivery) => TAKEOVER_TEXT.test(delivery.text))),
          "the queue shows the text",
        );
      });
    } else await waitFor(`${name}: the steer`, () => inputsWith(FINISHED) === before + 1);
    await setControl({ release: true });
    const snapshot = await settled(agentId, mode === "queue" ? "Continued." : "Long work done.");
    await setControl({});
    busyMessageMode = "queue";
    check(name, snapshot, inputsWith(FINISHED) === before + 1, ["Hello.", request]);
  }

  {
    const agentId = idleAgentId;
    const request = "NEED-SIGN-IN for the side thread.";
    const task = await runCauseEffect(agents.startTask({ agentId, text: request }));
    tabOwner.threadId = task.threadId;
    const taskState = () => agents.listTasks(agentId).tasks.find((item) => item.id === task.id);
    await waitFor(
      "side thread: the released card",
      () => pendingTakeover(agentId) !== undefined && taskState()?.activeTurnId === null,
    );
    const before = inputsWith(FINISHED);
    await answerTakeover(agentId, "complete");
    const shownTask: string[] = [];
    const snapshot = await waitFor("side thread: the answer", () => {
      shownTask.push(...(taskState()?.queuedMessages ?? []).map((message) => message.text));
      shownTask.push(...(taskState()?.queue ?? []).map((delivery) => delivery.text));
      const current = agents.readTask(agentId, task.id);
      return (
        current.activeTurnId === null && current.messages.some((message) => message.text === "Continued.") && current
      );
    });
    check("side thread", snapshot, inputsWith(FINISHED) === before + 1, [request]);
    verify("side thread: queue", () =>
      assert.ok(!shownTask.some((text) => TAKEOVER_TEXT.test(text)), "it shows the text"),
    );
    await runCauseEffect(
      mailbox.enqueue({
        sender: { kind: "user" },
        recipientAgentIds: [agentId],
        text: FINISHED,
        taskId: task.id,
        takeoverAnswer: true,
      }),
    );
    waitingTaskId = task.id;
    verify("side thread: waiting", () => {
      assert.equal(taskState()?.state, "queued", "the thread does not show that it waits");
      assert.deepEqual(taskState()?.queuedMessages, []);
      assert.deepEqual(taskState()?.queue, []);
    });
    const queueMessage = async (text: string) => {
      const receipt = await runCauseEffect(
        mailbox.enqueue({ sender: { kind: "user" }, recipientAgentIds: [agentId], text, taskId: task.id }),
      );
      return receipt.deliveries[0]?.id ?? "";
    };
    const [hidden = ""] = mailbox.laneQueuedIds(agentId, task.id);
    const first = await queueMessage("First.");
    const second = await queueMessage("Second.");
    const reordered = await runCauseEffect(
      agents.reorderQueue({ agentId, taskId: task.id, deliveryIds: [second, first] }),
    ).then(
      () => "done",
      (error) => String(error),
    );
    verify("side thread: reorder while it waits", () => {
      assert.equal(reordered, "done");
      assert.deepEqual(mailbox.laneQueuedIds(agentId, task.id), [hidden, second, first]);
      assert.deepEqual(
        taskState()?.queuedMessages.map((message) => message.text),
        ["Second.", "First."],
      );
    });
  }

  report.passed = failures.length === 0;
} catch (error) {
  failures.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  const idleThreadId = store.get(idleAgentId)?.threadId ?? null;
  database.close();
  if (waitingTaskId) {
    const reopened = new OpenBotDatabase(userData);
    const reopenedStore = new AgentStore(userData, home, reopened);
    await runCauseEffect(reopenedStore.initialize());
    const reopenedMailbox = new MailboxStore(userData, reopenedStore.sharedRoot, reopened);
    await runCauseEffect(reopenedMailbox.initialize());
    verify("after a restart", () => {
      const saved = reopened.findLastConversationMessage(
        idleAgentId,
        idleThreadId,
        (message) => message.text === FINISHED,
      );
      assert.ok(saved, "the chat has no record of the text");
      assert.deepEqual(desktopBubbles([saved], idleAgentId), [], "the bubble shows after a restart");
      const work = reopenedMailbox.taskWork(idleAgentId).get(waitingTaskId);
      assert.equal(work?.queuedTakeoverAnswer, true, "the waiting text lost its mark");
      assert.ok(
        !work?.queuedMessages.some((message) => TAKEOVER_TEXT.test(message.text)),
        "the waiting text shows after a restart",
      );
    });
    reopened.close();
  }
  if (failures.length > 0) {
    report.passed = false;
    report.error = failures.join("\n");
    process.exitCode = 1;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
