import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  type BusyMessageMode,
  isContextResetMarker,
  routineReportMessageId,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { getRecord, getString, isRecord } from "../src/backend/protocol";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-lost-steer-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-lost-steer-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const logPath = join(root, "protocol.jsonl");
const controlPath = join(root, "control.json");
const fakeCodex = join(root, "codex");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
process.env.OPENBOT_FAKE_CODEX_LOG = logPath;
process.env.OPENBOT_FAKE_CODEX_CONTROL = controlPath;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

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
const heldTurns = new Map();
const startedThreads = new Set();
const toolCalls = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const textOf = (input) => (input || []).filter((part) => part.type === "text").map((part) => part.text).join("\\n");
const userItem = (threadId, turnId, input) => {
  const item = { type: "userMessage", id: "user-" + (++items), content: input };
  write({ method: "item/started", params: { threadId, turnId, item } });
  write({ method: "item/completed", params: { threadId, turnId, item } });
};
const finishTurn = (threadId, turnId, text) => {
  const item = { type: "agentMessage", id: "message-" + turnId, text, phase: "final_answer" };
  write({ method: "item/completed", params: { threadId, turnId, item } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const callTool = (id, threadId, turnId, name, args) =>
  write({ id, method: "item/tool/call", params: { threadId, turnId, callId: "call-" + turnId, namespace: "openbot", tool: "tool_call", arguments: { name, arguments: args } } });
const askTeammate = (threadId, turnId) => {
  const id = "tool-" + turnId;
  toolCalls.set(id, { threadId, turnId });
  const { newChatFor } = control();
  if (newChatFor) return callTool(id, threadId, turnId, "openbot.start_new_chat", { agentId: newChatFor });
  const request = control().request || { text: "TEAMMATE-REQUEST please check the report.", expectsReply: true };
  callTool(id, threadId, turnId, "openbot.send_message", { recipientAgentIds: [control().recipient], ...request });
};
const finishOnRelease = (threadId, turnId) => {
  const timer = setInterval(() => {
    if (!control().release) return;
    clearInterval(timer);
    heldTurns.delete(threadId + "/" + turnId);
    finishTurn(threadId, turnId, "Teammate answered.");
  }, 25);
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
      const threadId = message.method === "thread/start" ? "thread-" + (++threads) : params.threadId;
      write({ id: message.id, result: { thread: { id: threadId, turns: [] } } });
      return;
    }
    case "thread/name/set": return write({ id: message.id, result: {} });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + (++turns);
      const threadId = params.threadId;
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId, turn: { id: turnId } } });
      userItem(threadId, turnId, params.input);
      const text = textOf(params.input);
      if (text.includes("ASK-TEAMMATE")) return askTeammate(threadId, turnId);
      const first = !startedThreads.has(threadId);
      startedThreads.add(threadId);
      const mode = control().mode;
      if (text.includes("HOLD-TURN")) {
        heldTurns.set(threadId + "/" + turnId, "held");
        if (text.includes("OWN-NEW-CHAT")) callTool("own-" + turnId, threadId, turnId, "openbot.start_new_chat", {});
        return finishOnRelease(threadId, turnId);
      }
      if (mode === "teammate" ? text.includes("TEAMMATE-REQUEST") : first) {
        heldTurns.set(threadId + "/" + turnId, mode);
        if (mode === "teammate") finishOnRelease(threadId, turnId);
        return;
      }
      setTimeout(() => finishTurn(threadId, turnId, "Answered: " + textOf(params.input).split("\\n").pop()), 30);
      return;
    }
    case "turn/steer": {
      const { threadId, expectedTurnId: turnId } = params;
      const mode = heldTurns.get(threadId + "/" + turnId);
      if (mode === "held") {
        write({ id: message.id, result: { turnId } });
        return userItem(threadId, turnId, params.input);
      }
      heldTurns.delete(threadId + "/" + turnId);
      if (!mode || mode === "teammate") return write({ id: message.id, error: { code: -32600, message: "no active turn to steer" } });
      if (mode === "late") {
        finishTurn(threadId, turnId, "First answer.");
        return write({ id: message.id, result: { turnId } });
      }
      write({ id: message.id, result: { turnId } });
      setTimeout(() => {
        if (mode === "taken") {
          userItem(threadId, turnId, params.input);
          return finishTurn(threadId, turnId, "Both answered.");
        }
        finishTurn(threadId, turnId, "First answer.");
      }, 30);
      return;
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
        finishTurn(call.threadId, call.turnId, "Asked.");
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

type Mode = "lost" | "late" | "taken" | "teammate";

interface CaseReport {
  mode: Mode;
  threadId: string;
  steerRequests: number;
  turnStarts: string[];
  deliveries: { id: string; status: string }[];
  steeredUserMessages: number;
  assistantTexts: string[];
  activeTurnId: string | null;
  passed: boolean;
}

interface SentDelivery {
  outcome: string | null;
  queuedBecause: string | null;
  note: string | null;
}

interface WaitCase extends SentDelivery {
  name: string;
}

interface NewChatCase {
  name: string;
  toolResult: string;
  personTurnKept: boolean | null;
  order: string[];
}

interface TeammateMessage {
  text: string;
  replyToMessageId?: string;
  expectsReply?: boolean;
}

const OWN_TURN_REQUEST = "One more request.";

const report: {
  cases: CaseReport[];
  waits: WaitCase[];
  newChats: NewChatCase[];
  requestResults?: { asker: string[]; colleague: string[] };
  passed: boolean;
  error?: string;
} = {
  cases: [],
  waits: [],
  newChats: [],
  passed: false,
};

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

function requests(method: string, threadId: string): unknown[] {
  return completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line))
    .filter(
      (entry) =>
        isRecord(entry) &&
        getString(entry, "method") === method &&
        getString(getRecord(entry, "params"), "threadId") === threadId,
    )
    .map((entry) => getRecord(entry, "params"));
}

