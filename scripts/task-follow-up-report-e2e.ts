import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentEvent } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import type { OpenBotToolResponse } from "../src/backend/agent/routine-tools";
import { AgentStore } from "../src/backend/agent-store";
import { AgentTasks, type ShownTaskReport } from "../src/backend/agent-tasks/agent-tasks";
import { AgentThreadStore } from "../src/backend/agent-threads/agent-thread-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  MailboxStore,
  SHOWN_TASK_REPORT_KEY_PREFIX,
  SKIPPABLE_TASK_REPORT_KEY_PREFIX,
} from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "task-follow-up-report-e2e");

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
    report.steps.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

function toolValue(response: OpenBotToolResponse | null): DynamicRecord {
  assert.ok(response?.success, "The task tool succeeds.");
  const item = response.contentItems[0];
  assert.ok(item && item.type === "inputText", "The tool answers with text.");
  const value = JSON.parse(item.text);
  assert.ok(isDynamicRecord(value), "The tool answers with a JSON object.");
  return value;
}

const root = await mkdtemp(join(tmpdir(), "openbot-task-follow-up-report-"));
const database = new OpenBotDatabase(join(root, "state"));
const store = new AgentStore(join(root, "state"), join(root, "home"), database);
const mailbox = new MailboxStore(join(root, "state"), store.sharedRoot, database);
const conversation = new ConversationRuntime(
  store,
  () => {},
  () => store.list(),
);
const threads = new AgentThreadStore(database);
const answers = new Map<string, string>();
const shown: ShownTaskReport[] = [];
const reportWork: Promise<void>[] = [];
const tasks = new AgentTasks({
  store: threads,
  mailbox,
  conversation,
  hooks: {
    emit: (_event: AgentEvent) => {},
    agent: (agentId) => store.list().find((agent) => agent.id === agentId),
    defaultTaskLimit: () => 4,
    hold: () => null,
    queued: () => {},
    messagedTask: () => {},
    reportShown: (shownReport) =>
      Effect.sync(() => {
        shown.push(shownReport);
      }),
    turnActive: () => false,
    backgroundWork: () => false,
    waitsForUser: () => false,
    activeRoutineIds: () => new Set<string>(),
    archived: () => Effect.void,
    turnAnswer: (_agentId, _threadId, turnId) => answers.get(turnId) ?? null,
    closeTask: () => Effect.void,
    fork: (work) => {
      reportWork.push(Effect.runPromise(work));
    },
  },
});

let call = 0;

async function callTaskTool(
  agentId: string,
  threadId: string,
  tool: string,
  input: DynamicRecord,
  requesterIds: readonly string[] = [],
  turnId?: string,
) {
  call += 1;
  return toolValue(
    await runCauseEffect(
      tasks.handleTool(
        {
          threadId,
          turnId: turnId ?? `main-turn-${call}`,
          callId: `call-${call}`,
          namespace: "openbot",
          tool,
          arguments: input,
        },
        { agentId, inExecutionThread: false, laneTaskId: null, requesterIds: [...requesterIds] },
      ),
    ),
  );
}

async function runTurn(deliveryId: string, turnId: string): Promise<void> {
  await runCauseEffect(mailbox.markStarting(deliveryId));
  await runCauseEffect(mailbox.markRunning(deliveryId, turnId));
}

async function endTurn(agentId: string, threadId: string, turnId: string, status: string): Promise<boolean> {
  const before = reportWork.length;
  conversation.ensureSnapshot(agentId, threadId).messages.push({
    id: `answer-${turnId}`,
    turnId,
    author: "assistant",
    source: "assistant",
    text: answers.get(turnId) ?? "",
    createdAt: new Date().toISOString(),
    status: "completed",
    itemType: "final_answer",
  });
  tasks.event({ type: "turn-completed", agentId, threadId, turnId, status, origin: "agent" });
  const started = reportWork.slice(before);
  await Promise.all(started);
  return started.length > 0;
}

