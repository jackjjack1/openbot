import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type AgentSummary,
  type ChannelMessage,
  type ChannelTask,
  type ChannelTaskState,
  marketplaceSuggestionItemType,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { deliveryPromptInput } from "../src/backend/agent/delivery-content";
import { ChannelImages } from "../src/backend/channel-images";
import { ChannelRequestReturns } from "../src/backend/channel-request-returns";
import { ChannelService } from "../src/backend/channel-service";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-request-self-return-e2e");
const PERSON = { id: "member-e2e", name: "Owner" };
const WAIT_MS = 5_000;
const RETURN_MARK = "This answers your openbot.send_to_channel request.";

interface CaseReport {
  name: string;
  ownerAgentId: string | null;
  state: ChannelTaskState;
  returned: number;
  text?: string;
}

interface Report {
  cases: CaseReport[];
  chatCards?: { incoming: number; outgoing: number };
  promptFraming?: { channelResult: boolean; startTask: boolean };
  otherMemberReturned?: number;
  clarification?: { sender: string; answers: number; resumed: boolean };
  requeuedAfterRestart?: boolean;
  sideThread?: { queuedInSideThread: number; movedToMainChat: number; leftInSideThread: number };
  passed: boolean;
  failure?: string;
}
const report: Report = { cases: [], passed: false };

const agent = (id: string, name: string): AgentSummary => ({
  id,
  name,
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
  avatarSeed: id,
  avatarHue: null,
  avatarUrl: null,
});
const lead = agent("agent-lead", "Lead");
const writer = agent("agent-writer", "Writer");
const agents = [lead, writer];

const directory = await mkdtemp(join(tmpdir(), "openbot-channel-self-return-"));
const database = new OpenBotDatabase(directory);
let channels: ChannelService | null = null;