function toolResults(): string[] {
  return completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) => {
      const items = getRecord(entry, "result")?.contentItems;
      return (Array.isArray(items) && getString(items[0], "text")) || [];
    });
}

function sentDeliveries(): SentDelivery[] {
  return toolResults()
    .filter((text) => text.startsWith('{"messageId"'))
    .flatMap((text) => {
      const deliveries = getRecord({ sent: JSON.parse(text) }, "sent")?.deliveries;
      return (Array.isArray(deliveries) ? deliveries : []).map((delivery) => ({
        outcome: getString(delivery, "outcome"),
        queuedBecause: getString(delivery, "queuedBecause"),
        note: getString(delivery, "note"),
      }));
    });
}

function lastInputText(params: unknown): string {
  const input = isRecord(params) && Array.isArray(params.input) ? params.input : [];
  return (
    input
      .flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : []))
      .join("\n")
      .split("\n")
      .slice(-1)[0] ?? ""
  );
}

async function waitFor<T>(
  label: string,
  read: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

interface FakeControl {
  mode: Mode;
  recipient?: string;
  request?: TeammateMessage;
  newChatFor?: string;
  release?: boolean;
}

async function setControl(control: FakeControl): Promise<void> {
  await writeFile(`${controlPath}.next`, JSON.stringify(control));
  await rename(`${controlPath}.next`, controlPath);
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
let busyMessageMode: BusyMessageMode = "steer";
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  busyMessageMode: () => busyMessageMode,
});

