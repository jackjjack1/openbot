import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type ChannelMessage,
  CONVERSATION_TRACE_STEP_LIMIT,
  CONVERSATION_TRACE_TEXT_LIMIT,
  type ConversationMessage,
  type ConversationPage,
  type ConversationTurnTrace,
  isConversationMessage,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { teamCapabilitiesForProtocol } from "@openbot/contracts/team-protocol/current";
import { teamHttpCodec } from "@openbot/contracts/team-protocol/http-codecs";
import {
  addReplySteps,
  REPLY_STEPS_BYTES_LIMIT,
  TEAM_REPLY_STEPS_CAPABILITY,
  withReplySteps,
} from "@openbot/contracts/team-protocol/reply-steps-v1";
import { TEAM_PROTOCOL_V9 } from "@openbot/contracts/team-protocol/v9";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { decodeRemoteBody } from "../src/main/remote-server-http";

const OUT = resolve(import.meta.dirname, "../.openbot-build/reply-steps");
const PAGE_PATH = TEAM_API_ROUTES.agent.conversationPage("agent-1");
const STARTED_AT = "2026-12-22T10:00:00.000Z";
const ENDED_AT = "2026-12-22T10:00:04.000Z";
const PRIVATE_TEXTS = ["cat private-notes.txt", "PrivateToolName", "agent-private", "987654", "0.4242"];

const steps: { step: string; result: unknown }[] = [];
async function step(name: string, run: () => unknown): Promise<void> {
  try {
    steps.push({ step: name, result: (await run()) ?? "ok" });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    steps.push({ step: name, result: { failed: reason } });
    throw new Error(`${name}: ${reason}`);
  }
}

const hostTrace: ConversationTurnTrace = {
  startedAt: STARTED_AT,
  endedAt: ENDED_AT,
  tokens: 987_654,
  cachedInput: 987_654,
  costUsd: 0.4242,
  steps: [
    { id: "think", kind: "reasoning", startedAt: STARTED_AT, endedAt: ENDED_AT },
    {
      id: "read",
      kind: "tool",
      text: "Reading the notes",
      toolName: "PrivateToolName",
      command: "cat private-notes.txt",
      recipientAgentIds: ["agent-private"],
      startedAt: STARTED_AT,
      endedAt: ENDED_AT,
      failed: true,
      error: "No such file",
    },
  ],
};
const memberTrace: ConversationTurnTrace = {
  startedAt: STARTED_AT,
  endedAt: ENDED_AT,
  steps: [
    { id: "think", kind: "reasoning", startedAt: STARTED_AT, endedAt: ENDED_AT },
    {
      id: "read",
      kind: "tool",
      text: "Reading the notes",
      startedAt: STARTED_AT,
      endedAt: ENDED_AT,
      failed: true,
      error: "No such file",
    },
  ],
};

function reply(id: string, trace?: ConversationTurnTrace): ConversationMessage {
  return {
    id,
    turnId: `turn-${id}`,
    author: "assistant",
    source: "assistant",
    text: `Answer ${id}`,
    createdAt: ENDED_AT,
    status: "completed",
    ...(trace ? { trace } : {}),
  };
}

function page(messages: ConversationMessage[]): ConversationPage {
  return {
    agentId: "agent-1",
    threadId: "thread-1",
    activeTurnId: null,
    revision: 1,
    messages,
    references: {},
    pageInfo: { hasOlder: false, olderCursor: null },
  };
}

function encodePage(value: ConversationPage): string {
  return teamHttpCodec(TEAM_PROTOCOL_V10).encodeResponse("GET", PAGE_PATH, 200, value, {});
}

function messagesOf(value: unknown): ConversationMessage[] {
  assert.ok(isDynamicRecord(value) && Array.isArray(value.messages), "The page has no messages.");
  return value.messages.map((message, index) => {
    assert.ok(isConversationMessage(message), `Message ${index} does not decode.`);
    return message;
  });
}

function tracesOf(value: unknown): Record<string, ConversationTurnTrace | null> {
  return Object.fromEntries(messagesOf(value).map((message) => [message.id, message.trace ?? null]));
}

function longTrace(count: number): ConversationTurnTrace {
  return {
    startedAt: STARTED_AT,
    endedAt: ENDED_AT,
    steps: Array.from({ length: count }, (_, index) => ({
      id: `step-${index}`,
      kind: "tool",
      text: "界".repeat(CONVERSATION_TRACE_TEXT_LIMIT),
      startedAt: STARTED_AT,
      endedAt: ENDED_AT,
    })),
  };
}

function bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

