import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  type ConversationMessage,
  isAgentAnswer,
  type RoutineRun,
  routineReportMessageId,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser as browser, installFakeAgent } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/routine-hidden-report-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-routine-hidden-report-"));
const userData = join(root, "user-data");
const crashData = join(root, "crash-data");
const home = join(root, "home");
const executable = join(root, "bin", "cursor-agent");
const logPath = join(root, "agent.jsonl");
const goPath = join(root, "go");
const PROVIDER = "cursor";
const MODEL = "grok-fake";
const STUB = "The briefing is already in this chat.";
const CHECK_LIMIT_MS = 30_000;

process.env.HOME = home;
process.env.OPENBOT_CURSOR_PATH = executable;
mkdirSync(home, { recursive: true });
await installFakeAgent(executable, "cursor-hidden-report", { FAKE_LOG: logPath, FAKE_GO: goPath });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const EXPECTED: Record<string, string | null> = {
  "STUB-CASE": `STUB-CASE report: one new threat, two advisories, all from today.\n\n${STUB}`,
  "PARTS-CASE": `PARTS-CASE part one: a new loader spreads now.\n\nPARTS-CASE part two: update the mail server.\n\n${STUB}`,
  "SHORT-CASE": "All 3 sites are up.",
  "LONG-CASE": "The full report comes after the last step, so nothing of it is hidden.",
  "QUIET-CASE": null,
  "BROKEN-CASE": STUB,
  "SLOW-CASE": STUB,
};
const UNCHECKED = ["LONG-CASE", "QUIET-CASE"];

const report: {
  checks: Record<string, boolean>;
  cards: Record<string, string | null>;
  passed: boolean;
  error?: string;
} = {
  checks: {},
  cards: {},
  passed: false,
};
const check = (name: string, passed: boolean) => {
  report.checks[name] = passed;
};

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const logged = (event: string): { name?: string; tellsHidden?: boolean }[] =>
  existsSync(logPath)
    ? completeLines(readFileSync(logPath, "utf8"))
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.event === event)
    : [];

function open(data: string) {
  const database = new OpenBotDatabase(data);
  const store = new AgentStore(data, home, database);
  const mailbox = new MailboxStore(data, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: PROVIDER,
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== PROVIDER),
    cacheExpiryCompaction: () => false,
    finishCheck: true,
  });
  return { database, store, mailbox, agents };
}

let app = open(userData);
const close = async () => {
  await runCauseEffect(app.agents.stop());
  app.database.close();
};

