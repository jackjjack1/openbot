import { setSystemTime } from "bun:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type AgentEvent,
  type ConversationMessage,
  isTurnFailureNotice,
  type Routine,
  type UpdateRoutineInput,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Deferred, Effect, Fiber } from "effect";
import { projectChatMessages } from "../apps/mobile/src/features/chat/model/chat-messages";
import { AgentThreadStore } from "../src/backend/agent-threads/agent-thread-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { parseCreateRoutine, parseUpdateRoutine } from "../src/main/ipc/agent-inputs";
import { openFixture as openRoutineFixture } from "./routine-scheduler-fixture";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "routine-pause-resume-e2e");
const STEP_DEADLINE_MS = 15_000;
const DAY = "2031-03-03";
const at = (time: string) => new Date(`${DAY}T${time}:00.000Z`);
const DESKTOP_PROJECTION_MODULE = "../src/renderer/src/app-message-projection";
const {
  toAgentMessages,
}: {
  toAgentMessages(messages: readonly ConversationMessage[]): { actionMarker?: { kind: string; text?: string } }[];
} = await import(DESKTOP_PROJECTION_MODULE);

type Fixture = Awaited<ReturnType<typeof openFixture>>;

async function openFixture(root: string, checkScriptSkips = () => Effect.succeed(false)) {
  const events: AgentEvent[] = [];
  const host = await openRoutineFixture(root, {
    profile: { name: "Pause fixture", description: "Synthetic pause fixture", avatarSeed: "routine-pause" },
    hooks: {
      emit: (event) => events.push(event),
      checkScriptSkips,
      redactMcp: (text) => text.replace("test-private-value", "[redacted]"),
    },
  });
  const { database, store, agentId } = host;
  function notices() {
    const thread = store.get(agentId)?.threadId ?? null;
    return database.readConversation(agentId, thread).messages.filter(isTurnFailureNotice);
  }
  return { ...host, events, notices };
}

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { passed: boolean; steps: Step[] } = { passed: false, steps: [] };

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  process.stdout.write(`- ${name}\n`);
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error(`No result within ${STEP_DEADLINE_MS} ms.`)), STEP_DEADLINE_MS);
      }),
    ]);
    report.steps.push({ name, passed: true, detail: value });
    return value;
  } catch (error) {
    report.steps.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    clearTimeout(deadline);
  }
}

const root = await mkdtemp(join(tmpdir(), "openbot-routine-pause-"));
let fixture: Fixture | undefined;

function current(): Fixture {
  assert.ok(fixture, "The fixture is open.");
  return fixture;
}

function routine(id: string): Routine {
  const found = current()
    .scheduler.list(current().agentId)
    .find((row) => row.id === id);
  assert.ok(found, "The routine exists.");
  return found;
}

function deliveries(id: string): number {
  return current()
    .mailbox.taskRoutineDeliveries(current().agentId)
    .filter((message) => message.sender.kind === "routine" && message.sender.routineId === id).length;
}

function runs(id: string): Array<{ scheduledFor: string }> {
  return current().runs.listRuns(current().agentId, id, 50, true);
}

function update(fields: Omit<UpdateRoutineInput, "agentId">): Routine {
  return current().scheduler.update(parseUpdateRoutine({ agentId: current().agentId, ...fields }), {
    recordConversationEvent: false,
  });
}

async function cancelQueued(): Promise<void> {
  const { mailbox, agentId } = current();
  for (const deliveryId of mailbox.queuedDeliveryIds(agentId))
    await runCauseEffect(mailbox.cancel(agentId, deliveryId));
}

async function pass(now: Date): Promise<void> {
  await runCauseEffect(current().scheduler.processDue(now));
}

