import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type AgentEvent,
  type AttachmentSummary,
  type ChannelMessage,
  type ConversationMessage,
  DEFAULT_RETENTION_POLICY,
  type RetentionPolicy,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentMemoryStore } from "../src/backend/agent-memory-store";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { AgentThreadStore } from "../src/backend/agent-threads/agent-thread-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { WorkflowRunStore } from "../src/backend/workflows/workflow-run-store";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";

const LARGE_CHAT = 2_000;
const OUT = resolve(import.meta.dirname, "../.openbot-build/retention-e2e");
const DAY = 24 * 60 * 60_000;
const root = await mkdtemp(join(tmpdir(), "openbot-retention-"));
const userData = join(root, "user-data");
const home = join(root, "home");
mkdirSync(home, { recursive: true });
mkdirSync(userData, { recursive: true });

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { passed: boolean; steps: Step[] } = { passed: false, steps: [] };

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  process.stdout.write(`- ${name}\n`);
  try {
    const value = await run();
    report.steps.push({ name, passed: true, detail: value });
    return value;
  } catch (error) {
    report.steps.push({ name, passed: false, error: error instanceof Error ? (error.stack ?? "") : String(error) });
    throw error;
  }
}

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

const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const savedFiles = new Set<string>();
let policy: RetentionPolicy = structuredClone(DEFAULT_RETENTION_POLICY);
let readPolicy = () => policy;

async function open() {
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  await runCauseEffect(store.initialize());
  await runCauseEffect(mailbox.initialize());
  const service = new AgentService({
    store,
    mailbox,
    browser,
    retention: { policy: () => readPolicy(), savedFiles: () => savedFiles, filesDeleted: () => {} },
  });
  return { database, store, mailbox, service, threads: new AgentThreadStore(database) };
}

let app = await open();

async function newAgent(name: string) {
  const agent = await runCauseEffect(
    app.service.createAgentProfile({ name, description: name, avatarSeed: name.toLowerCase(), avatarHue: null }),
  );
  return { id: agent.id, threadId: app.store.ensureThreadIdNow(agent.id) };
}

function write(agentId: string, threadId: string, message: ConversationMessage): void {
  app.database.persistConversationChanges({
    agentId,
    threadId,
    activeTurnId: null,
    changedMessages: [message],
    eventType: "conversation.message-appended",
  });
}

function say(agentId: string, threadId: string, text: string, days: number, files: AttachmentSummary[] = []): string {
  const id = randomUUID();
  write(agentId, threadId, {
    id,
    author: "agent",
    text,
    createdAt: ago(days),
    status: "completed",
    ...(files.length ? { attachments: files } : {}),
  });
  return id;
}

async function send(
  agentId: string,
  threadId: string,
  text: string,
  days: number,
  fileName: string,
  lane: { taskId?: string; channelId?: string } = {},
) {
  const path = join(root, fileName);
  writeFileSync(path, `content of ${fileName}`);
  const [draft] = await runCauseEffect(app.mailbox.prepareAttachments([path]));
  assert.ok(draft);
  const receipt = await runCauseEffect(
    app.mailbox.enqueue({
      sender: { kind: "user" },
      recipientAgentIds: [agentId],
      text,
      draftIds: [draft.id],
      ...lane,
    }),
  );
  const delivery = receipt.deliveries[0];
  assert.ok(delivery);
  await runCauseEffect(app.mailbox.markStarting(delivery.id));
  await runCauseEffect(app.mailbox.markRunning(delivery.id, `turn-${delivery.id}`));
  await runCauseEffect(app.mailbox.markTerminal(delivery.id, "completed"));
  const file = app.mailbox.listStoredFiles().find((stored) => stored.messageId === receipt.messageId);
  assert.ok(file);
  write(agentId, threadId, {
    id: delivery.id,
    author: "user",
    text,
    createdAt: ago(days),
    status: "completed",
    attachments: [file.attachment],
  });
  return { id: delivery.id, file: file.attachment, path: file.path };
}

