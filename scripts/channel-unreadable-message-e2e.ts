import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary, ChannelMessage, ChannelTask, ConversationSnapshot } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { ChannelImages } from "../src/backend/channel-images";
import { ChannelService } from "../src/backend/channel-service";
import type { ChannelAssignment } from "../src/backend/channel-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-unreadable-message-e2e");
const PERSON = { id: "member-e2e", name: "Owner" };
const MESSAGE_COUNT = 12;
const UNREADABLE = new Set([4, 9, MESSAGE_COUNT]);
const LONG_ID = 9;
const REPAIRABLE = 6;
const TURN_ID = "turn-e2e";

interface Checks {
  allMessages?: number[];
  repairedTraceDropped?: boolean;
  newestThree?: number[];
  firstPage?: { messages: number[]; olderCursor: number | null; throughSequence: number };
  olderPage?: { messages: number[]; olderCursor: number | null };
  messagesById?: number[];
  unreadableMessage?: ChannelMessage | null;
  messagesAfter?: number[];
  messagesOfTurns?: number[];
  rewrittenSequence?: number | null;
  listedLastMessage?: string | null;
  repeatedCapture?: { storedRows: number; newRevisions: number; newEvents: number };
  shownAfterHistoryDelete?: number[];
}

interface Report {
  checks: Checks;
  passed: boolean;
  failure?: string;
}
const report: Report = { checks: {}, passed: false };

const lead: AgentSummary = {
  id: "agent-lead",
  name: "Lead",
  title: "",
  description: "",
  notifications: false,
  provider: "codex",
  model: "gpt-5.5",
  reasoningEffort: "xhigh",
  threadId: null,
  workspacePath: "/workspace",
  preview: "",
  updatedAt: null,
  avatarSeed: "agent-lead",
  avatarHue: null,
  avatarUrl: null,
};

const messageId = (sequence: number) => `message-${sequence}`.padEnd(sequence === LONG_ID ? 420 : 0, "A");

function storedMessageJson(channelId: string, sequence: number): string {
  return JSON.stringify({
    id: messageId(sequence),
    channelId,
    sequence,
    author: {
      kind: UNREADABLE.has(sequence) && sequence !== LONG_ID ? "robot" : "agent",
      id: lead.id,
      name: lead.name,
    },
    taskId: null,
    superseded: false,
    message: {
      id: messageId(sequence),
      author: "assistant",
      text: `Message ${sequence}`,
      status: "completed",
      turnId: TURN_ID,
      createdAt: `2026-12-09T00:00:${String(sequence).padStart(2, "0")}.000Z`,
      ...(sequence === REPAIRABLE ? { trace: { startedAt: 7, steps: "not a list" } } : {}),
    },
  });
}

const sequences = (messages: readonly ChannelMessage[]) => messages.map((message) => message.sequence);
const readable = Array.from({ length: MESSAGE_COUNT }, (_, index) => index + 1).filter(
  (sequence) => !UNREADABLE.has(sequence),
);

const directory = await mkdtemp(join(tmpdir(), "openbot-channel-unreadable-"));
const database = new OpenBotDatabase(directory);

