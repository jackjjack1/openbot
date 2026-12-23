import assert from "node:assert/strict";
import { type ConversationMessage, type ConversationSnapshot, isContextResetMarker } from "@openbot/contracts/ipc";
import { argument, connectChannelE2e, waitFor, writeReport } from "./channel-e2e-support";

const fromArgument = argument("from");
const toArgument = argument("to");
assert.ok(fromArgument && toArgument, "Pass --from=<agent id> and --to=<agent id> of two signed-in agents.");
const from: string = fromArgument;
const to: string = toArgument;
const run = crypto.randomUUID().slice(0, 6);
const TURN_MS = 240_000;

type Details = Record<string, string | number | boolean | null | undefined>;

interface Step {
  name: string;
  passed: boolean;
  details: Details;
  error?: string;
}

interface Report {
  from: string;
  to: string;
  run: string;
  steps: Step[];
  pageErrors: string[];
  passed: boolean;
}

const report: Report = { from, to, run, steps: [], pageErrors: [], passed: false };
const session = await connectChannelE2e("agent-new-chat-for-teammate-e2e");
const { page } = session;
page.on("pageerror", (error) => report.pageErrors.push(error.stack ?? error.message));

const main = (agentId: string): Promise<ConversationSnapshot> =>
  page.evaluate((id) => window.openbot.agent.readConversation(id), agentId);
const send = (agentId: string, text: string) =>
  page.evaluate((input) => window.openbot.agent.sendMessage({ ...input, clientMessageId: crypto.randomUUID() }), {
    agentId,
    text,
  });
const allowNewChat = (agentId: string, allow: boolean) =>
  page.evaluate((input) => window.openbot.agent.updateAgentNewChat(input), { agentId, allowNewChat: allow });
const idle = (snapshot: ConversationSnapshot) => snapshot.activeTurnId === null;
const markers = (snapshot: ConversationSnapshot) => snapshot.messages.filter(isContextResetMarker).length;
const endsWithMarker = (snapshot: ConversationSnapshot) => {
  const last = snapshot.messages.at(-1);
  return last !== undefined && isContextResetMarker(last);
};
const answerWith = (snapshot: ConversationSnapshot, word: string): ConversationMessage | undefined =>
  snapshot.messages.find((message) => message.author === "assistant" && message.text.includes(word));
const busyFor = (word: string) =>
  `Run the shell command "ping -c 90 127.0.0.1" in the foreground, with a timeout of 180000 ms. Then reply with the single word ${word}.`;
const startFor = (word: string) =>
  [
    `Call openbot.start_new_chat once with agentId "${to}". Do not retry, and call no other tool.`,
    `Then reply with the word ${word} and the exact result text of the call.`,
  ].join("\n");

async function askA(word: string): Promise<string> {
  await send(from, startFor(word));
  const done = await waitFor(
    page,
    `A answers ${word}`,
    () => main(from),
    (snapshot) => idle(snapshot) && answerWith(snapshot, word) !== undefined,
    TURN_MS,
  );
  return answerWith(done, word)?.text ?? "";
}

async function step(name: string, body: (details: Details) => Promise<void>): Promise<void> {
  const details: Details = {};
  const entry: Step = { name, passed: false, details };
  report.steps.push(entry);
  try {
    await body(details);
    entry.passed = true;
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error);
  }
  process.stdout.write(`${entry.passed ? "pass" : "FAIL"} ${name}${entry.error ? `: ${entry.error}` : ""}\n`);
}

const allowedBefore = (await page.evaluate((id) => window.openbot.agent.getAgentNewChat(id), to)).allowNewChat;
const fromAllowedBefore = (await page.evaluate((id) => window.openbot.agent.getAgentNewChat(id), from)).allowNewChat;