function thread(agentId: string, title: string, archivedDays: number | null, lastDays: number) {
  const task = app.threads.create({ agentId, origin: "user", title, titleSource: "agent" });
  app.database.connection
    .prepare("UPDATE projection_agent_threads SET created_at = ?, updated_at = ?, archived_at = ? WHERE thread_id = ?")
    .run(ago(lastDays), ago(archivedDays ?? lastDays), archivedDays === null ? null : ago(archivedDays), task.threadId);
  return task;
}

function messageIds(threadId: string): string[] {
  return app.database.threadMessageIds(threadId);
}

function databaseText(): string {
  const { connection } = app.database;
  const tables = connection
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%_search%' AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  return tables
    .map((table) => JSON.stringify(connection.prepare(`SELECT * FROM "${String(table.name)}"`).all()))
    .join("\n");
}

function assertGone(...markers: string[]): void {
  const text = databaseText();
  for (const marker of markers) assert.equal(text.includes(marker), false, `"${marker}" is gone from every table.`);
}

function healthy(): void {
  const { connection } = app.database;
  assert.equal(connection.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  assert.deepEqual(connection.prepare("PRAGMA foreign_key_check").all(), []);
}

function pin(threadId: string, messageId: string): void {
  app.database.connection
    .prepare("INSERT INTO projection_pinned_thread_messages VALUES (?, ?, ?, 'person', NULL, NULL)")
    .run(threadId, messageId, ago(0));
}

async function runWhile(onPolicyRead: () => RetentionPolicy | undefined): Promise<void> {
  readPolicy = () => onPolicyRead() ?? policy;
  try {
    await run();
  } finally {
    readPolicy = () => policy;
  }
}

const run = () => Effect.runPromise(app.service.runRetention());
const preview = (next: RetentionPolicy) => runCauseEffect(app.service.previewRetention(next));
const stored = (id: string) => app.mailbox.listStoredFiles([id]).length === 1;

function channelMessage(
  channelId: string,
  text: string,
  days: number,
  files: AttachmentSummary[] = [],
): ChannelMessage {
  const id = randomUUID();
  return {
    id,
    channelId,
    sequence: 0,
    author: { kind: "member", id: "owner", name: "Owner" },
    taskId: null,
    superseded: false,
    message: {
      id,
      author: "user",
      text,
      createdAt: ago(days),
      status: "completed",
      ...(files.length ? { attachments: files } : {}),
    },
  };
}

try {
  await step("Off: nothing is deleted, also with old data", async () => {
    const agent = await newAgent("Off");
    const old = thread(agent.id, "Old archived", 200, 300);
    say(agent.id, old.threadId, "OFF-THREAD", 300);
    say(agent.id, agent.threadId, "OFF-MAIN", 300);
    await run();
    assert.ok(app.threads.task(old.taskId));
    assert.equal(messageIds(agent.threadId).length, 1);
    policy = { ...structuredClone(DEFAULT_RETENTION_POLICY), kinds: ["threads", "main"] };
    const counted = await preview({ ...policy, enabled: true });
    assert.equal(counted.delete.threads, 1);
    assert.equal(counted.delete.main, 1);
    assert.ok(app.threads.task(old.taskId), "A preview changes nothing.");
    await runCauseEffect(app.service.deleteTask({ agentId: agent.id, taskId: old.taskId }));
    return counted;
  });

  await step("Side threads: archive, restore time, pins, and files that stay", async () => {
    const agent = await newAgent("Threads");
    const idle = thread(agent.id, "Idle", null, 20);
    const recent = thread(agent.id, "Recent", null, 5);
    const due = thread(agent.id, "Due", 17, 40);
    const file = await send(agent.id, due.threadId, "THREAD-DUE-TEXT", 40, "due.txt", { taskId: due.taskId });
    const late = thread(agent.id, "Archived late", 3, 90);
    say(agent.id, late.threadId, "LATE", 90);
    const active = thread(agent.id, "Archived early, last message is new", 17, 40);
    say(agent.id, active.threadId, "ACTIVE", 20);
    const pinned = thread(agent.id, "Pinned", 60, 90);
    const pin = say(agent.id, pinned.threadId, "PINNED", 90);
    app.database.connection
      .prepare("INSERT INTO projection_pinned_thread_messages VALUES (?, ?, ?, 'person', NULL, NULL)")
      .run(pinned.threadId, pin, ago(80));
    policy = { ...DEFAULT_RETENTION_POLICY, enabled: true, kinds: ["threads"] };
    const counted = await preview(policy);
    assert.deepEqual([counted.archive.threads, counted.delete.threads, counted.files], [1, 1, 0]);
    await run();
    assert.ok(app.threads.task(idle.taskId)?.closedAt, "An idle thread is archived.");
    assert.equal(app.threads.task(recent.taskId)?.closedAt, null);
    assert.equal(app.threads.task(due.taskId), null, "An archived thread is deleted after its restore time.");
    assert.ok(app.threads.task(late.taskId), "A late archive keeps the full restore time.");
    assert.ok(app.threads.task(active.taskId), "The last message counts.");
    assert.ok(app.threads.task(pinned.taskId), "A thread with a pin stays.");
    assertGone("THREAD-DUE-TEXT");
    assert.ok(stored(file.file.id) && existsSync(file.path), "The file stays in the Library.");
    const [kept] = app.mailbox.listStoredFiles([file.file.id]);
    assert.equal(kept?.agentId, agent.id);
    healthy();
    return counted;
  });

  await step("Main chat: old messages go, pinned and new messages stay, unused files go", async () => {
    const agent = await newAgent("Main");
    const threadId = agent.threadId;
    const old = await send(agent.id, threadId, "MAIN-OLD-TEXT", 45, "main-old.txt");
    const shared = await send(agent.id, threadId, "MAIN-SHARED-TEXT", 44, "shared.txt");
    const saved = await send(agent.id, threadId, "MAIN-SAVED-TEXT", 43, "saved.txt");
    savedFiles.add(saved.file.id);
    const pin = say(agent.id, threadId, "MAIN-PINNED", 60);
    const fresh = say(agent.id, threadId, "MAIN-NEW", 2, [shared.file]);
    app.database.connection
      .prepare("INSERT INTO projection_pinned_thread_messages VALUES (?, ?, ?, 'person', NULL, NULL)")
      .run(threadId, pin, ago(50));
    policy = { enabled: true, kinds: ["main"], archiveDays: 14, deleteDays: 30, files: true };
    const counted = await preview(policy);
    assert.equal(counted.files, 1, "Only the file that nothing else uses is counted.");
    let published: string[] | undefined;
    const onEvent = (event: AgentEvent) => {
      if (event.type === "conversation" && event.snapshot.threadId === threadId)
        published = event.snapshot.messages.map((message) => message.id);
    };
    app.service.on("event", onEvent);
    await run();
    app.service.off("event", onEvent);
    assert.deepEqual(published?.sort(), [pin, fresh].sort(), "An open chat gets the change.");
    assert.deepEqual(messageIds(threadId).sort(), [pin, fresh].sort());
    assertGone("MAIN-OLD-TEXT", "MAIN-SHARED-TEXT", "MAIN-SAVED-TEXT");
    assert.equal(stored(old.file.id), false);
    assert.equal(existsSync(old.path), false, "The unused file is gone from the disk.");
    assert.ok(stored(shared.file.id) && existsSync(shared.path), "A file in a newer message stays.");
    assert.ok(stored(saved.file.id) && existsSync(saved.path), "A file saved in a Library folder stays.");
    healthy();
    return counted;
  });

  await step("Channels: old messages go, the summary and the reading position stay", async () => {
    const agent = await newAgent("Channel");
    const { store } = app.service.channels;
    const channel = store.update(
      store.create(randomUUID(), {
        name: "launch",
        title: "",
        instructions: "",
        members: [{ agentId: agent.id }],
        leadAgentId: agent.id,
      }),
    );
    const oldMessage = channelMessage(channel.id, "CHANNEL-OLD-TEXT", 50);
    const newMessage = channelMessage(channel.id, "CHANNEL-NEW", 1);
    store.update(store.get(channel.id), { messages: [oldMessage, newMessage] });
    store.saveSummary(channel.id, { version: 1, throughSequence: 2, text: "Working summary" });
    const before = store.summary(channel.id);
    policy = { enabled: true, kinds: ["channels"], archiveDays: 14, deleteDays: 30, files: false };
    const counted = await preview(policy);
    assert.equal(counted.delete.channels, 1);
    await run();
    assertGone("CHANNEL-OLD-TEXT");
    assert.ok(databaseText().includes("CHANNEL-NEW"));
    assert.deepEqual(store.summary(channel.id), before, "Agents do not read the channel again.");
    assert.equal((await preview(policy)).delete.channels, 0);
    healthy();
    return counted;
  });

  await step("Channels: a changed policy stops the delete, and kept files go with the channel", async () => {
    const agent = await newAgent("ChannelFiles");
    const { store } = app.service.channels;
    const channel = store.update(
      store.create(randomUUID(), {
        name: "files",
        title: "",
        instructions: "",
        members: [{ agentId: agent.id }],
        leadAgentId: agent.id,
      }),
    );
    const { threadId } = store.context(channel.id, agent.id);
    const file = await send(agent.id, threadId, "CHANNEL-ASSIGNMENT-TEXT", 50, "assignment.txt", {
      channelId: channel.id,
    });
    store.update(store.get(channel.id), { messages: [channelMessage(channel.id, "CHANNEL-STOPPED-TEXT", 50)] });
    policy = { enabled: true, kinds: ["channels"], archiveDays: 14, deleteDays: 30, files: false };
    const progress = join(userData, "openbot-retention-progress-v1.json");
    await runWhile(() =>
      existsSync(progress) && readFileSync(progress, "utf8").includes(channel.id)
        ? { ...policy, deleteDays: 90 }
        : undefined,
    );
    assertGone("CHANNEL-ASSIGNMENT-TEXT");
    assert.ok(databaseText().includes("CHANNEL-STOPPED-TEXT"), "The old policy deletes nothing more.");
    await run();
    assertGone("CHANNEL-STOPPED-TEXT");
    assert.ok(stored(file.file.id) && existsSync(file.path), "The file stays in the Library.");
    await runCauseEffect(app.service.channels.deleteChannel(channel.id));
    assert.equal(stored(file.file.id) || existsSync(file.path), false, "The file goes with its channel.");
    healthy();
  });

  await step("Memories: unused automatic memories are archived, then deleted; own memories stay", async () => {
    const agent = await newAgent("Memory");
    const memories = new AgentMemoryStore(app.database);
    const make = (text: string, usedDays: number, archivedDays: number | null) => {
      const memory = memories.saveAutomatic({ agentId: agent.id, text, sourceTurnId: randomUUID() });
      assert.ok(memory);
      app.database.connection
        .prepare(
          "UPDATE projection_agent_memories SET updated_at = ?, last_used_at = ?, archived_at = ? WHERE memory_id = ?",
        )
        .run(ago(usedDays), ago(usedDays), archivedDays === null ? null : ago(archivedDays), memory.id);
      return memory.id;
    };
    const unusedMemory = make("Likes short answers", 20, null);
    const usedMemory = make("Works on the launch", 2, null);
    const expired = make("MEMORY-EXPIRED-TEXT", 60, 20);
    const late = make("Archived late", 60, 2);
    const own = memories.createManual(agent.id, "My own memory");
    app.database.connection
      .prepare("UPDATE projection_agent_memories SET updated_at = ? WHERE memory_id = ?")
      .run(ago(100), own.id);
    policy = { enabled: true, kinds: ["memories"], archiveDays: 14, deleteDays: 30, files: false };
    const counted = await preview(policy);
    assert.deepEqual([counted.archive.memories, counted.delete.memories], [1, 1]);
    await run();
    assert.equal(memories.isArchived(agent.id, unusedMemory), true);
    assert.equal(memories.isArchived(agent.id, usedMemory), false);
    assert.equal(memories.get(agent.id, expired), null);
    assert.ok(memories.get(agent.id, late));
    assert.equal(memories.isArchived(agent.id, own.id), false);
    healthy();
    return counted;
  });

  await step("Runs: finished runs go, the newest result, open runs and pending deliveries stay", async () => {
    const agent = await newAgent("Runs");
    const routines = new AgentRoutineStore(app.database);
    const routine = routines.create({
      agentId: agent.id,
      name: "Report",
      instruction: "RUN-INSTRUCTION-1",
      active: true,
      timezone: "UTC",
      schedule: { kind: "daily", time: "09:00" },
    });
    const makeRun = (days: number, status: "succeeded" | "queued", instruction: string) => {
      const created = routines.createRun({ ...routine, instruction }, null, "scheduled", ago(days));
      if (status !== "queued") routines.updateRunStatus(created.id, status);
      app.database.connection
        .prepare("UPDATE projection_routine_runs SET created_at = ?, updated_at = ? WHERE run_id = ?")
        .run(ago(days), ago(days), created.id);
      return created.id;
    };
    const oldRun = makeRun(90, "succeeded", "RUN-OLD-TEXT");
    const openRun = makeRun(80, "queued", "RUN-OPEN");
    const newestRun = makeRun(70, "succeeded", "RUN-NEWEST");
    const routineThread = app.threads.create({
      agentId: agent.id,
      origin: "user",
      title: "Report",
      titleSource: "agent",
      routineId: routine.id,
    });
    say(agent.id, routineThread.threadId, "RUN-THREAD-TEXT", 90);
    const openRunMessage = say(agent.id, routineThread.threadId, "RUN-THREAD-OPEN", 75);

    const workflows = new WorkflowStore({ database: app.database });
    const workflow = workflows.create({ title: "Weekly posts" });
    const runs = new WorkflowRunStore({ database: app.database });
    const workflowRun = (days: number, output: string) => {
      const at = new Date(Date.parse(ago(days)));
      const { run: started } = runs.startRun(
        {
          workflowId: workflow.summary.id,
          triggerNodeId: null,
          fromNodeId: null,
          source: "manual",
          scheduledFor: null,
          idempotencyKey: randomUUID(),
          revision: 0,
          graph: { nodes: [], edges: [], strokes: [] },
          payload: null,
        },
        at,
      );
      const added = runs.addStep(
        {
          workflowId: workflow.summary.id,
          runId: started.id,
          nodeId: "write",
          kind: "llm",
          requestId: randomUUID(),
          agentId: null,
          status: "running",
          input: "",
        },
        at,
      );
      runs.settleStep(added.id, { status: "done", output }, at);
      runs.setRunStatus(started.id, "done", null, at);
      return started.id;
    };
    const oldWorkflowRun = workflowRun(90, "WORKFLOW-OLD-TEXT");
    const newestWorkflowRun = workflowRun(60, "WORKFLOW-NEWEST");
    policy = { enabled: true, kinds: ["runs"], archiveDays: 14, deleteDays: 30, files: false };
    const counted = await preview(policy);
    assert.equal(counted.delete.runs, 3, "Two runs and one message of the routine thread.");
    await run();
    const left = app.database.connection
      .prepare("SELECT run_id FROM projection_routine_runs WHERE routine_id = ?")
      .all(routine.id)
      .map((row) => row.run_id);
    assert.deepEqual(left.sort(), [openRun, newestRun].sort());
    assert.equal(left.includes(oldRun), false);
    assert.equal(runs.run(oldWorkflowRun), null);
    assert.ok(runs.run(newestWorkflowRun), "The canvas keeps the newest result of each step.");
    assert.deepEqual(messageIds(routineThread.threadId), [openRunMessage], "The messages of an open run stay.");
    assert.ok(app.threads.task(routineThread.taskId), "The routine keeps its thread.");
    assertGone("RUN-OLD-TEXT", "RUN-THREAD-TEXT", "WORKFLOW-OLD-TEXT");
    healthy();
    return counted;
  });

  await step("A changed policy stops a running cleanup", async () => {
    const agent = await newAgent("Stopped");
    const threadId = agent.threadId;
    for (let index = 0; index < 450; index += 1) say(agent.id, threadId, `Old ${index}`, 50);
    const on: RetentionPolicy = { enabled: true, kinds: ["main"], archiveDays: 14, deleteDays: 30, files: false };
    policy = on;
    let left = 450;
    readPolicy = () => {
      left = messageIds(threadId).length;
      return left < 450 ? { ...on, enabled: false } : on;
    };
    await run();
    readPolicy = () => policy;
    const stoppedAt = messageIds(threadId).length;
    assert.ok(stoppedAt > 0 && stoppedAt < 450, `The cleanup stopped with ${stoppedAt} messages left.`);
    return { stoppedAt };
  });

  await step("A person changes an item during the cleanup: it stays", async () => {
    const agent = await newAgent("Races");
    const { threadId } = agent;
    const threads = ["One", "Two", "Three"].map((title) => thread(agent.id, title, 40, 90));
    policy = { enabled: true, kinds: ["threads"], archiveDays: 14, deleteDays: 30, files: false };
    let restored: string | null = null;
    await runWhile(() => {
      const left = threads.filter((task) => app.threads.task(task.taskId));
      if (!restored && left.length === 2 && left[1]) {
        restored = left[1].taskId;
        app.service.reopenTask({ agentId: agent.id, taskId: restored });
      }
      return undefined;
    });
    assert.deepEqual(
      threads.filter((task) => app.threads.task(task.taskId)).map((task) => task.taskId),
      [restored],
      "The restored thread stays, the other two are deleted.",
    );

    const memories = new AgentMemoryStore(app.database);
    const memoryIds = ["First fact", "Second fact"].map((text) => {
      const memory = memories.saveAutomatic({ agentId: agent.id, text, sourceTurnId: randomUUID() });
      assert.ok(memory);
      app.database.connection
        .prepare(
          "UPDATE projection_agent_memories SET updated_at = ?, last_used_at = ?, archived_at = ? WHERE memory_id = ?",
        )
        .run(ago(90), ago(90), ago(40), memory.id);
      return memory.id;
    });
    policy = { ...policy, kinds: ["memories"] };
    let restoredMemory: string | undefined;
    await runWhile(() => {
      const left = memoryIds.filter((id) => memories.get(agent.id, id));
      if (!restoredMemory && left.length === 1) {
        restoredMemory = left[0];
        assert.ok(restoredMemory);
        memories.restore(agent.id, restoredMemory);
      }
      return undefined;
    });
    assert.ok(restoredMemory && memories.get(agent.id, restoredMemory), "The restored memory stays.");

    const old = Array.from({ length: 150 }, (_, index) => say(agent.id, threadId, `Race ${index}`, 90 - index / 100));
    const pinned = old[120];
    assert.ok(pinned);
    policy = { ...policy, kinds: ["main"] };
    let reads = 0;
    await runWhile(() => {
      if (messageIds(threadId).length === 50 && ++reads === 2) pin(threadId, pinned);
      return undefined;
    });
    assert.equal(messageIds(threadId).length, 50, "A page with a new pin is not deleted.");
    await run();
    assert.deepEqual(messageIds(threadId), [pinned]);
    healthy();
  });

  await step("The sidebar text of a deleted message becomes the newest message that stays", async () => {
    const agent = await newAgent("Preview");
    const [older, newest] = [60, 40].map((days) => ({ id: randomUUID(), createdAt: ago(days) }));
    assert.ok(older && newest);
    write(agent.id, agent.threadId, { ...older, author: "user", text: "Pinned and older", status: "completed" });
    write(agent.id, agent.threadId, { ...newest, author: "user", text: "PREVIEW-TEXT", status: "completed" });
    pin(agent.threadId, older.id);
    app.store.stagePreview(agent.id, "PREVIEW-TEXT")?.();
    policy = { enabled: true, kinds: ["main"], archiveDays: 14, deleteDays: 30, files: false };
    await run();
    assert.equal(app.store.get(agent.id)?.preview, "Pinned and older");
    assertGone("PREVIEW-TEXT");
  });

  await step("Files and messages with another use stay", async () => {
    const agent = await newAgent("Uses");
    const { threadId } = agent;
    const voice = await send(agent.id, threadId, "USES-VOICE", 60, "voice.txt");
    const pinnedVoice = randomUUID();
    write(agent.id, threadId, {
      id: pinnedVoice,
      author: "user",
      text: "Pinned recording",
      createdAt: ago(60),
      status: "completed",
      voiceRecording: voice.file,
    });
    pin(threadId, pinnedVoice);
    const late = await send(agent.id, threadId, "USES-LATE", 60, "late.txt");
    const asset = await send(agent.id, threadId, "USES-ASSET", 60, "asset.txt");
    const request = say(agent.id, threadId, "Tell me when it is ready", 60);
    app.database.connection
      .prepare(
        `INSERT INTO agent_waits (wait_id, agent_id, request_delivery_id, request_text, note, created_at)
         VALUES (?, ?, ?, '', '', ?)`,
      )
      .run(randomUUID(), agent.id, request, ago(60));
    const branch = thread(agent.id, "Branch of an old message", 17, 20);
    say(agent.id, branch.threadId, "Copied", 90);
    const workflow = new WorkflowStore({ database: app.database }).create({ title: "Assets" });
    policy = { enabled: true, kinds: ["threads", "main"], archiveDays: 14, deleteDays: 30, files: true };
    await runWhile(() => {
      if (!messageIds(threadId).includes(asset.id) && !savedFiles.has(late.file.id)) {
        savedFiles.add(late.file.id);
        app.database.connection
          .prepare(
            `INSERT INTO workflow_nodes (workflow_id, node_id, position, kind, x, y, fields_json)
             VALUES (?, 'asset', 0, 'asset', 0, 0, ?)`,
          )
          .run(workflow.summary.id, JSON.stringify({ fileId: asset.file.id }));
      }
      return undefined;
    });
    assert.deepEqual(messageIds(threadId).sort(), [pinnedVoice, request].sort());
    assert.ok(app.threads.task(branch.taskId), "The time of the branch counts, not only its copied messages.");
    assert.ok(stored(voice.file.id) && existsSync(voice.path), "The recording of a pinned message stays.");
    assert.ok(stored(late.file.id) && existsSync(late.path), "A file saved during the cleanup stays.");
    assert.ok(stored(asset.file.id) && existsSync(asset.path), "A file added to a workflow during the cleanup stays.");
    healthy();
  });

  await step("A channel message that cannot be read or a slow page does not stop the cleanup", async () => {
    const agent = await newAgent("Unreadable");
    const { store } = app.service.channels;
    const channel = store.update(
      store.create(randomUUID(), {
        name: "unreadable",
        title: "",
        instructions: "",
        members: [{ agentId: agent.id }],
        leadAgentId: agent.id,
      }),
    );
    store.update(store.get(channel.id), {
      messages: [channelMessage(channel.id, "Bad", 60), channelMessage(channel.id, "UNREADABLE-NEXT", 60)],
    });
    app.database.connection
      .prepare(
        `UPDATE projection_channel_messages SET message_json = json_remove(message_json, '$.author', '$.message.author')
         WHERE channel_id = ? AND json_extract(message_json, '$.message.text') = 'Bad'`,
      )
      .run(channel.id);
    policy = { enabled: true, kinds: ["channels"], archiveDays: 14, deleteDays: 30, files: false };
    await run();
    assertGone("UNREADABLE-NEXT");

    const added = ["SLOW-PAGE-1", "SLOW-PAGE-2", "SLOW-PAGE-3"].map((text) => channelMessage(channel.id, text, 60));
    store.update(store.get(channel.id), { messages: added });
    const readPage = store.messagesBefore.bind(store);
    let reads = 0;
    store.messagesBefore = (channelId, before, after) => {
      const page = readPage(channelId, before, after);
      if (channelId !== channel.id) return page;
      reads += 1;
      const first = page.messages[0];
      if (reads % 2 === 1 || page.messages.length < 2 || !first) return page;
      const row = app.database.connection
        .prepare("SELECT sequence FROM projection_channel_messages WHERE channel_id = ? AND message_id = ?")
        .get(channelId, first.id);
      return { messages: [first], next: Number(row?.sequence) };
    };
    await run();
    store.messagesBefore = readPage;
    assertGone("SLOW-PAGE-1", "SLOW-PAGE-2", "SLOW-PAGE-3");
  });

  await step("An interrupted cleanup leaves no text and no files", async () => {
    const agent = await newAgent("Interrupted");
    const { threadId } = agent;
    const file = await send(agent.id, threadId, "INTERRUPTED-TEXT", 60, "interrupted.txt");
    const on: RetentionPolicy = { enabled: true, kinds: ["main"], archiveDays: 14, deleteDays: 30, files: true };
    policy = on;
    await runWhile(() => {
      if (messageIds(threadId).length === 0) throw new Error("The app stops here.");
      return undefined;
    });
    assert.ok(databaseText().includes("INTERRUPTED-TEXT"), "The stop came before the end of the cleanup.");
    app.database.close();
    app = await open();
    await run();
    assertGone("INTERRUPTED-TEXT");
    assert.equal(stored(file.file.id) || existsSync(file.path), false, "The next cleanup deletes the file.");

    const refused = await send(agent.id, threadId, "REFUSED-FILE", 60, "refused.txt");
    app.database.connection.exec(
      `CREATE TEMP TRIGGER refuse_file_delete BEFORE INSERT ON orchestration_events
       WHEN NEW.event_type = 'mailbox.file-deleted' BEGIN SELECT RAISE(ABORT, 'disk error'); END`,
    );
    await run();
    app.database.connection.exec("DROP TRIGGER refuse_file_delete");
    assert.deepEqual(messageIds(threadId), []);
    assert.ok(stored(refused.file.id) && existsSync(refused.path), "The file delete failed.");
    await run();
    assert.equal(stored(refused.file.id) || existsSync(refused.path), false, "The next cleanup tries it again.");

    say(agent.id, threadId, "OFF-HALFWAY-TEXT", 60);
    await runWhile(() => (messageIds(threadId).length === 0 ? { ...on, enabled: false } : undefined));
    assertGone("OFF-HALFWAY-TEXT");

    say(agent.id, threadId, "OFF-LATER-TEXT", 60);
    await runWhile(() => {
      if (messageIds(threadId).length === 0) throw new Error("The app stops here.");
      return undefined;
    });
    policy = { ...on, enabled: false, files: false };
    await run();
    assertGone("OFF-LATER-TEXT");
    healthy();
  });

  await step("A large chat does not block the app", async () => {
    const agent = await newAgent("Large");
    const threadId = agent.threadId;
    const text = "x".repeat(4_000);
    app.database.connection.exec("PRAGMA synchronous = OFF");
    for (let index = 0; index < LARGE_CHAT; index += 1)
      say(agent.id, threadId, `LARGE ${index} ${text}`, 60 - index / 1_000);
    policy = { enabled: true, kinds: ["main"], archiveDays: 14, deleteDays: 30, files: true };
    let last = performance.now();
    let longest = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 1);
    const started = performance.now();
    await run();
    clearInterval(timer);
    const seconds = (performance.now() - started) / 1_000;
    assert.deepEqual(messageIds(threadId), []);
    assert.ok(longest < 250, `The longest pause was ${Math.round(longest)} ms.`);
    healthy();
    return { messages: LARGE_CHAT, seconds: Math.round(seconds * 10) / 10, longestPauseMs: Math.round(longest) };
  });

  await step("After a restart nothing comes back and the kept file still opens", async () => {
    const counts = () =>
      app.database.connection.prepare("SELECT count(*) AS n FROM projection_thread_messages").get()?.n;
    const before = counts();
    app.database.close();
    app = await open();
    assert.equal(counts(), before);
    const threadIds = app.database.connection
      .prepare("SELECT DISTINCT thread_id FROM projection_thread_messages")
      .all();
    for (const row of threadIds) app.database.rebuildThreadProjection(String(row.thread_id));
    assert.equal(counts(), before, "A rebuild from events does not restore deleted messages.");
    for (const file of app.mailbox.listStoredFiles())
      assert.ok(await runCauseEffect(app.mailbox.resolveAttachment(file.attachment.id)), "A kept file resolves.");
    healthy();
    return { messages: before };
  });
  report.passed = true;
} finally {
  app.database.close();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
}
process.exit(report.passed ? 0 : 1);