function reportMessageId(turnId: string): string {
  const queued = [
    `${SHOWN_TASK_REPORT_KEY_PREFIX}${turnId}`,
    `${SKIPPABLE_TASK_REPORT_KEY_PREFIX}${turnId}`,
    `task-report:${turnId}`,
  ]
    .map((key) => mailbox.deliveryForKey(key))
    .find((entry) => entry !== null);
  assert.ok(queued, "The report waits for the agent.");
  return queued.delivery.messageId;
}

function reportFor(turnId: string): { shown: string | null; queued: boolean } {
  return {
    shown: shown.find((entry) => entry.turnId === turnId)?.text ?? null,
    queued:
      mailbox.deliveryForKey(`${SHOWN_TASK_REPORT_KEY_PREFIX}${turnId}`) !== null ||
      mailbox.deliveryForKey(`${SKIPPABLE_TASK_REPORT_KEY_PREFIX}${turnId}`) !== null ||
      mailbox.deliveryForKey(`task-report:${turnId}`) !== null,
  };
}

try {
  await runCauseEffect(store.initialize());
  await runCauseEffect(mailbox.initialize());
  const agent = await runCauseEffect(
    store.createAgent({ name: "Lead", description: "Starts tasks", avatarSeed: "task-follow-up", avatarHue: null }),
  );
  const mainThread = store.ensureThreadIdNow(agent.id);

  const started = await step("The agent starts a task, and the task turn runs", async () => {
    const value = await callTaskTool(agent.id, mainThread, "start_task", {
      title: "Check the build",
      brief: "Check the build and report the result.",
    });
    const taskId = String(value.taskId);
    const task = threads.task(taskId);
    assert.ok(task, "The task is stored.");
    const brief = mailbox.queuedTaskMessages(agent.id, taskId)[0];
    assert.ok(brief, "The brief waits for the task.");
    await runTurn(brief.deliveryId, "task-turn-1");
    return { taskId, threadId: task.threadId, briefId: brief.deliveryId };
  });

  const followUp = await step("A follow-up from the agent waits while the task turn runs", async () => {
    await callTaskTool(agent.id, mainThread, "message_task", {
      taskId: started.taskId,
      text: "Also check the release notes.",
    });
    const queued = mailbox.queuedTaskMessages(agent.id, started.taskId);
    assert.equal(queued.length, 1, "The follow-up is the one queued task message.");
    const first = queued[0];
    assert.ok(first);
    return { deliveryId: first.deliveryId };
  });

  await step("The first answer comes back to the main chat while the follow-up waits", async () => {
    answers.set("task-turn-1", "FIRST ANSWER: the build passed.");
    await runCauseEffect(mailbox.markTerminal(started.briefId, "completed"));
    const reported = await endTurn(agent.id, started.threadId, "task-turn-1", "completed");
    const result = reportFor("task-turn-1");
    assert.equal(reported, true, "The first task turn reports.");
    assert.equal(result.shown, "FIRST ANSWER: the build passed.", "The main chat shows the first answer.");
    assert.equal(result.queued, true, "The report also wakes the agent.");
    assert.equal(
      tasks.reportBriefs(agent.id).turnOfReport(reportMessageId("task-turn-1")),
      null,
      "A report that comes before a waiting follow-up does not link to the turn of the follow-up.",
    );
    const stillRunning = tasks.taskReport(started.taskId, "")?.stillRunning.map((entry) => entry.taskId);
    assert.deepEqual(stillRunning, [started.taskId], "The report says that the task still has the follow-up.");
    return { ...result, stillRunning };
  });

  await step("A follow-up turn that goes back to the queue sends no report", async () => {
    await runTurn(followUp.deliveryId, "task-turn-2");
    answers.set("task-turn-2", "PARTIAL");
    await runCauseEffect(mailbox.requeueRefused(followUp.deliveryId));
    const reported = await endTurn(agent.id, started.threadId, "task-turn-2", "interrupted");
    const result = reportFor("task-turn-2");
    assert.equal(reported, false, "The requeued attempt does not report.");
    assert.deepEqual(result, { shown: null, queued: false });
    return result;
  });

  await step("The answer to the follow-up also comes back", async () => {
    await runTurn(followUp.deliveryId, "task-turn-3");
    answers.set("task-turn-3", "SECOND ANSWER: the release notes are ready.");
    await runCauseEffect(mailbox.markTerminal(followUp.deliveryId, "completed"));
    const reported = await endTurn(agent.id, started.threadId, "task-turn-3", "completed");
    const result = reportFor("task-turn-3");
    assert.equal(reported, true, "The follow-up turn reports.");
    assert.equal(result.shown, "SECOND ANSWER: the release notes are ready.");
    assert.equal(result.queued, true, "The follow-up report also wakes the agent.");
    assert.equal(
      tasks.reportBriefs(agent.id).turnOfReport(reportMessageId("task-turn-3")),
      "main-turn-2",
      "The report links to the turn that sent the follow-up.",
    );
    assert.deepEqual(
      shown.map((entry) => entry.text),
      ["FIRST ANSWER: the build passed.", "SECOND ANSWER: the release notes are ready."],
      "The main chat shows both answers in order.",
    );
    const stillRunning = tasks.taskReport(started.taskId, "")?.stillRunning.map((entry) => entry.taskId);
    assert.deepEqual(stillRunning, [], "The last report does not list the finished task.");
    return { ...result, stillRunning };
  });

  const notedTexts = () =>
    tasks
      .shownReports(agent.id, conversation.ensureSnapshot(agent.id, mainThread).messages, new Set())
      .map((entry) => entry.text);

  await step("Only the answer of a cancelled report goes to the agent in the note", async () => {
    const waiting = notedTexts();
    assert.deepEqual(waiting, [], "A queued report gives the agent the answer itself.");
    const first = mailbox.deliveryForKey(`${SHOWN_TASK_REPORT_KEY_PREFIX}task-turn-1`);
    assert.ok(first);
    mailbox.cancelNow(agent.id, first.delivery.id);
    const cancelled = notedTexts();
    assert.deepEqual(cancelled, ["FIRST ANSWER: the build passed."]);
    return { waiting, cancelled };
  });

  await step("The note keeps the answer of a report that failed before the agent got it", async () => {
    const second = mailbox.deliveryForKey(`${SHOWN_TASK_REPORT_KEY_PREFIX}task-turn-3`);
    assert.ok(second);
    await runCauseEffect(mailbox.markStarting(second.delivery.id));
    assert.deepEqual(notedTexts(), ["FIRST ANSWER: the build passed."]);
    await runCauseEffect(mailbox.markTerminal(second.delivery.id, "failed"));
    const row = mailbox.getDelivery(second.delivery.id)?.delivery;
    assert.ok(row);
    conversation.ensureSnapshot(agent.id, mainThread).messages.push({
      id: row.id,
      author: "agent",
      text: row.text,
      createdAt: new Date().toISOString(),
      status: "failed",
      delivery: { ...row },
    });
    const noted = notedTexts();
    assert.deepEqual(noted, ["FIRST ANSWER: the build passed.", "SECOND ANSWER: the release notes are ready."]);
    return { status: row.status, turnId: row.turnId, noted };
  });

  await step("A shown answer for a member's request keeps the member and can end quietly", async () => {
    const value = await callTaskTool(
      agent.id,
      mainThread,
      "start_task",
      { title: "Member task", brief: "Do the member task." },
      ["member-1"],
    );
    const taskId = String(value.taskId);
    const task = threads.task(taskId);
    const brief = mailbox.queuedTaskMessages(agent.id, taskId)[0];
    assert.ok(task && brief);
    await runTurn(brief.deliveryId, "member-turn");
    answers.set("member-turn", "MEMBER ANSWER");
    await runCauseEffect(mailbox.markTerminal(brief.deliveryId, "completed"));
    await endTurn(agent.id, task.threadId, "member-turn", "completed");
    const queued = mailbox.deliveryForKey(`${SHOWN_TASK_REPORT_KEY_PREFIX}member-turn`);
    assert.ok(queued, "The report waits for the agent.");
    const result = {
      requesters: mailbox.requesterIds(queued.delivery.messageId),
      skippable: mailbox.isSkippableTaskReport(queued.delivery.id),
    };
    assert.deepEqual(result, { requesters: ["member-1"], skippable: true });
    return result;
  });

  await step("After the user stops a task of a request, its other reports do not link to the request", async () => {
    const receipt = await runCauseEffect(
      mailbox.enqueue({
        sender: { kind: "user" },
        recipientAgentIds: [agent.id],
        text: "Do both parts.",
        replyToMessageId: null,
      }),
    );
    const requestId = receipt.deliveries[0]?.id;
    assert.ok(requestId);
    await runTurn(requestId, "request-turn");
    const startTask = async (title: string, turnId: string) => {
      const value = await callTaskTool(agent.id, mainThread, "start_task", { title, brief: title }, [], turnId);
      const task = threads.task(String(value.taskId));
      const brief = mailbox.queuedTaskMessages(agent.id, String(value.taskId))[0];
      assert.ok(task && brief);
      await runTurn(brief.deliveryId, `${title}-turn`);
      return { task, deliveryId: brief.deliveryId, turnId: `${title}-turn` };
    };
    type RunningTask = Awaited<ReturnType<typeof startTask>>;
    const endTask = async ({ task, deliveryId, turnId }: RunningTask, status: "completed" | "interrupted") => {
      answers.set(turnId, "TASK ANSWER");
      await runCauseEffect(mailbox.markTerminal(deliveryId, status));
      assert.equal(await endTurn(agent.id, task.threadId, turnId, status), true, "The task reports.");
      return reportMessageId(turnId);
    };
    const linkedRequest = (messageId: string) =>
      mailbox.userRequestThroughReport(agent.id, messageId, tasks.reportBriefs(agent.id))?.delivery.id ?? null;
    const first = await startTask("part-1", "request-turn");
    const second = await startTask("part-2", "request-turn");
    await runCauseEffect(mailbox.markTerminal(requestId, "completed"));
    const firstReport = await endTask(first, "completed");
    assert.equal(linkedRequest(firstReport), requestId, "A report links to the request before any stop.");
    const firstReportDelivery = mailbox.deliveryForKey(`${SKIPPABLE_TASK_REPORT_KEY_PREFIX}part-1-turn`);
    assert.ok(firstReportDelivery);
    await runTurn(firstReportDelivery.delivery.id, "report-turn");
    const nested = await startTask("part-3", "report-turn");
    const unneeded = await startTask("part-4", "report-turn");
    await runCauseEffect(mailbox.markTerminal(firstReportDelivery.delivery.id, "completed"));
    tasks.markStopped(unneeded.task.taskId, unneeded.turnId, false);
    await runCauseEffect(mailbox.markTerminal(unneeded.deliveryId, "interrupted"));
    assert.equal(linkedRequest(firstReport), requestId, "The link stays when the agent closes a task.");
    tasks.stoppedByUser(nested.task);
    tasks.markStopped(nested.task.taskId, nested.turnId, true);
    const nestedReport = await endTask(nested, "interrupted");
    tasks.close(nested.task);
    const secondReport = await endTask(second, "completed");
    const links = [nestedReport, secondReport].map(linkedRequest);
    assert.deepEqual(
      links,
      [null, null],
      "No report links to the request after the stop, also when the task is archived.",
    );
    return { requestId, links };
  });

  report.passed = true;
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  database.close();
  await rm(root, { recursive: true, force: true });
}

process.stdout.write(`Task follow-up report E2E ${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}\n`);
