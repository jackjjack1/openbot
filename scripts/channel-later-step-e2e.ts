import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type AgentSummary, type ChannelTask, type ChannelTaskState, isChannelHandoff } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { ChannelImages } from "../src/backend/channel-images";
import { ChannelService } from "../src/backend/channel-service";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-later-step-e2e");
const PERSON = { id: "member-e2e", name: "Owner" };
const WAIT_MS = 5_000;
const LATER_STEP_NOTE = "You already answered this same request in your own task.";
const ACTIVE_STATES: readonly ChannelTaskState[] = ["queued", "running", "waiting"];
const HANDOFFS = ["channel_assign", "channel_transfer"] as const;

interface Report {
  assign?: { order: string[]; assignmentCount: number; states: ChannelTaskState[] };
  transfer?: { order: string[]; states: ChannelTaskState[] };
  handoffs?: { text: string; quotes: boolean }[];
  refused: string[];
  answerShown: string[];
  passed: boolean;
  failure?: string;
}
const report: Report = { refused: [], answerShown: [], passed: false };

const agent = (id: string, name: string): AgentSummary => ({
  id,
  name,
  title: "",
  description: "",
  notifications: false,
  provider: "codex",
  model: "gpt-5.5",
  reasoningEffort: "medium",
  threadId: null,
  workspacePath: "/workspace",
  preview: "",
  updatedAt: null,
  avatarSeed: id,
  avatarHue: null,
  avatarUrl: null,
});
const lead = agent("agent-lead", "Tech Lead");
const ops = agent("agent-ops", "DevOps Engineer");
const agents = [lead, ops];