async function until<T>(read: () => T | undefined, what: string): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}`);
    await new Promise((done) => setImmediate(done));
  }
}

try {
  await Effect.runPromise(database.initialize());
  const mailbox = new MailboxStore(directory, join(directory, "shared"), database);
  let senderBusy = false;
  const service = new ChannelService(database, mailbox, new ChannelImages(join(directory, "channel-images")), {
    agents: () => agents,
    generate: () => Effect.never,
    schedule: () => {},
    interrupt: () => Effect.void,
    busy: (id) => senderBusy && id === lead.id,
    changed: () => {},
    error: (error) => {
      throw error;
    },
  });
  channels = service;
  const openTasks = new Set<string>();
  const returns = new ChannelRequestReturns(service, mailbox, {
    agentExists: (agentId) => agents.some((item) => item.id === agentId),
    taskOpen: (taskId) => openTasks.has(taskId),
    delivered: () => Effect.void,
    error: (error) => {
      throw error;
    },
  });
  const channelId = randomUUID();
  const saveMembers = (members: AgentSummary[], update = true) =>
    runCauseEffect(
      service.command(
        {
          type: "save",
          operationId: randomUUID(),
          channelId,
          ...(update ? { update } : {}),
          draft: {
            name: "Team",
            title: "Self return",
            instructions: "",
            members: members.map((item) => ({ agentId: item.id })),
            leadAgentId: members[0]?.id ?? null,
          },
        },
        PERSON,
      ),
    );
  await saveMembers(agents, false);

  const start = async (agentId: string) => {
    const assignment = await until(
      () =>
        service.store
          .assignments(channelId)
          .find((item) => item.agentId === agentId && item.deliveryId && !item.turnId),
      `a channel turn for ${agentId}`,
    );
    const { deliveryId, taskId, requestMessageId } = assignment;
    assert.ok(deliveryId);
    assert.ok(requestMessageId);
    const delivery = mailbox.getDelivery(deliveryId);
    assert.ok(delivery);
    const packet = await runCauseEffect(service.prepare(delivery));
    assert.ok(packet);
    const turnId = randomUUID();
    await Effect.runPromise(mailbox.markStarting(deliveryId));
    await Effect.runPromise(mailbox.markRunning(deliveryId, turnId));
    await runCauseEffect(service.accepted(deliveryId, packet.threadId, turnId));
    const tool = async (name: string, args: Record<string, string>) => {
      const result = await runCauseEffect(service.tool(channelId, agentId, turnId, randomUUID(), name, args));
      assert.ok(isDynamicRecord(result));
      return result;
    };
    return {
      taskId,
      requestMessageId,
      text: packet.text,
      ask: (messageId: string, text: string) => tool("channel_reply", { messageId, text }),
      async finish(text?: string) {
        if (text) assert.equal((await tool("channel_result", { text })).accepted, true);
        await Effect.runPromise(mailbox.markTerminal(deliveryId, "completed"));
        await runCauseEffect(service.settleAgentDeliveries(agentId));
      },
    };
  };
  const handoff = async (senderAgentId: string, text: string) => {
    await runCauseEffect(
      service.handoff({
        operationId: randomUUID(),
        channelId,
        senderAgentId,
        text,
        recipientAgentIds: [writer.id],
        sourcePaths: [],
      }),
    );
    return start(writer.id);
  };
  const earlier = await handoff(lead.id, "Check the outline.");
  await earlier.finish("Outline checked.");
  const own = await handoff(writer.id, "Check my notes.");
  assert.equal((await own.ask(own.requestMessageId, "Which notes?")).accepted, false);
  await own.finish("Notes checked.");
  senderBusy = true;
  const current = await handoff(lead.id, "Prepare the report.");
  assert.equal((await current.ask(earlier.requestMessageId, "Which outline?")).accepted, false);
  await saveMembers([writer]);
  assert.equal((await current.ask(current.requestMessageId, "Which report?")).accepted, false);
  await saveMembers(agents);
  for (const question of ["Which month?", "Which region?"]) {
    const reply = await current.ask(current.requestMessageId, question);
    assert.equal(reply.accepted, true, String(reply.reason));
    assert.ok(typeof reply.messageId === "string");
    assert.equal(service.store.message(channelId, reply.messageId)?.message.replyToMessageId, current.requestMessageId);
  }
  const excess = await current.ask(current.requestMessageId, "Which format?");
  assert.equal(excess.accepted, false);
  assert.match(String(excess.reason), /2 member replies/);
  await current.finish();
  assert.equal(service.store.task(channelId, current.taskId)?.state, "waiting");
  assert.ok(returns.awaitsResult(lead.id, null, null));
  assert.equal(
    service.taskWaits(channelId, service.store.tasks(channelId)).filter((wait) => wait.reason === "agent-working")
      .length,
    2,
  );
  senderBusy = false;
  await runCauseEffect(service.wake(channelId));
  const answers = ["April", "North"];
  for (const text of answers) {
    const answer = await start(lead.id);
    assert.equal(service.store.task(channelId, answer.taskId)?.parentTaskId, current.taskId);
    await answer.finish(text);
    assert.ok(
      service.store
        .messages(channelId)
        .some((item) => item.message.replyToMessageId === answer.requestMessageId && item.message.text === text),
    );
  }
  const resumed = await start(writer.id);
  assert.equal(resumed.taskId, current.taskId);
  assert.ok(answers.every((text) => resumed.text.includes(text)));
  await resumed.finish("Report ready.");
  assert.equal(service.store.task(channelId, current.taskId)?.state, "completed");
  assert.equal(service.store.message(channelId, current.requestMessageId)?.author.kind, "member");
  assert.equal(returns.awaitsResult(lead.id, null, null), false);
  report.clarification = { sender: lead.id, answers: answers.length, resumed: true };
  returns.restore();

  const returnsTo = (agentId: string) =>
    mailbox
      .listQueue(agentId)
      .deliveries.filter((delivery) => delivery.replyToMessageId !== null && delivery.text.includes(RETURN_MARK));

  const finish = async (
    name: string,
    requester: AgentSummary,
    recipientAgentIds: string[],
    ownerAgentId: string | null,
    state: ChannelTaskState,
    rows: (task: ChannelTask) => ChannelMessage[] = () => [],
  ): Promise<CaseReport> => {
    const before = returnsTo(requester.id).length;
    const text = `E2E request ${name}`;
    await runCauseEffect(
      service.handoff({
        operationId: randomUUID(),
        channelId,
        senderAgentId: requester.id,
        text,
        recipientAgentIds,
        sourcePaths: [],
      }),
    );
    const task: ChannelTask = await until(
      () => service.store.tasks(channelId).find((item) => item.parentTaskId === null && item.instruction === text),
      `the task of ${name}`,
    );
    for (const row of rows(task)) service.store.captureMessage(service.store.get(channelId), row);
    const current = service.store.tasks(channelId).find((item) => item.id === task.id) ?? task;
    service.store.update(service.store.get(channelId), {
      tasks: [
        {
          ...current,
          ownerAgentId,
          state,
          revision: current.revision + 1,
          error: state === "completed" ? null : "E2E stop",
        },
      ],
    });
    await Effect.runPromise(returns.reconcile(channelId));
    const added = returnsTo(requester.id).slice(before);
    const entry: CaseReport = {
      name,
      ownerAgentId,
      state,
      returned: added.length,
      ...(added[0] ? { text: added[0].text } : {}),
    };
    report.cases.push(entry);
    return entry;
  };

  const self = await finish("lead names itself, completed", lead, [lead.id], lead.id, "completed");
  assert.equal(self.returned, 1, "A completed task that the requester did itself sent no result.");
  const failed = await finish("lead names itself, failed", lead, [lead.id], lead.id, "failed");
  assert.equal(failed.returned, 1, "A failed task that the requester did itself sent no note.");
  assert.match(failed.text ?? "", /Status: blocked/);
  const paused = await finish("lead names itself, paused", lead, [lead.id], lead.id, "paused");
  assert.equal(paused.returned, 1, "A paused task that the requester did itself sent no note.");
  assert.match(paused.text ?? "", /Status: paused/);
  const unowned = await finish("lead with no owner, completed", lead, [], null, "completed");
  assert.equal(unowned.returned, 1, "A lead request that ended with no owner sent no result.");
  const other = await finish("writer does the lead's request", lead, [writer.id], writer.id, "completed");
  report.otherMemberReturned = other.returned;
  assert.equal(other.returned, 1, "A result from another member stopped coming back.");
  const answer = "E2E answer: WhatsApp is not connected yet.";
  const writerRow = (task: ChannelTask, id: string, message: Omit<ChannelMessage["message"], "id" | "createdAt">) => ({
    id,
    channelId,
    sequence: 0,
    author: { kind: "agent" as const, id: writer.id, name: writer.name },
    taskId: task.id,
    superseded: false,
    message: { ...message, id, createdAt: new Date().toISOString() },
  });
  const withCard = await finish(
    "writer answers, then suggests an app",
    lead,
    [writer.id],
    writer.id,
    "completed",
    (task) => [
      writerRow(task, `answer-${task.id}`, { author: "assistant", status: "completed", text: answer }),
      writerRow(task, `card-${task.id}`, {
        author: "system",
        source: "system",
        status: "completed",
        itemType: marketplaceSuggestionItemType({ appId: "whatsapp" }),
        text: "Suggested a Marketplace app: whatsapp.",
      }),
    ],
  );
  assert.equal(withCard.returned, 1, "A result with an app card after the answer did not come back.");
  assert.match(withCard.text ?? "", new RegExp(answer), "The app card replaced the member's answer in the result.");

  const cards = mailbox
    .conversationMessages(lead.id)
    .filter((message) => message.exchange && message.text.includes(RETURN_MARK));
  report.chatCards = {
    incoming: cards.filter((message) => message.exchange?.direction === "incoming").length,
    outgoing: cards.filter((message) => message.exchange?.direction === "outgoing").length,
  };
  assert.equal(report.chatCards.incoming, 6, "Each returned result needs one card in the chat that asked.");
  assert.equal(report.chatCards.outgoing, 0, "A result that the agent sent to itself also showed as a sent message.");

  const selfDelivery = returnsTo(lead.id).find(
    (delivery) => delivery.sender.kind === "agent" && delivery.sender.agentId === lead.id,
  );
  assert.ok(selfDelivery, "No self-sent result is queued.");
  const prompt = deliveryPromptInput(
    { delivery: selfDelivery, managedAttachments: [] },
    {
      agentNames: new Map(agents.map((item) => [item.id, item.name])),
      snapshot: { agentId: lead.id, threadId: null, activeTurnId: null, revision: 0, messages: [] },
      routineRun: null,
    },
  )
    .map((item) => ("text" in item ? item.text : ""))
    .join("\n");
  report.promptFraming = {
    channelResult: prompt.includes("You did that channel work yourself"),
    startTask: prompt.includes("openbot.start_task"),
  };
  assert.ok(report.promptFraming.channelResult, "The self-sent result is not framed as a channel result.");
  assert.ok(!report.promptFraming.startTask, "The self-sent result is framed as a start_task brief.");
  await Effect.runPromise(mailbox.markStarting(selfDelivery.id));
  report.requeuedAfterRestart = await Effect.runPromise(mailbox.requeueAfterRestart(selfDelivery.id, false));
  assert.ok(report.requeuedAfterRestart, "A restart dropped the self-sent result instead of queuing it again.");

  const sideThreadId = "side-thread-e2e";
  const sideText = "E2E request from a side thread";
  openTasks.add(sideThreadId);
  await runCauseEffect(
    service.handoff({
      operationId: randomUUID(),
      channelId,
      senderAgentId: lead.id,
      text: sideText,
      recipientAgentIds: [lead.id],
      sourcePaths: [],
      senderTaskId: sideThreadId,
    }),
  );
  const sideTask = await until(
    () => service.store.tasks(channelId).find((item) => item.parentTaskId === null && item.instruction === sideText),
    "the task of the side thread request",
  );
  service.store.update(service.store.get(channelId), {
    tasks: [{ ...sideTask, state: "completed", revision: sideTask.revision + 1, error: null }],
  });
  await Effect.runPromise(returns.reconcile(channelId));
  const inSideThread = () =>
    mailbox.queuedTaskMessages(lead.id, sideThreadId).filter((message) => message.text.includes(RETURN_MARK)).length;
  const queuedInSideThread = inSideThread();
  openTasks.delete(sideThreadId);
  const moved = await Effect.runPromise(mailbox.returnTaskAnswers(lead.id, sideThreadId));
  report.sideThread = { queuedInSideThread, movedToMainChat: moved, leftInSideThread: inSideThread() };
  assert.equal(queuedInSideThread, 1, "The self-sent result of a side thread request did not go to that side thread.");
  assert.equal(moved, 1, "Closing the side thread did not move its self-sent result to the main chat.");
  assert.equal(report.sideThread.leftInSideThread, 0, "The self-sent result stayed in the closed side thread.");
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  if (channels) await Effect.runPromise(channels.stop());
  database.close();
  await rm(directory, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