async function settleDelivery(
  deliveryId: string,
  turnId: string,
  status: "failed" | "completed" | "interrupted",
  error: string | null,
) {
  const { agentId, mailbox, scheduler } = current();
  await runCauseEffect(mailbox.markStarting(deliveryId));
  await runCauseEffect(mailbox.markRunning(deliveryId, turnId));
  await runCauseEffect(mailbox.markTerminal(deliveryId, status, error));
  const delivery = mailbox.getDelivery(deliveryId)?.delivery;
  assert.ok(delivery);
  assert.equal(scheduler.reconcileDeliveries(agentId, [delivery]), true);
  assert.equal(scheduler.reconcileDeliveries(agentId, [delivery]), false);
}

async function settleScheduled(id: string, outcome: "failed" | "completed" | "reported" | "interrupted" | "test") {
  const { agentId, runs, scheduler } = current();
  const next = new Date(routine(id).trigger.nextRunAt);
  setSystemTime(outcome === "test" ? new Date(next.getTime() - 60_000) : next);
  if (outcome === "test") await runCauseEffect(scheduler.test({ agentId, routineId: id }));
  else await pass(next);
  const run = runs.listRuns(agentId, id, 1)[0];
  assert.ok(run?.deliveryId && run.status === "queued");
  const status = outcome === "test" ? "failed" : outcome === "reported" ? "completed" : outcome;
  const error = status === "failed" ? "Provider error." : outcome === "reported" ? "Task failed." : null;
  await settleDelivery(run.deliveryId, `turn-${run.id}`, status, error);
  assert.equal(runs.run(run.id)?.error, error);
  assert.equal(routine(id).active, true);
  const after = new Date(routine(id).trigger.nextRunAt);
  assert.equal(after.getTime() - next.getTime(), outcome === "test" ? 0 : 15 * 60_000);
  return run.deliveryId;
}