const directory = await mkdtemp(join(tmpdir(), "openbot-channel-later-step-"));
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
  const service = new ChannelService(database, mailbox, new ChannelImages(join(directory, "channel-images")), {
    agents: () => agents,
    generate: () => Effect.succeed(JSON.stringify({ agentIds: agents.map((item) => item.id) })),
    schedule: () => {},
    interrupt: () => Effect.void,
    busy: () => false,
    changed: () => {},
    error: (error) => {
      throw error;
    },
  });
  channels = service;

  const open = async (name: string) => {
    const channelId = randomUUID();
    await runCauseEffect(
      service.command(
        {
          type: "save",
          operationId: randomUUID(),
          channelId,
          draft: {
            name,
            title: "Ship the change",
            instructions: "",
            members: agents.map((item) => ({ agentId: item.id })),
            leadAgentId: lead.id,
          },
        },
        PERSON,
      ),
    );
    await runCauseEffect(
      service.command(
        {
          type: "send",
          operationId: randomUUID(),
          channelId,
          text: "Commit, push and merge, then deploy.",
          recipientAgentId: null,
          replyToMessageId: null,
          attachmentDraftIds: [],
        },
        PERSON,
      ),
    );
    const order: string[] = [];
    const start = async (member: AgentSummary) => {
      const assignment = await until(
        () =>
          service.store
            .assignments(channelId)
            .find((item) => item.agentId === member.id && item.deliveryId && !item.turnId),
        `a turn of ${member.name}`,
      );
      const { deliveryId, taskId } = assignment;
      assert.ok(deliveryId);
      const delivery = mailbox.getDelivery(deliveryId);
      assert.ok(delivery);
      const packet = await runCauseEffect(service.prepare(delivery));
      assert.ok(packet);
      const turnId = randomUUID();
      await Effect.runPromise(mailbox.markStarting(deliveryId));
      await Effect.runPromise(mailbox.markRunning(deliveryId, turnId));
      await runCauseEffect(service.accepted(deliveryId, packet.threadId, turnId));
      const call = async (name: string, args: DynamicRecord) => {
        const answer = await runCauseEffect(service.tool(channelId, member.id, turnId, randomUUID(), name, args));
        assert.ok(isDynamicRecord(answer));
        return answer;
      };
      const end = async (result?: string) => {
        if (result !== undefined) {
          assert.equal((await call("channel_result", { text: result })).accepted, true, `The result "${result}".`);
          order.push(`${member.name}: ${result}`);
        }
        await Effect.runPromise(mailbox.markTerminal(deliveryId, "completed"));
        service.event({
          type: "turn-completed",
          agentId: member.id,
          threadId: packet.threadId,
          turnId,
          status: "completed",
        });
        await until(
          () =>
            service.store
              .assignments(channelId)
              .find((item) => item.id === assignment.id && item.state === "completed"),
          `the end of a turn of ${member.name}`,
        );
      };
      return { text: packet.text, taskId, call, end };
    };
    const handoff = async (turn: Awaited<ReturnType<typeof start>>, tool: string, afterTaskId?: string) =>
      turn.call(tool, {
        ...(afterTaskId ? { dependencies: [afterTaskId] } : {}),
        recipientAgentId: ops.id,
        task: "The merge is done. Deploy it.",
        expectedResult: "The deploy result.",
        sourceMessageIds: [task(turn.taskId).requestMessageId],
      });
    const task = (taskId: string): ChannelTask => {
      const found = service.store.tasks(channelId).find((item) => item.id === taskId);
      assert.ok(found);
      return found;
    };
    return { channelId, order, start, handoff, task };
  };

  type Channel = Awaited<ReturnType<typeof open>>;
  type Turn = Awaited<ReturnType<Channel["start"]>>;
  const showsAnswerFirst = async (channel: Channel, turn: Turn, tool: string, answeredTaskId: string) => {
    for (const afterTaskId of [undefined, undefined, "unknown-task"]) {
      const answer = await channel.handoff(turn, tool, afterTaskId);
      assert.equal(answer.accepted, false, `${tool} did not show the earlier answer.`);
      assert.ok(String(answer.reason).includes("I wait for the merge."));
      assert.ok(String(answer.reason).includes(answeredTaskId));
    }
    report.answerShown.push(tool);
  };

  const assigned = await open("Assign");
  const leadTurn = await assigned.start(lead);
  assert.equal(leadTurn.text.includes(LATER_STEP_NOTE), false, "The first turn of the lead has the note.");
  const early = await assigned.start(ops);
  assert.equal(early.text.includes(LATER_STEP_NOTE), false, "The first turn of the member has the note.");

  const root = () => assigned.task(leadTurn.taskId);
  for (const state of ACTIVE_STATES) {
    service.store.update(service.store.get(assigned.channelId), {
      tasks: [{ ...assigned.task(early.taskId), state }],
    });
    for (const tool of HANDOFFS) {
      const answer = await assigned.handoff(leadTurn, tool);
      assert.equal(answer.accepted, false, `${tool} reached a member whose task is ${state}.`);
      assert.match(String(answer.reason), /only that step after its task has ended/u);
      report.refused.push(`${tool}: ${state}`);
    }
  }
  assert.equal(root().assignmentCount, 0);
  service.store.update(service.store.get(assigned.channelId), {
    tasks: [{ ...assigned.task(early.taskId), state: "running" }],
  });
  await early.end("I wait for the merge.");
  assert.equal(assigned.task(early.taskId).state, "completed");

  await showsAnswerFirst(assigned, leadTurn, "channel_assign", early.taskId);
  assert.equal(root().assignmentCount, 0, "The first call used an assignment.");
  assert.equal(
    (await assigned.handoff(leadTurn, "channel_assign", early.taskId)).accepted,
    true,
    "The later step was refused.",
  );
  await leadTurn.end();
  assert.equal(root().state, "waiting");
  const later = await assigned.start(ops);
  assert.notEqual(later.taskId, early.taskId);
  assert.ok(later.text.includes(LATER_STEP_NOTE), "The later step has no note.");
  await later.end("Deployed.");
  const summary = await assigned.start(lead);
  assert.equal(summary.taskId, leadTurn.taskId);
  assert.ok(summary.text.includes("Deployed."), "The lead did not get the result.");
  assert.equal((await assigned.handoff(summary, "channel_assign")).accepted, true, "The next step was refused.");
  await summary.end();
  await (await assigned.start(ops)).end("Checked.");
  await (await assigned.start(lead)).end("Merged and deployed.");
  report.assign = {
    order: assigned.order,
    assignmentCount: root().assignmentCount,
    states: service.store.tasks(assigned.channelId).map((item) => item.state),
  };
  assert.deepEqual(report.assign, {
    order: [
      "DevOps Engineer: I wait for the merge.",
      "DevOps Engineer: Deployed.",
      "DevOps Engineer: Checked.",
      "Tech Lead: Merged and deployed.",
    ],
    assignmentCount: 2,
    states: ["completed", "completed", "completed", "completed"],
  });

  report.handoffs = service.store
    .messages(assigned.channelId)
    .filter(isChannelHandoff)
    .map(({ message }) => ({ text: message.text, quotes: Boolean(message.replyToMessageId) }));
  assert.deepEqual(
    report.handoffs,
    [
      { text: "DevOps Engineer: The merge is done. Deploy it.", quotes: true },
      { text: "DevOps Engineer: The merge is done. Deploy it.", quotes: false },
    ],
    "The handoff check does not match exactly the two handoffs of the lead.",
  );

  const transferred = await open("Transfer");
  const owner = await transferred.start(lead);
  const waiting = await transferred.start(ops);
  await waiting.end("I wait for the merge.");
  await showsAnswerFirst(transferred, owner, "channel_transfer", waiting.taskId);
  assert.equal(
    (await transferred.handoff(owner, "channel_transfer", waiting.taskId)).accepted,
    true,
    "The transfer was refused.",
  );
  await owner.end();
  const taken = await transferred.start(ops);
  assert.equal(taken.taskId, owner.taskId);
  assert.ok(taken.text.includes(LATER_STEP_NOTE), "The transferred step has no note.");
  await taken.end("Deployed.");
  report.transfer = {
    order: transferred.order,
    states: service.store.tasks(transferred.channelId).map((item) => item.state),
  };
  assert.deepEqual(report.transfer, {
    order: ["DevOps Engineer: I wait for the merge.", "DevOps Engineer: Deployed."],
    states: ["completed", "completed"],
  });

  const silent = await open("No answer");
  const caller = await silent.start(lead);
  const mute = await silent.start(ops);
  await mute.end();
  const unanswered = await silent.handoff(caller, "channel_assign");
  assert.equal(unanswered.accepted, false, "A completed task with no answer let the first call through.");
  assert.ok(String(unanswered.reason).includes(mute.taskId));
  assert.ok(String(unanswered.reason).includes("(Its answer is not available.)"), String(unanswered.reason));
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  if (channels) await Effect.runPromise(channels.stop());
  database.close();
  await rm(directory, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