try {
  await Effect.runPromise(database.initialize());
  const mailbox = new MailboxStore(directory, join(directory, "shared"), database);
  const service = new ChannelService(database, mailbox, new ChannelImages(join(directory, "channel-images")), {
    agents: () => [lead],
    generate: () => Effect.never,
    schedule: () => {},
    interrupt: () => Effect.void,
    busy: () => false,
    changed: () => {},
    error: (error) => {
      throw error;
    },
  });
  const channelId = randomUUID();
  await runCauseEffect(
    service.command(
      {
        type: "save",
        operationId: randomUUID(),
        channelId,
        draft: {
          name: "Team",
          title: "Unreadable",
          instructions: "",
          members: [{ agentId: lead.id }],
          leadAgentId: lead.id,
        },
      },
      PERSON,
    ),
  );
  const insert = database.connection.prepare(
    "INSERT INTO projection_channel_messages (channel_id, message_id, sequence, message_json) VALUES (?, ?, ?, ?)",
  );
  for (let sequence = 1; sequence <= MESSAGE_COUNT; sequence += 1)
    insert.run(channelId, messageId(sequence), sequence, storedMessageJson(channelId, sequence));
  const store = service.store;

  const all = store.messages(channelId);
  report.checks.allMessages = sequences(all);
  assert.deepEqual(sequences(all), readable, "The channel did not show every readable message.");
  const repaired = all.find((message) => message.sequence === REPAIRABLE);
  report.checks.repairedTraceDropped = repaired?.message.trace === undefined;
  assert.equal(repaired?.message.trace, undefined, "A message with a bad trace was not repaired.");

  const newest = store.messages(channelId, undefined, 3);
  report.checks.newestThree = sequences(newest);
  assert.deepEqual(sequences(newest), readable.slice(-3), "A limited read did not fill up past unreadable rows.");

  const page = store.page(channelId, undefined, 4);
  report.checks.firstPage = {
    messages: sequences(page.messages),
    olderCursor: page.olderCursor,
    throughSequence: page.throughSequence,
  };
  assert.deepEqual(sequences(page.messages), [7, 8, 10, 11], "The first page did not fill past unreadable rows.");
  assert.equal(page.olderCursor, 7, "The first page lost its cursor.");
  assert.equal(page.throughSequence, MESSAGE_COUNT, "The newest unreadable row changed the latest sequence.");
  const older = store.page(channelId, page.olderCursor ?? 0, 4);
  report.checks.olderPage = { messages: sequences(older.messages), olderCursor: older.olderCursor };
  assert.deepEqual(sequences(older.messages), [2, 3, 5, 6], "An unreadable row at the page edge hid older history.");
  assert.equal(older.olderCursor, 2, "The older page lost its cursor.");

  const byId = store.messagesById(channelId, [messageId(3), messageId(4), messageId(5)]);
  const byIdSequences = sequences(byId).sort((left, right) => left - right);
  report.checks.messagesById = byIdSequences;
  assert.deepEqual(byIdSequences, [3, 5], "Reading messages by ID failed on an unreadable row.");
  report.checks.unreadableMessage = store.message(channelId, messageId(4));
  assert.equal(store.message(channelId, messageId(4)), null, "One unreadable message was not read as missing.");
  assert.equal(store.message(channelId, messageId(5))?.sequence, 5, "A readable message was not read.");
  const after = sequences(store.messagesAfter(channelId, 7));
  report.checks.messagesAfter = after;
  assert.deepEqual(after, [8, 10, 11], "Reading newer messages failed on an unreadable row.");

  const ofTurns = sequences(store.messagesOfTurns(channelId, 7, [TURN_ID]));
  report.checks.messagesOfTurns = ofTurns;
  assert.deepEqual(ofTurns, [8, 10, 11], "Reading the messages of a turn failed on an unreadable row.");

  const healed: ChannelMessage = {
    id: messageId(4),
    channelId,
    sequence: 0,
    author: { kind: "agent", id: lead.id, name: lead.name },
    taskId: null,
    superseded: false,
    message: {
      id: messageId(4),
      author: "assistant",
      text: "Message 4",
      status: "completed",
      createdAt: "2026-12-09T00:00:04.000Z",
    },
  };
  store.update(store.get(channelId), { messages: [healed] });
  const rewritten = store.message(channelId, messageId(4));
  report.checks.rewrittenSequence = rewritten?.sequence ?? null;
  assert.equal(rewritten?.sequence, 4, "A new write of an unreadable message did not keep its place.");

  const summary = store.list(PERSON.id).find((item) => item.id === channelId);
  report.checks.listedLastMessage = summary?.lastMessage?.text ?? null;
  assert.ok(summary, "The channel is missing from the list.");

  const task: ChannelTask = {
    id: "task-live",
    channelId,
    parentTaskId: null,
    rootTaskId: "task-live",
    ownerAgentId: lead.id,
    requestMessageId: messageId(1),
    instruction: "Answer.",
    attachmentDraftIds: [],
    expectedResult: "",
    sourceMessageIds: [],
    dependencies: [],
    resources: [],
    state: "running",
    revision: 0,
    assignmentCount: 1,
    error: null,
  };
  const assignment: ChannelAssignment = {
    id: "assignment-live",
    channelId,
    taskId: task.id,
    agentId: lead.id,
    taskRevision: 0,
    requestMessageId: task.requestMessageId,
    resources: [],
    deliveryId: null,
    turnId: "turn-live",
    state: "running",
    throughSequence: 0,
    summaryVersion: 0,
    awaitedTaskIds: [],
    pendingRevision: null,
    pendingOutcome: null,
  };
  store.update(store.get(channelId), { tasks: [task], assignments: [assignment] });
  const longIds = ["B", "C"].map((letter) => letter.repeat(420));
  const snapshot: ConversationSnapshot = {
    agentId: lead.id,
    threadId: store.context(channelId, lead.id).threadId,
    activeTurnId: assignment.turnId,
    revision: 1,
    messages: longIds.map((id, index) => ({
      id,
      turnId: "turn-live",
      author: "assistant",
      text: `Live answer ${index}`,
      status: "completed",
      itemType: "agentMessage",
      createdAt: "2026-12-22T00:00:00.000Z",
    })),
  };
  const count = (sql: string, ...values: string[]) =>
    Number(database.connection.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get(...values)?.count);
  const events = () => count("orchestration_events WHERE aggregate_id = ?", channelId);
  assert.equal(service.event({ type: "conversation", snapshot }), true, "The channel did not take the event.");
  const storedRows = count(
    "projection_channel_messages WHERE channel_id = ? AND message_id IN (SELECT value FROM json_each(?))",
    channelId,
    JSON.stringify(longIds),
  );
  const [revision, eventCount] = [store.get(channelId).revision, events()];
  for (let run = 0; run < 3; run += 1) service.event({ type: "conversation", snapshot });
  const repeatedCapture = {
    storedRows,
    newRevisions: store.get(channelId).revision - revision,
    newEvents: events() - eventCount,
  };
  report.checks.repeatedCapture = repeatedCapture;
  assert.deepEqual(
    repeatedCapture,
    { storedRows: 2, newRevisions: 0, newEvents: 0 },
    "The same unreadable messages were written again on each event.",
  );

  store.deleteHistory(store.get(channelId));
  const remaining = sequences(store.messages(channelId));
  report.checks.shownAfterHistoryDelete = remaining;
  assert.deepEqual(remaining, [], "A repaired message still shows after the history was deleted.");
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  database.close();
  await rm(directory, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${join(OUT, "report.json")}\n`);
}