try {
  await runCauseEffect(app.agents.initialize());
  let created = 0;
  const createAgent = async () => {
    created += 1;
    const name = `Writer ${created}`;
    const agent = await runCauseEffect(
      app.agents.createAgent({
        name,
        description: "Writes a briefing.",
        avatarSeed: `writer-${created}`,
        avatarHue: null,
        initialMessage: "Hello.",
        provider: PROVIDER,
        model: MODEL,
      }),
    );
    await waitFor(`the first turn of ${name}`, () => {
      const deliveries = app.agents.listQueue(agent.id).deliveries;
      return (
        app.store.list().find((item) => item.id === agent.id)?.threadId &&
        !deliveries.some(({ status }) => ["queued", "starting", "running"].includes(status))
      );
    });
    return agent.id;
  };
  const chatOf = (agentId: string) => String(app.store.list().find((item) => item.id === agentId)?.threadId);
  const messagesOf = (agentId: string, threadId: string): ConversationMessage[] =>
    app.database.readConversationPage(agentId, threadId, { type: "latest" }, 200).messages;
  const cardOf = (agentId: string, run: RoutineRun) =>
    messagesOf(agentId, chatOf(agentId)).find((message) => message.id === routineReportMessageId(run.id));
  const statusOf = (deliveryId: string) => app.mailbox.getDelivery(deliveryId)?.delivery.status ?? "missing";
  const ended = (deliveryId: string) =>
    ["completed", "failed", "interrupted", "cancelled"].includes(statusOf(deliveryId));

  const start = async (name: string) => {
    const agentId = await createAgent();
    const routine = app.agents.createRoutine({
      agentId,
      name,
      instruction: `${name}: write the briefing.`,
      active: false,
      timezone: "UTC",
      schedule: { kind: "daily", time: "09:00" },
    });
    const run = await runCauseEffect(app.agents.testRoutine({ agentId, routineId: routine.id }));
    if (!run.deliveryId) throw new Error(`${name} has no delivery.`);
    return { name, agentId, routineId: routine.id, run, deliveryId: run.deliveryId, startedAt: Date.now() };
  };

  const slow = await start("SLOW-CASE");
  await waitFor("the slow check", () => logged("check").some((entry) => entry.name === "SLOW-CASE"));
  check("the run stays running while OpenBot checks the report", statusOf(slow.deliveryId) === "running");

  const stopped = await start("STOP-CASE");
  await waitFor("the check of the stopped run", () => logged("check").some((entry) => entry.name === "STOP-CASE"));
  const stopAt = Date.now();
  await runCauseEffect(
    app.agents.stopRoutineRun({ agentId: stopped.agentId, routineId: stopped.routineId, runId: stopped.run.id }),
  );
  await waitFor("the stopped run to end", () => ended(stopped.deliveryId));
  check(
    "a stopped run ends as cancelled",
    app.agents.listRoutineRuns({ agentId: stopped.agentId, routineId: stopped.routineId })[0]?.status === "cancelled",
  );
  check("a stop ends the check at once", Date.now() - stopAt < 5_000);
  check("a stopped run shows no report card", cardOf(stopped.agentId, stopped.run) === undefined);

  const threadStopped = await start("THREAD-STOP-CASE");
  await waitFor("the check before the thread stop", () =>
    logged("check").some((entry) => entry.name === "THREAD-STOP-CASE"),
  );
  const task = app.agents.listTasks(threadStopped.agentId).tasks[0];
  if (!task) throw new Error("The routine has no thread.");
  const threadStopAt = Date.now();
  await runCauseEffect(app.agents.stopTask({ agentId: threadStopped.agentId, taskId: task.id }));
  await waitFor("the run stopped in its thread to end", () => ended(threadStopped.deliveryId), 35_000);
  check("Stop in the routine thread ends the check at once", Date.now() - threadStopAt < 5_000);
  check(
    "Stop in the routine thread adds no hidden report",
    !cardOf(threadStopped.agentId, threadStopped.run)?.text.includes("THREAD-STOP-CASE report"),
  );

  const errors: string[] = [];
  app.agents.on("event", (event) => {
    if (event.type === "error") errors.push(event.code);
  });
  const inCheck = async (name: string) => {
    const item = await start(name);
    await waitFor(`the check of ${name}`, () => logged("check").some((entry) => entry.name === name));
    const thread = app.agents.listTasks(item.agentId).tasks[0];
    if (!thread) throw new Error(`${name} has no routine thread.`);
    return { ...item, ref: { agentId: item.agentId, taskId: thread.id } };
  };
  const threadState = (item: { agentId: string; ref: { taskId: string } }) =>
    app.agents.listTasks(item.agentId).tasks.find((thread) => thread.id === item.ref.taskId)?.state ?? "missing";
  const refusal = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (error) => String(error),
    );
  const closing = await inCheck("CLOSE-CASE");
  const closeAt = Date.now();
  const closeError = await refusal(runCauseEffect(app.agents.closeTask(closing.ref)));
  check("closing the routine thread during the check works", closeError === null && threadState(closing) === "closed");
  check("closing the routine thread ends the check at once", Date.now() - closeAt < 5_000);
  const archiving = await inCheck("ARCHIVE-CASE");
  await runCauseEffect(app.agents.sendMessage({ ...archiving.ref, text: "Wait for me." }));
  const queued = () =>
    app.mailbox
      .queuedTaskMessages(archiving.agentId, archiving.ref.taskId)
      .some((message) => message.text === "Wait for me.");
  const queuedBefore = queued();
  const archiveError = await refusal(runCauseEffect(app.agents.deleteTask(archiving.ref)));
  check(
    "a refused thread archive during the check keeps the queued message",
    queuedBefore && archiveError !== null && queued(),
  );
  await runCauseEffect(app.agents.stopTask(archiving.ref));
  const deleting = await inCheck("DELETE-CASE");
  await runCauseEffect(app.agents.deleteRoutine({ agentId: deleting.agentId, routineId: deleting.routineId }));
  await waitFor("the thread of the deleted routine to close", () => threadState(deleting) === "closed");
  check("deleting the routine during the check shows no error", !errors.includes("routine_thread_archive_failed"));

  const quick = await Promise.all(
    Object.keys(EXPECTED)
      .filter((name) => name !== "SLOW-CASE" && name !== "STUB-CASE")
      .map(start),
  );
  const markTerminal = app.mailbox.markTerminal;
  app.mailbox.markTerminal = (deliveryId, status, reason) =>
    markTerminal(deliveryId, status, reason).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          const run = app.mailbox.getDelivery(deliveryId)?.delivery;
          if (run?.sender.kind !== "routine" || !run.text.startsWith("STUB-CASE") || existsSync(crashData)) return;
          check(
            "the crash copy has no card yet",
            !messagesOf(run.recipientAgentId, chatOf(run.recipientAgentId)).some(({ id }) =>
              id.startsWith("routine-report:"),
            ),
          );
          cpSync(userData, crashData, { recursive: true, filter: (path) => !basename(path).startsWith("openbot.db") });
          app.database.connection.prepare("VACUUM INTO ?").run(join(crashData, "openbot.db"));
        }),
      ),
    );
  quick.unshift(await start("STUB-CASE"));
  const settle = async (item: typeof slow, timeoutMs?: number) => {
    await waitFor(`${item.name} to end`, () => ended(item.deliveryId), timeoutMs);
    const expected = EXPECTED[item.name] ?? null;
    if (expected !== null) await waitFor(`the card of ${item.name}`, () => cardOf(item.agentId, item.run));
    const text = cardOf(item.agentId, item.run)?.text ?? null;
    report.cards[item.name] = text;
    check(`${item.name} completes`, statusOf(item.deliveryId) === "completed");
    check(`${item.name} shows the expected report card`, text === expected);
    check(
      `${item.name} runs ${UNCHECKED.includes(item.name) ? "no" : "one"} check`,
      logged("check").filter((entry) => entry.name === item.name).length === (UNCHECKED.includes(item.name) ? 0 : 1),
    );
  };
  for (const item of quick) await settle(item);

  const stub = quick.find((item) => item.name === "STUB-CASE");
  if (!stub) throw new Error("The stub case did not run.");
  const turnId = String(app.mailbox.getDelivery(stub.deliveryId)?.delivery.turnId);
  const worker = () => app.database.readTurnAssistantMessages(stub.agentId, turnId);
  const copies = worker().filter((message) => message.text.includes("STUB-CASE report"));
  check(
    "the routine thread keeps the report one time, in the answer",
    copies.length === 1 && copies[0]?.text === EXPECTED["STUB-CASE"],
  );
  check(
    "the routine thread keeps the other notes as steps",
    worker().some((message) => message.itemType === "commentary"),
  );
  await waitFor("the sidebar preview", () =>
    app.store
      .list()
      .find((item) => item.id === stub.agentId)
      ?.preview?.startsWith("STUB-CASE report"),
  );
  check("the sidebar preview starts with the report", true);

  const handoffId = await runCauseEffect(
    app.agents.enqueueRoutineHandoff({
      run: { id: "flow-run", routineId: "flow", routineName: "Flow", scheduledFor: new Date().toISOString() },
      agentId: stub.agentId,
      text: "HANDOFF-CASE: write the briefing.",
      idempotencyKey: "flow-run-1",
    }),
  );
  await waitFor("the workflow step", () => ended(handoffId));
  const handoffTurn = String(app.mailbox.getDelivery(handoffId)?.delivery.turnId);
  check(
    "a workflow step gives the next step the whole report",
    app.database
      .readTurnAssistantMessages(stub.agentId, handoffTurn)
      .findLast(isAgentAnswer)
      ?.text.startsWith("HANDOFF-CASE report") === true,
  );
  const live: ConversationMessage[][] = [];
  app.agents.on("event", (event) => {
    if (event.type === "conversation" && event.snapshot.threadId === chatOf(stub.agentId))
      live.push([...event.snapshot.messages]);
  });
  const reloadId = await runCauseEffect(
    app.agents.enqueueRoutineHandoff({
      run: { id: "flow-run-2", routineId: "flow", routineName: "Flow", scheduledFor: new Date().toISOString() },
      agentId: stub.agentId,
      text: "RELOAD-CASE: write the briefing.",
      idempotencyKey: "flow-run-2",
    }),
  );
  await waitFor("the check of the reloaded chat", () => logged("check").some((entry) => entry.name === "RELOAD-CASE"));
  await runCauseEffect(app.agents.readConversation(stub.agentId));
  await runCauseEffect(app.agents.sendMessage({ agentId: stub.agentId, text: "Keep this message." }));
  const shows = (messages: ConversationMessage[] | undefined, text: string) =>
    messages?.filter((message) => message.text.includes(text)).length ?? 0;
  await waitFor("the new message in the chat", () => shows(live.at(-1), "Keep this message.") === 1);
  const before = live.length;
  writeFileSync(goPath, "");
  await waitFor("the reloaded workflow step", () => ended(reloadId));
  await waitFor("the report in the live chat", () => shows(live.at(-1), "RELOAD-CASE report") > 0);
  check(
    "a message sent during the check stays in the live chat",
    live.slice(before).every((messages) => shows(messages, "Keep this message.") === 1),
  );
  check(
    "a chat reload during the check keeps the report one time",
    shows(messagesOf(stub.agentId, chatOf(stub.agentId)), "RELOAD-CASE report") === 1,
  );
  check(
    "the routine prompt says that text before a tool call is hidden",
    logged("prompt").some((entry) => entry.tellsHidden),
  );

  await settle(slow, CHECK_LIMIT_MS + 10_000);
  check("a check with no answer ends at its limit", Date.now() - slow.startedAt >= CHECK_LIMIT_MS);

  await close();
  app = open(crashData);
  await runCauseEffect(app.agents.initialize());
  const recovered = await waitFor("the recovered card", () => cardOf(stub.agentId, stub.run));
  check("a restart before the card was shown recovers the whole report", recovered.text === EXPECTED["STUB-CASE"]);
  await close();
  report.passed = Object.values(report.checks).every(Boolean);
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.exit(report.passed ? 0 : 1);