try {
  let cronId = "";

  await step("Create a recurring routine that queues work when it is due", async () => {
    setSystemTime(at("10:01"));
    fixture = await openFixture(root);
    const created = current().scheduler.create(
      parseCreateRoutine({
        agentId: current().agentId,
        name: "Quarter-hour report",
        instruction: "Write the quarter-hour report.",
        active: true,
        timezone: "UTC",
        schedule: { kind: "custom", expression: "*/15 * * * *" },
        missedPolicy: "run-once",
      }),
      { recordConversationEvent: false },
    );
    cronId = created.id;
    assert.equal(created.trigger.nextRunAt, at("10:15").toISOString());
    await pass(at("10:15"));
    assert.equal(deliveries(cronId), 1);
    assert.equal(runs(cronId).length, 1);
    assert.equal(routine(cronId).trigger.nextRunAt, at("10:30").toISOString());
    await cancelQueued();
    return { nextRunAt: routine(cronId).trigger.nextRunAt, deliveries: deliveries(cronId) };
  });

  await step("The decoder refuses a pause that is not a boolean", async () => {
    assert.throws(
      () => parseUpdateRoutine({ agentId: current().agentId, routineId: cronId, active: "false" }),
      /active must be a boolean/,
    );
    assert.equal(routine(cronId).active, true);
    return { active: routine(cronId).active };
  });

  await step("Pause stops due occurrences", async () => {
    setSystemTime(at("10:16"));
    const before = current().events.length;
    const paused = update({ routineId: cronId, active: false });
    assert.equal(paused.active, false);
    assert.ok(
      current()
        .events.slice(before)
        .some((event) => event.type === "routines-changed" && event.agentId === current().agentId),
      "Pause reports the change to the renderer.",
    );
    setSystemTime(at("11:20"));
    await pass(at("11:20"));
    assert.equal(deliveries(cronId), 1);
    assert.equal(runs(cronId).length, 1);
    assert.deepEqual(current().errors, []);
    return { active: routine(cronId).active, deliveries: deliveries(cronId), runs: runs(cronId).length };
  });

  await step("The pause survives a restart", async () => {
    current().close();
    fixture = undefined;
    fixture = await openFixture(root);
    current().scheduler.skipMissed(new Date());
    await runCauseEffect(current().scheduler.resumePendingRuns());
    await pass(at("11:20"));
    assert.equal(routine(cronId).active, false);
    assert.equal(deliveries(cronId), 1);
    assert.equal(runs(cronId).length, 1);
    return { active: routine(cronId).active, deliveries: deliveries(cronId) };
  });

  await step("Resume runs at the next occurrence and does not replay the paused time", async () => {
    const before = current().events.length;
    const resumed = update({ routineId: cronId, active: true });
    assert.equal(resumed.active, true);
    assert.equal(resumed.missedPolicy, "run-once", "The routine asks to replay one missed run.");
    assert.equal(resumed.trigger.nextRunAt, at("11:30").toISOString());
    assert.ok(
      current()
        .events.slice(before)
        .some((event) => event.type === "routines-changed"),
    );
    await pass(at("11:20"));
    assert.equal(deliveries(cronId), 1, "The paused time is not replayed.");
    assert.equal(runs(cronId).length, 1);
    setSystemTime(at("11:30"));
    await pass(at("11:30"));
    assert.equal(deliveries(cronId), 2);
    const scheduled = runs(cronId).map((run) => run.scheduledFor);
    assert.ok(scheduled.includes(at("11:30").toISOString()));
    assert.equal(routine(cronId).trigger.nextRunAt, at("11:45").toISOString());
    await cancelQueued();
    assert.deepEqual(current().errors, []);
    return { nextRunAt: routine(cronId).trigger.nextRunAt, scheduled };
  });

  await step("A paused one-time routine past its time needs a new time to resume", async () => {
    setSystemTime(at("11:31"));
    const once = current().scheduler.create(
      parseCreateRoutine({
        agentId: current().agentId,
        name: "One reminder",
        instruction: "Send the one reminder.",
        active: true,
        timezone: "UTC",
        schedule: { kind: "once", date: DAY, time: "11:40" },
      }),
      { recordConversationEvent: false },
    );
    update({ routineId: once.id, active: false });
    setSystemTime(at("12:00"));
    await pass(at("12:00"));
    assert.equal(deliveries(once.id), 0, "A paused one-time routine does not run at its time.");
    const refusal = (() => {
      try {
        update({ routineId: once.id, active: true });
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      return undefined;
    })();
    assert.ok(refusal, "Resume without a new time is refused.");
    assert.equal(routine(once.id).active, false);
    const resumed = update({ routineId: once.id, active: true, schedule: { kind: "once", date: DAY, time: "12:15" } });
    assert.equal(resumed.trigger.nextRunAt, at("12:15").toISOString());
    setSystemTime(at("12:15"));
    await pass(at("12:15"));
    assert.equal(deliveries(once.id), 1);
    await pass(at("12:15"));
    assert.equal(deliveries(once.id), 1, "A second pass does not repeat the one-time run.");
    assert.equal(routine(once.id).active, false, "A one-time routine ends after its run.");
    assert.deepEqual(current().errors, []);
    return { refusal, deliveries: deliveries(once.id), activeAfterRun: routine(once.id).active };
  });

  await step("Pause cancels the runs that did not start", async () => {
    current().close();
    fixture = undefined;
    const checkStarted = Deferred.makeUnsafe<void>();
    const checkEnds = Deferred.makeUnsafe<void>();
    setSystemTime(at("20:01"));
    fixture = await openFixture(join(root, "waiting-runs"), () =>
      Deferred.succeed(checkStarted, undefined).pipe(Effect.andThen(Deferred.await(checkEnds)), Effect.as(false)),
    );
    const { agentId, conversation, database, mailbox, runs: store, scheduler } = current();
    const create = (name: string, legacyChat: boolean, checkScript?: string) =>
      scheduler.create(
        {
          ...parseCreateRoutine({
            agentId,
            name,
            instruction: `Prepare ${name}.`,
            active: true,
            ...(legacyChat ? { runIn: "chat" } : {}),
            timezone: "UTC",
            schedule: { kind: "custom", expression: "*/15 * * * *" },
          }),
          ...(checkScript ? { checkScript } : {}),
        },
        { legacyChat },
      );
    const statusOf = (runId: string) => {
      const run = store.run(runId);
      const delivery = run?.deliveryId ? mailbox.getDelivery(run.deliveryId)?.delivery.status : null;
      return `${run?.status}/${delivery}`;
    };
    const queueTest = (routineId: string) => runCauseEffect(scheduler.test({ agentId, routineId }));
    const assertLiveChatIsStored = () => {
      const live = conversation.ensureSnapshot(agentId, null).messages.map((message) => message.id);
      const stored = database.readConversation(agentId, current().store.get(agentId)?.threadId ?? null).messages;
      assert.deepEqual([...live].sort(), stored.map((message) => message.id).sort(), "The open chat shows each event.");
    };
    const pauses = {
      update: (routineId: string) => {
        scheduler.update({ agentId, routineId, active: false });
      },
      save: (routineId: string) => {
        const record = scheduler.getRecord(agentId, routineId);
        assert.ok(record && record.trigger.kind === "schedule");
        const { name, instruction, timezone, trigger } = record;
        scheduler.saveRecord(agentId, routineId, { name, instruction, timezone, active: false, trigger });
      },
    };
    const outcomes: Record<string, string[]> = {};
    for (const [path, pause] of Object.entries(pauses)) {
      for (const legacyChat of [true, false]) {
        const label = `${path} ${legacyChat ? "chat" : "thread"}`;
        const { id } = create(label, legacyChat);
        const started = await queueTest(id);
        assert.ok(started.deliveryId);
        await runCauseEffect(mailbox.markStarting(started.deliveryId));
        const waiting = [await queueTest(id), await queueTest(id)];
        const wake = await runCauseEffect(
          mailbox.enqueue({
            sender: {
              kind: "routine",
              routineId: id,
              runId: waiting[0]?.id ?? "",
              routineName: label,
              scheduledFor: at("20:00").toISOString(),
            },
            recipientAgentIds: [agentId],
            text: "Continue the open wait.",
            draftIds: [],
            replyToMessageId: null,
            idempotencyKey: `wake:${id}`,
          }),
        );
        const wakeId = wake.deliveries[0]?.id;
        assert.ok(wakeId);
        scheduler.update({ agentId, routineId: id, instruction: "Prepare it again." });
        assert.deepEqual(
          waiting.map((run) => statusOf(run.id)),
          ["queued/queued", "queued/queued"],
          `${label}: an edit keeps the waiting runs`,
        );
        pause(id);
        outcomes[label] = waiting.map((run) => statusOf(run.id));
        assert.deepEqual(outcomes[label], ["cancelled/cancelled", "cancelled/cancelled"], label);
        assert.equal(mailbox.getDelivery(wakeId)?.delivery.status, "cancelled", `${label}: the wake is cancelled`);
        assert.equal(statusOf(started.id), "queued/starting", `${label}: a started run continues`);
        assertLiveChatIsStored();
        const later = await queueTest(id);
        pause(id);
        assert.equal(statusOf(later.id), "queued/queued", `${label}: a test run of a paused routine stays`);
        scheduler.update({ agentId, routineId: id, active: true });
        assert.equal(statusOf(waiting[0]?.id ?? ""), "cancelled/cancelled", `${label}: resume brings nothing back`);
        scheduler.update({ agentId, routineId: id, active: false });
      }
    }
    const own = create("own run", false);
    const ownRun = await queueTest(own.id);
    assert.ok(ownRun.deliveryId);
    await runCauseEffect(mailbox.markStarting(ownRun.deliveryId));
    await runCauseEffect(mailbox.markRunning(ownRun.deliveryId, "own-turn"));
    const besideOwn = await queueTest(own.id);
    scheduler.update({ agentId, routineId: own.id, active: false }, { turnId: "own-turn" });
    outcomes["own run"] = [statusOf(besideOwn.id)];
    assert.deepEqual(outcomes["own run"], ["queued/queued"], "A run that pauses its own routine cancels nothing.");
    const checked = create("checked", false, "check.sh");
    setSystemTime(at("20:15"));
    const dispatched: Fiber.Fiber<void>[] = [];
    await runCauseEffect(
      scheduler.processDue(at("20:15"), undefined, (work) => {
        dispatched.push(Effect.runFork(work));
      }),
    );
    await runCauseEffect(Deferred.await(checkStarted));
    scheduler.update({ agentId, routineId: checked.id, active: false });
    await runCauseEffect(Deferred.succeed(checkEnds, undefined));
    for (const fiber of dispatched) await runCauseEffect(Fiber.join(fiber));
    const checkedRun = store.listRuns(agentId, checked.id, 1)[0];
    assert.ok(checkedRun);
    outcomes.checked = [statusOf(checkedRun.id)];
    assert.deepEqual(outcomes.checked, ["cancelled/null"], "A pause during the check script stops the run.");
    assert.deepEqual(current().errors, []);
    return outcomes;
  });

  await step("Three failed provider turns give one warning in chat and leave the schedule active", async () => {
    current().close();
    fixture = undefined;
    const warningRoot = join(root, "failures");
    setSystemTime(at("13:01"));
    fixture = await openFixture(warningRoot);
    const { id } = current().scheduler.create(
      parseCreateRoutine({
        agentId: current().agentId,
        name: "Report test-private-value",
        instruction: "Prepare the scheduled report.",
        active: true,
        timezone: "UTC",
        schedule: { kind: "custom", expression: "*/15 * * * *" },
      }),
      { recordConversationEvent: false },
    );
    await settleScheduled(id, "failed");
    await settleScheduled(id, "failed");
    assert.equal(current().notices().length, 0);
    current().close();
    fixture = undefined;
    fixture = await openFixture(warningRoot);
    await settleScheduled(id, "failed");
    const warnings = current().notices();
    assert.equal(warnings.length, 1);
    const expected = sourceText("error.backend.routineProviderFailures", { name: "Report [redacted]" });
    assert.equal(warnings[0]?.text, expected);
    const desktop = toAgentMessages(warnings);
    assert.equal(desktop[0]?.actionMarker?.kind, "no-answer");
    assert.equal(desktop[0]?.actionMarker?.text, expected);
    const mobile = projectChatMessages(warnings);
    assert.ok(mobile[0]?.kind === "no-answer" && mobile[0].text === expected);
    current().close();
    fixture = undefined;
    fixture = await openFixture(warningRoot);
    await settleScheduled(id, "failed");
    assert.equal(current().notices().length, 1);
    for (const reset of ["completed", "reported", "interrupted", "test"] as const) {
      await settleScheduled(id, reset);
      await settleScheduled(id, "failed");
      await settleScheduled(id, "failed");
      assert.equal(current().notices().length, 1, reset);
    }
    update({ routineId: id, active: false });
    setSystemTime(new Date(Date.now() + 60_000));
    update({ routineId: id, active: true });
    await settleScheduled(id, "failed");
    await settleScheduled(id, "failed");
    assert.equal(current().notices().length, 1);
    setSystemTime(new Date(Date.now() + 60_000));
    update({ routineId: id, name: "Edited report" });
    await settleScheduled(id, "failed");
    await settleScheduled(id, "failed");
    assert.equal(current().notices().length, 1);
    await settleScheduled(id, "failed");
    assert.equal(current().notices().length, 2);
    assert.equal(
      current().notices().at(-1)?.text,
      sourceText("error.backend.routineProviderFailures", { name: "Edited report" }),
    );
    assert.deepEqual(current().errors, []);
    return { warnings: current().notices().length, runs: runs(id).length, active: routine(id).active };
  });

  await step("A routine that runs in the main chat keeps its schedule and warns once", async () => {
    current().close();
    fixture = undefined;
    const folder = join(root, "main-chat");
    fixture = await openFixture(folder);
    const { id } = current().scheduler.create(
      parseCreateRoutine({
        agentId: current().agentId,
        name: "Main chat",
        instruction: "Prepare the scheduled report.",
        active: true,
        runIn: "chat",
        timezone: "UTC",
        schedule: { kind: "custom", expression: "*/15 * * * *" },
      }),
      { recordConversationEvent: false, legacyChat: true },
    );
    assert.ok(current().runs.mainChatRoutineIds(current().agentId, id).has(id));
    for (let run = 1; run <= 4; run++) {
      const deliveryId = await settleScheduled(id, "failed");
      if (run === 3) {
        const { agentId, conversation, mailbox, scheduler } = current();
        await runCauseEffect(mailbox.requeueFailed(deliveryId));
        const queued = mailbox.getDelivery(deliveryId)?.delivery;
        assert.ok(queued);
        assert.equal(scheduler.reconcileDeliveries(agentId, [queued]), true);
        await settleDelivery(deliveryId, "retry-turn", "failed", "The retry failed.");
        const live = conversation.ensureSnapshot(agentId, null).messages.filter(isTurnFailureNotice);
        assert.equal(live.length, 1, "The retry must not duplicate the warning in the open chat.");
        assert.equal(live[0]?.id, current().notices()[0]?.id);
      }
      assert.equal(current().notices().length, run < 3 ? 0 : 1);
    }
    current().close();
    fixture = undefined;
    fixture = await openFixture(folder);
    assert.equal(current().notices().length, 1);
    await settleScheduled(id, "completed");
    for (let run = 1; run <= 3; run++) {
      await settleScheduled(id, "failed");
      assert.equal(current().notices().length, run < 3 ? 1 : 2);
    }
    assert.deepEqual(current().errors, []);
    return { warnings: current().notices().length, runs: runs(id).length, active: routine(id).active };
  });

  await step("After source deletion the warning stays in the routine thread", async () => {
    current().close();
    fixture = undefined;
    fixture = await openFixture(join(root, "deleted-source"));
    const { agentId, conversation, database, scheduler } = current();
    const threads = new AgentThreadStore(database);
    const source = threads.create({ agentId, origin: "user", title: "Reports", titleSource: "auto" });
    conversation.registerTaskThread(agentId, source.threadId);
    const { id } = scheduler.create(
      parseCreateRoutine({
        agentId,
        name: "Side report",
        instruction: "Prepare the scheduled report.",
        active: true,
        timezone: "UTC",
        schedule: { kind: "custom", expression: "*/15 * * * *" },
      }),
      { sideThreadId: source.threadId },
    );
    await settleScheduled(id, "failed");
    await settleScheduled(id, "failed");
    conversation.forgetExecutionThread(source.threadId);
    threads.delete(source.taskId);
    const worker = threads.threadForRoutine(agentId, id);
    assert.ok(worker);
    const messages = () => database.readConversation(agentId, worker.threadId).messages;
    const warnings = () => messages().filter(isTurnFailureNotice);
    assert.equal(warnings().length, 0);
    await settleScheduled(id, "failed");
    assert.equal(warnings().length, 1, "The routine thread must keep the warning.");
    const firstWarning = warnings()[0]?.id;
    await settleScheduled(id, "failed");
    assert.deepEqual(
      warnings().map((message) => message.id),
      [firstWarning],
    );
    assert.equal(
      messages().some((message) => message.routine),
      false,
    );
    assert.equal(threads.task(source.taskId), null);
    assert.equal(current().notices().length, 0);
    assert.deepEqual(current().errors, []);
    return { warnings: warnings().length, active: routine(id).active };
  });

  report.passed = true;
} finally {
  setSystemTime();
  fixture?.close();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
}