try {
  await runCauseEffect(agents.initialize());
  for (const mode of ["lost", "late", "taken"] as const) {
    await setControl({ mode });
    const agent = await runCauseEffect(
      agents.createAgent({
        name: `Steer ${mode}`,
        description: "Checks a Codex steer that the turn did not read.",
        avatarSeed: `steer-${mode}`,
        avatarHue: null,
        initialMessage: "First message.",
      }),
    );
    const threadId = await waitFor("the held turn", () => {
      const session = store.activeProviderSession(agent.id)?.externalSessionId;
      return session && requests("turn/start", session).length === 1 ? session : null;
    });
    await waitFor(
      "the running turn",
      async () => (await runCauseEffect(agents.readConversation(agent.id))).activeTurnId,
    );
    const steerText = `Steered message ${mode}.`;
    const receipt = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: steerText }));
    const steerId = receipt.deliveries[0]?.id;
    assert(steerId, `${mode}: the message has no delivery`);
    await waitFor(`${mode}: all messages to end`, () => {
      const deliveries = agents.listQueue(agent.id).deliveries;
      return deliveries.length === 2 && deliveries.every((delivery) => delivery.status === "completed");
    });
    const snapshot = await waitFor(`${mode}: the idle conversation`, async () => {
      const current = await runCauseEffect(agents.readConversation(agent.id));
      return current.activeTurnId === null ? current : null;
    });
    const result: CaseReport = {
      mode,
      threadId,
      steerRequests: requests("turn/steer", threadId).length,
      turnStarts: requests("turn/start", threadId).map(lastInputText),
      deliveries: agents.listQueue(agent.id).deliveries.map(({ id, status }) => ({ id, status })),
      steeredUserMessages: snapshot.messages.filter(
        (message) => message.author === "user" && message.text.includes(steerText),
      ).length,
      assistantTexts: snapshot.messages.filter((message) => message.author !== "user").map((message) => message.text),
      activeTurnId: snapshot.activeTurnId,
      passed: false,
    };
    report.cases.push(result);
    assert.equal(result.steerRequests, 1, `${mode}: OpenBot did not steer the message one time`);
    assert.equal(result.steeredUserMessages, 1, `${mode}: the message shows ${result.steeredUserMessages} times`);
    assert.equal(result.activeTurnId, null, `${mode}: a turn stays active`);
    if (mode === "taken") {
      assert.equal(result.turnStarts.length, 1, `${mode}: OpenBot sent the read message again`);
      assert.ok(result.assistantTexts.includes("Both answered."), `${mode}: no answer`);
    } else {
      assert.equal(result.turnStarts.length, 2, `${mode}: no follow-up turn for the unread message`);
      assert.ok(result.turnStarts[1]?.includes(steerText), `${mode}: the follow-up turn has another message`);
      assert.ok(result.assistantTexts.includes(`Answered: ${steerText}`), `${mode}: the message got no answer`);
    }
    result.passed = true;
  }
  await setControl({ mode: "teammate" });
  const recipient = await runCauseEffect(
    agents.createAgent({
      name: "Steer teammate",
      description: "Checks a user message sent during a teammate's request.",
      avatarSeed: "steer-teammate",
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await waitFor("the first answer", () => {
    const deliveries = agents.listQueue(recipient.id).deliveries;
    return deliveries.length === 1 && deliveries[0]?.status === "completed";
  });
  await setControl({ mode: "teammate", recipient: recipient.id });
  const asker = await runCauseEffect(
    agents.createAgent({
      name: "Teammate asker",
      description: "Sends a request to the other agent.",
      avatarSeed: "teammate-asker",
      avatarHue: null,
      initialMessage: "ASK-TEAMMATE now.",
    }),
  );
  const teammateThreadId = await waitFor("the teammate request turn", () => {
    const session = store.activeProviderSession(recipient.id)?.externalSessionId;
    return session && requests("turn/start", session).length === 2 ? session : null;
  });
  await waitFor(
    "the running teammate request",
    async () => (await runCauseEffect(agents.readConversation(recipient.id))).activeTurnId,
  );
  const userText = "Message during a teammate request.";
  const receipt = await runCauseEffect(agents.sendMessage({ agentId: recipient.id, text: userText }));
  const userDeliveryId = receipt.deliveries[0]?.id;
  assert(userDeliveryId, "teammate: the message has no delivery");
  await waitFor("teammate: the message to wait in the queue", () =>
    agents
      .listQueue(recipient.id)
      .deliveries.some(
        (delivery) =>
          delivery.id === userDeliveryId && delivery.status === "queued" && delivery.steerFallback === "steer-failed",
      ),
  );
  await setControl({ mode: "teammate", recipient: recipient.id, release: true });
  await waitFor("teammate: all messages to end", () => {
    const deliveries = agents.listQueue(recipient.id).deliveries;
    return deliveries.length === 3 && deliveries.every((delivery) => delivery.status === "completed");
  });
  const teammateSnapshot = await waitFor("teammate: the idle conversation", async () => {
    const current = await runCauseEffect(agents.readConversation(recipient.id));
    return current.activeTurnId === null ? current : null;
  });
  const teammateCase: CaseReport = {
    mode: "teammate",
    threadId: teammateThreadId,
    steerRequests: requests("turn/steer", teammateThreadId).length,
    turnStarts: requests("turn/start", teammateThreadId).map(lastInputText),
    deliveries: agents.listQueue(recipient.id).deliveries.map(({ id, status }) => ({ id, status })),
    steeredUserMessages: teammateSnapshot.messages.filter(
      (message) => message.author === "user" && message.text.includes(userText),
    ).length,
    assistantTexts: teammateSnapshot.messages
      .filter((message) => message.author !== "user")
      .map((message) => message.text),
    activeTurnId: teammateSnapshot.activeTurnId,
    passed: false,
  };
  report.cases.push(teammateCase);
  assert.equal(teammateCase.steerRequests, 0, "teammate: OpenBot steered the message into the teammate request");
  assert.equal(teammateCase.turnStarts.length, 3, "teammate: the message did not get its own turn");
  assert.ok(teammateCase.turnStarts[2]?.includes(userText), "teammate: the own turn has another message");
  assert.ok(teammateCase.assistantTexts.includes(`Answered: ${userText}`), "teammate: the message got no answer");
  teammateCase.passed = true;

  const idle = (agentId: string) =>
    waitFor("an idle agent", async () => {
      const deliveries = agents.listQueue(agentId).deliveries;
      const snapshot = await runCauseEffect(agents.readConversation(agentId));
      return snapshot.activeTurnId === null && deliveries.every((delivery) => delivery.status === "completed");
    });
  const result = await waitFor("the teammate's result", () =>
    agents.listQueue(asker.id).deliveries.find((delivery) => delivery.sender.kind === "agent"),
  );
  const colleague = await runCauseEffect(
    agents.createAgent({
      name: "Second asker",
      description: "Starts the recipient's turn with a request.",
      avatarSeed: "second-asker",
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  const teammates = [recipient.id, asker.id, colleague.id];
  const sendAs = async (senderId: string, recipientId: string, request: TeammateMessage) => {
    const before = sentDeliveries().length;
    await setControl({ mode: "teammate", recipient: recipientId, request });
    await runCauseEffect(agents.sendMessage({ agentId: senderId, text: "ASK-TEAMMATE now." }));
    return waitFor("the send_message result", () => sentDeliveries()[before]);
  };
  const running = (agentId: string) =>
    waitFor("the held turn", async () => (await runCauseEffect(agents.readConversation(agentId))).activeTurnId);
  const releaseAll = async () => {
    await setControl({ mode: "teammate", release: true });
    for (const agentId of teammates) await idle(agentId);
  };
  await runCauseEffect(store.updateAgent({ agentId: recipient.id, allowNewChat: true }));
  const newChatAsked = (status: string) =>
    waitFor("the start_new_chat result", () => toolResults().some((text) => text.includes(`"status":"${status}"`)));
  const reply = { replyToMessageId: result.messageId, text: "Here is what you need." };
  const resultsFor = (agentId: string) =>
    agents
      .listQueue(agentId)
      .deliveries.filter((delivery) => delivery.sender.kind === "agent" && delivery.sender.agentId === recipient.id)
      .map((delivery) => delivery.text);
  const waitCases = [
    { name: "request", turn: "teammate", request: { text: OWN_TURN_REQUEST }, reason: "own-turn" },
    { name: "notice", turn: "teammate", request: { text: "For information.", expectsReply: false }, reason: null },
    { name: "reply that expects an answer", turn: "teammate", request: reply, reason: "reply-expects-answer" },
    { name: "reply for information", turn: "teammate", request: { ...reply, expectsReply: false }, reason: null },
    { name: "request in a person's turn", turn: "person", request: { text: "Request." }, reason: "person-turn" },
    {
      name: "notice before its own new chat",
      turn: "own-chat",
      request: { text: "For information.", expectsReply: false },
      reason: "own-turn",
    },
    { name: "reply after it asked for a new chat", turn: "new-chat", request: reply, reason: "new-chat" },
    { name: "reply in Queue mode", turn: "queue", request: reply, reason: "recipient-queues" },
  ] as const;
  for (const { name, turn, request, reason } of waitCases) {
    await releaseAll();
    busyMessageMode = turn === "queue" ? "queue" : "steer";
    if (turn === "person") {
      await setControl({ mode: "teammate" });
      await runCauseEffect(agents.sendMessage({ agentId: recipient.id, text: "HOLD-TURN" }));
    } else {
      const text = turn === "own-chat" ? "HOLD-TURN OWN-NEW-CHAT" : "HOLD-TURN";
      await sendAs(colleague.id, recipient.id, { text });
    }
    await running(recipient.id);
    if (turn === "own-chat") await newChatAsked("requested");
    if (turn === "new-chat") {
      await setControl({ mode: "teammate", newChatFor: recipient.id });
      await runCauseEffect(agents.sendMessage({ agentId: asker.id, text: "ASK-TEAMMATE now." }));
      await newChatAsked("waiting");
      await idle(asker.id);
    }
    const sent = await sendAs(asker.id, recipient.id, request);
    const found: WaitCase = { name, ...sent };
    report.waits.push(found);
    assert.equal(found.outcome, reason ? "queued" : "steered", `${name}: wrong outcome`);
    assert.equal(found.queuedBecause, reason, `${name}: wrong reason`);
    assert.equal(Boolean(found.note), Boolean(reason), `${name}: the note does not match the wait`);
    if (name === "request") {
      await releaseAll();
      report.requestResults = { asker: resultsFor(asker.id), colleague: resultsFor(colleague.id) };
      assert.ok(
        report.requestResults.asker.includes(`Answered: ${OWN_TURN_REQUEST}`),
        "request: the asker did not get the result of its request",
      );
      assert.deepEqual(
        report.requestResults.colleague,
        ["Teammate answered."],
        "request: the other agent did not get only its own result",
      );
    }
  }
  await releaseAll();

  busyMessageMode = "steer";
  const chat = async () => (await runCauseEffect(agents.readConversation(recipient.id))).messages;
  const resets = async () => (await chat()).filter(isContextResetMarker).length;
  const askForOwnNewChat = async <T>(start: () => Promise<T>) => {
    const before = toolResults().length;
    await setControl({ mode: "teammate", newChatFor: recipient.id });
    const started = await start();
    return { started, toolResult: await waitFor("the start_new_chat result", () => toolResults()[before]) };
  };
  const routine = agents.createRoutine({
    agentId: recipient.id,
    name: "Daily new chat",
    instruction: "ASK-TEAMMATE now.",
    active: false,
    timezone: "UTC",
    schedule: { kind: "daily", time: "03:00" },
    runIn: "chat",
  });
  for (const personWorks of [false, true]) {
    const name = personWorks ? "routine during a person's turn" : "routine while the chat is idle";
    const personText = `${personWorks ? "HOLD-TURN" : "Work"} before the ${name}`;
    await setControl({ mode: "teammate" });
    await runCauseEffect(agents.sendMessage({ agentId: recipient.id, text: personText }));
    const personTurn = personWorks ? await running(recipient.id) : null;
    if (!personWorks) await idle(recipient.id);
    const before = await resets();
    const { started: run, toolResult } = await askForOwnNewChat(() =>
      runCauseEffect(agents.testRoutine({ agentId: recipient.id, routineId: routine.id })),
    );
    assert(run.deliveryId, `${name}: the run has no delivery`);
    assert.notEqual(mailbox.taskIdForDelivery(run.deliveryId), null, `${name}: the run is not in its own thread`);
    const order = async () =>
      (await chat()).flatMap((message) => {
        if (isContextResetMarker(message)) return ["new chat"];
        if (message.id === routineReportMessageId(run.id)) return ["report"];
        return message.author === "user" && message.text.includes(personText) ? ["person"] : [];
      });
    const found: NewChatCase = { name, toolResult, personTurnKept: null, order: [] };
    report.newChats.push(found);
    assert.match(toolResult, /"status":"requested"/, `${name}: OpenBot refused the new chat`);
    if (personWorks) {
      await waitFor(`${name}: the report`, async () => (await order()).includes("report"));
      await waitFor(`${name}: the closed run`, () =>
        agents
          .listRoutineRuns({ agentId: recipient.id, routineId: routine.id })
          .some(({ id, status }) => id === run.id && status === "succeeded"),
      );
      const { activeTurnId } = await runCauseEffect(agents.readConversation(recipient.id));
      found.personTurnKept = activeTurnId === personTurn && (await resets()) === before;
      assert.ok(found.personTurnKept, `${name}: the new chat did not wait for the person's turn`);
      await setControl({ mode: "teammate", release: true });
    }
    await waitFor(`${name}: the new chat`, async () => (await resets()) === before + 1);
    found.order = (await order()).slice(-3);
    assert.deepEqual(found.order, ["person", "report", "new chat"], `${name}: wrong order`);
  }
  for (const stopped of [true, false]) {
    const name = stopped ? "stopped routine run" : "teammate request during a routine run";
    await runCauseEffect(agents.sendMessage({ agentId: recipient.id, text: `Work before the ${name}` }));
    await idle(recipient.id);
    agents.updateRoutine({
      agentId: recipient.id,
      routineId: routine.id,
      instruction: "HOLD-TURN OWN-NEW-CHAT",
    });
    const before = await resets();
    const { started: run, toolResult } = await askForOwnNewChat(() =>
      runCauseEffect(agents.testRoutine({ agentId: recipient.id, routineId: routine.id })),
    );
    assert.match(toolResult, /"status":"requested"/, `${name}: OpenBot refused the new chat`);
    if (stopped) {
      await runCauseEffect(agents.stopRoutineRun({ agentId: recipient.id, routineId: routine.id, runId: run.id }));
      await setControl({ mode: "teammate" });
      const task = await runCauseEffect(agents.startTask({ agentId: recipient.id, text: "Side work." }));
      await waitFor(`${name}: the end of the side work`, () =>
        agents
          .listTasks(recipient.id)
          .tasks.some(({ id, state }) => id === task.id && (state === "idle" || state === "closed")),
      );
    } else {
      const asked = await askForOwnNewChat(() =>
        runCauseEffect(agents.sendMessage({ agentId: asker.id, text: "ASK-TEAMMATE now." })),
      );
      assert.match(asked.toolResult, /"status":"started"/, `${name}: the teammate's new chat did not start at once`);
    }
    await releaseAll();
    report.newChats.push({ name, toolResult, personTurnKept: null, order: [] });
    assert.equal(await resets(), before + (stopped ? 0 : 1), `${name}: wrong number of new chats`);
  }
  const resetsBeforeTask = await resets();
  const { toolResult } = await askForOwnNewChat(() =>
    runCauseEffect(agents.startTask({ agentId: recipient.id, text: "ASK-TEAMMATE now." })),
  );
  await releaseAll();
  report.newChats.push({ name: "task", toolResult, personTurnKept: null, order: [] });
  assert.match(toolResult, /only from your own chat or a run of your own routine/, "task: no refusal");
  assert.equal(await resets(), resetsBeforeTask, "task: a new chat started");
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