let failure: unknown;
try {
  await step("reply-steps-v1 is a protocol 10 capability only", () => {
    assert.ok(teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10).includes(TEAM_REPLY_STEPS_CAPABILITY));
    assert.ok(!teamCapabilitiesForProtocol(TEAM_PROTOCOL_V9).includes(TEAM_REPLY_STEPS_CAPABILITY));
  });

  const source = page([reply("old"), reply("new", hostTrace)]);
  const wire = withReplySteps(encodePage(source), source);

  await step("the frozen codec sends no steps, and the extension adds the shared fields only", () => {
    assert.deepEqual(tracesOf(JSON.parse(encodePage(source))), { old: null, new: null });
    assert.deepEqual(tracesOf(JSON.parse(wire)), { old: null, new: memberTrace });
    for (const text of PRIVATE_TEXTS) assert.ok(!wire.includes(text), `The wire holds "${text}".`);
    return tracesOf(JSON.parse(wire));
  });

  await step("the host data does not change", () => {
    assert.deepEqual(source.messages[1]?.trace, hostTrace);
  });

  await step("the desktop client reads the steps only from a host that has the capability", () => {
    const read = (capabilities: ReturnType<typeof teamCapabilitiesForProtocol>) =>
      tracesOf(
        decodeRemoteBody("GET", PAGE_PATH, 200, JSON.parse(wire), TEAM_PROTOCOL_V10, capabilities, (value) => value),
      );
    const current = teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10);
    assert.deepEqual(read(current), { old: null, new: memberTrace });
    assert.deepEqual(read(current.filter((capability) => capability !== TEAM_REPLY_STEPS_CAPABILITY)), {
      old: null,
      new: null,
    });
  });

  await step("a second encoding, as on the WebRTC host peer, gives the same steps", () => {
    const again = JSON.parse(encodePage(source));
    addReplySteps(again, JSON.parse(wire));
    assert.deepEqual(tracesOf(again), { old: null, new: memberTrace });
  });

  await step("a client ignores steps that are not valid and private fields from the wire", () => {
    const received = JSON.parse(encodePage(source));
    const bad = JSON.parse(encodePage(source));
    bad.messages[0].trace = { startedAt: 1, endedAt: null, steps: "all" };
    bad.messages[1].trace = hostTrace;
    addReplySteps(received, bad);
    assert.deepEqual(tracesOf(received), { old: null, new: memberTrace });
  });

  await step("a reply with very many steps keeps its first steps within the limit", () => {
    const large = page([reply("large", longTrace(CONVERSATION_TRACE_STEP_LIMIT))]);
    const trace = tracesOf(JSON.parse(withReplySteps(encodePage(large), large))).large;
    assert.ok(trace, "The reply has no steps.");
    const size = bytes(JSON.stringify(trace));
    assert.ok(size <= REPLY_STEPS_BYTES_LIMIT, `The steps have ${size} bytes.`);
    assert.ok(trace.steps.length > 0 && trace.steps.length < CONVERSATION_TRACE_STEP_LIMIT);
    assert.deepEqual(
      trace.steps.map(({ id }) => id),
      trace.steps.map((_, index) => `step-${index}`),
    );
    return { steps: trace.steps.length, bytes: size };
  });

  await step("a full response keeps the steps of the newest replies and stays within its budget", () => {
    const many = page(Array.from({ length: 40 }, (_, index) => reply(`r${index}`, longTrace(15))));
    const plain = encodePage(many);
    const budget = bytes(plain) + 100_000;
    const encoded = withReplySteps(plain, many, budget);
    const kept = Object.entries(tracesOf(JSON.parse(encoded))).flatMap(([id, trace]) => (trace ? [id] : []));
    assert.ok(bytes(encoded) <= budget, `The response has ${bytes(encoded)} of ${budget} bytes.`);
    assert.ok(kept.length > 0 && kept.length < 40);
    assert.deepEqual(
      kept,
      many.messages.slice(-kept.length).map(({ id }) => id),
    );
    assert.equal(withReplySteps(plain, many, bytes(plain)), plain);
    return { kept: kept.length, bytes: bytes(encoded), budget };
  });

  await step("a channel message gets no steps", () => {
    const post: ChannelMessage = {
      id: "post",
      channelId: "channel-1",
      sequence: 1,
      author: { kind: "agent", id: "agent-1", name: "Ada" },
      taskId: null,
      superseded: false,
      message: reply("post", hostTrace),
    };
    const plain = JSON.stringify({ messages: [{ ...post, message: reply("post") }] });
    assert.equal(withReplySteps(plain, { messages: [post] }), plain);
  });
} catch (error) {
  failure = error;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await writeFile(resolve(OUT, "report.json"), `${JSON.stringify({ passed: !failure, steps }, null, 2)}\n`);
if (failure) throw failure;
process.stdout.write(`Reply steps passed. Report: ${resolve(OUT, "report.json")}\n`);