try {
  await step("refused while the switch of the target is off", async (details) => {
    await allowNewChat(to, false);
    const before = markers(await main(to));
    const answer = await askA(`OFF${run}`);
    details.answer = answer.slice(0, 600);
    details.markersAdded = markers(await main(to)) - before;
    assert.equal(details.markersAdded, 0, "The target got a new chat with its switch off.");
    assert.ok(answer.includes("does not allow"), "A did not get the refusal.");
  });

  await step("starts at once for an idle target", async (details) => {
    await allowNewChat(to, true);
    await waitFor(page, "B is idle", () => main(to), idle, TURN_MS);
    const answer = await askA(`IDLE${run}`);
    details.answer = answer.slice(0, 600);
    details.endsWithMarker = endsWithMarker(await main(to));
    assert.ok(details.endsWithMarker, "The target did not get a new chat.");
    assert.ok(answer.includes("started"), "A did not get the started result.");
  });

  await step("waits for a busy target, then starts after its turn", async (details) => {
    const busy = `BUSY${run}`;
    const before = markers(await main(to));
    await send(to, busyFor(busy));
    await waitFor(
      page,
      "B runs a turn",
      () => main(to),
      (snapshot) => !idle(snapshot),
      TURN_MS,
    );
    const answer = await askA(`WAIT${run}`);
    details.answer = answer.slice(0, 600);
    details.markersWhileBusy = markers(await main(to)) - before;
    assert.ok(answer.includes("waiting"), "A did not get the waiting result.");
    assert.equal(details.markersWhileBusy, 0, "The new chat started during the target's turn.");
    const after = await waitFor(
      page,
      "B ends its turn, then gets the new chat",
      () => main(to),
      (snapshot) => idle(snapshot) && markers(snapshot) > before,
      TURN_MS,
    );
    details.busyAnswered = answerWith(after, busy) !== undefined;
    details.markersAdded = markers(after) - before;
    assert.ok(details.busyAnswered, "The target's turn did not finish its work.");
    assert.equal(details.markersAdded, 1, "The target did not get one new chat.");
  });

  await step("starts before the task that the requester queues after it", async (details) => {
    const busy = `BUSYTASK${run}`;
    const done = `DONE${run}`;
    const word = `TASK${run}`;
    const before = markers(await main(to));
    await send(to, busyFor(busy));
    await waitFor(
      page,
      "B runs a turn",
      () => main(to),
      (snapshot) => !idle(snapshot),
      TURN_MS,
    );
    await send(
      from,
      [
        `Call openbot.start_new_chat once with agentId "${to}". Then call openbot.send_message once with recipientAgentIds ["${to}"], expectsReply true, and the text "Reply with the single word ${done}."`,
        `Do not retry, and call no other tool. Then reply with the word ${word}.`,
      ].join("\n"),
    );
    await waitFor(
      page,
      `A answers ${word}`,
      () => main(from),
      (snapshot) => idle(snapshot) && answerWith(snapshot, word) !== undefined,
      TURN_MS,
    );
    const after = await waitFor(
      page,
      "B answers the task",
      () => main(to),
      (snapshot) => idle(snapshot) && answerWith(snapshot, done) !== undefined,
      TURN_MS,
    );
    const time = (message: ConversationMessage | undefined) => (message ? Date.parse(message.createdAt) : Number.NaN);
    const busyAt = time(answerWith(after, busy));
    const newChatAt = time(after.messages.filter(isContextResetMarker).at(-1));
    const doneAt = time(answerWith(after, done));
    details.markersAdded = markers(after) - before;
    details.newChatBetween = busyAt < newChatAt && newChatAt < doneAt;
    assert.equal(details.markersAdded, 1, "The target did not get one new chat.");
    assert.ok(details.newChatBetween, "The new chat did not start between the busy turn and the task.");
  });

  await step("own request without agentId still starts after the turn", async (details) => {
    const word = `OWN${run}`;
    await allowNewChat(from, true);
    const before = markers(await main(from));
    await send(
      from,
      `Call openbot.start_new_chat once with no arguments. Do not retry, and call no other tool. Then reply with the word ${word} and the exact result text of the call.`,
    );
    const after = await waitFor(
      page,
      "A ends its turn, then gets its new chat",
      () => main(from),
      (snapshot) => idle(snapshot) && answerWith(snapshot, word) !== undefined && markers(snapshot) > before,
      TURN_MS,
    );
    const answer = answerWith(after, word)?.text ?? "";
    details.answer = answer.slice(0, 600);
    details.markersAdded = markers(after) - before;
    assert.ok(answer.includes("requested"), "A did not get the requested result.");
    assert.equal(details.markersAdded, 1, "A did not get one new chat.");
  });
  report.passed = report.steps.every((entry) => entry.passed);
} finally {
  await allowNewChat(to, allowedBefore).catch(() => undefined);
  await allowNewChat(from, fromAllowedBefore).catch(() => undefined);
  writeReport("agent-new-chat-for-teammate-e2e", report);
  await session.close();
}

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) process.exitCode = 1;
