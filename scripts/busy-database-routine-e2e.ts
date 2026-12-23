import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import { ROUTINE_CHECK_SCRIPT_FOLDER } from "../src/backend/agent/routine-check-script";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";

const NAME = "busy-database-routine-e2e";
const OUT = resolve(import.meta.dirname, "../.openbot-build", NAME);
const INSTRUCTION = "Check the open orders and report.";
const SHORT_LOCK_MS = 6_500;
const LONG_LOCK_MS = 14_000;
const LONG_WAIT_MS = 61_000;
const PLAIN_TEXT = sourceText("error.kind.databaseBusy");
const SCENARIOS = [
  "short-lock",
  "long-lock",
  "lock-before-delivery",
  "lock-before-attach",
  "end-date-before-attach",
  "end-date-at-attach",
  "lock-at-end-date",
  "other-error",
  "channel-short-lock",
  "channel-lock-at-request",
  "chat-send",
] as const;
type Scenario = (typeof SCENARIOS)[number];

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  prepareSecret: unused,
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

const scenario = SCENARIOS.find((name) => name === process.argv[2]);
if (!scenario) await runAll();
else await runScenario(scenario);

async function runAll() {
  const results = await Promise.all(
    SCENARIOS.map(
      (name) =>
        new Promise<{ name: string; passed: boolean; output: string }>((done) => {
          const child = spawn(process.execPath, [...process.execArgv, import.meta.filename, name], {
            stdio: ["ignore", "pipe", "pipe"],
          });
          let output = "";
          child.stdout.on("data", (chunk) => {
            output += chunk;
          });
          child.stderr.on("data", (chunk) => {
            output += chunk;
          });
          child.once("close", (code) => done({ name, passed: code === 0, output }));
        }),
    ),
  );
  const passed = results.every((result) => result.passed);
  mkdirSync(OUT, { recursive: true });
  const scenarios = results.map(({ name, passed: ok, output }) => ({
    name,
    passed: ok,
    result: completeLines(output)
      .filter((line) => line.startsWith("{"))
      .at(-1),
  }));
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ name: NAME, passed, scenarios }, null, 2)}\n`);
  for (const result of results) {
    process.stdout.write(`${result.passed ? "PASS" : "FAIL"} ${result.name}\n`);
    if (!result.passed) process.stdout.write(`${result.output}\n`);
  }
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  process.exit(passed ? 0 : 1);
}

async function runScenario(name: Scenario) {
  const root = await mkdtemp(join(tmpdir(), "openbot-busy-database-"));
  const userData = join(root, "user-data");
  const home = join(root, "home");
  const fakeCodex = join(root, "codex");
  const fakeLog = join(root, "codex.jsonl");
  process.env.HOME = home;
  process.env.CODEX_HOME = join(home, ".codex");
  process.env.OPENBOT_CODEX_PATH = fakeCodex;
  mkdirSync(home, { recursive: true });
  await writeFile(fakeCodex, fakeCodexSource(fakeLog), { mode: 0o755 });

  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { runCauseEffect } = await import("../src/backend/effect-boundary");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");

  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "codex",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  });
  const errors: { code: string; message: string; agentId: string | null }[] = [];
  agents.on("event", (event) => {
    if (event.type === "error")
      errors.push({ code: event.code, message: event.message, agentId: event.agentId ?? null });
  });
  let other: DatabaseSync | null = null;
  const lock = (milliseconds: number) => {
    const holder = new DatabaseSync(database.path);
    holder.exec("PRAGMA busy_timeout = 5000");
    holder.exec("BEGIN IMMEDIATE");
    other = holder;
    setTimeout(unlock, milliseconds);
  };
  const unlock = () => {
    const holder = other;
    other = null;
    if (!holder) return;
    holder.exec("ROLLBACK");
    holder.close();
  };
  const turns = (text: string) =>
    existsSync(fakeLog)
      ? completeLines(readFileSync(fakeLog, "utf8")).filter(
          (line) => line.includes("turn/start") && line.includes(text),
        ).length
      : 0;
  const farTime = new Date(Date.now() + 12 * 60 * 60_000).toISOString().slice(11, 16);
  const schedule = { kind: "daily" as const, time: farTime };
  const makeDue = (table: string, routineId: string) => {
    database.connection
      .prepare(`UPDATE ${table} SET next_run_at = ? WHERE routine_id = ?`)
      .run(new Date(Date.now() - 1_000).toISOString(), routineId);
  };

  const endAt = (routineId: string, fromNow: number) => {
    database.connection
      .prepare("UPDATE projection_agent_routines SET ends_at = ? WHERE routine_id = ?")
      .run(new Date(Date.now() + fromNow).toISOString(), routineId);
  };

  try {
    await runCauseEffect(agents.initialize());
    const agent = await runCauseEffect(
      agents.createAgent({
        name: "Orders",
        description: "Runs a check.",
        avatarSeed: "orders",
        avatarHue: null,
        initialMessage: "Hello.",
      }),
    );
    const idle = () =>
      agents
        .listQueue(agent.id)
        .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
    await waitFor("the first turn", idle, 60_000);
    const createRoutine = (checkScript?: string) =>
      agents.createRoutine({
        agentId: agent.id,
        name: "Orders check",
        instruction: INSTRUCTION,
        active: true,
        timezone: "UTC",
        schedule,
        missedPolicy: "run-once",
        ...(checkScript ? { checkScript } : {}),
      });
    const oneRunSucceeds = async (routineId: string) => {
      const runs = () => agents.listRoutineRuns({ agentId: agent.id, routineId });
      await waitFor("the run", () => runs().some((run) => run.status === "succeeded"), 45_000);
      await waitFor("the queue", idle, 20_000);
      assert.deepEqual(
        runs().map((run) => run.status),
        ["succeeded"],
      );
      assert.equal(turns(INSTRUCTION), 1, "The routine ran one time.");
    };

    if (name === "short-lock" || name === "long-lock") {
      const routine = createRoutine();
      makeDue("projection_routine_triggers", routine.id);
      lock(name === "short-lock" ? SHORT_LOCK_MS : LONG_LOCK_MS);
      if (name === "long-lock") {
        const now = Date.now;
        setTimeout(() => {
          Date.now = () => now() + LONG_WAIT_MS;
        }, 5_100);
      }
      agents.armRoutines();
      await oneRunSucceeds(routine.id);
      assert.deepEqual(
        errors,
        name === "short-lock" ? [] : [{ code: "routine_scheduler_failed", message: PLAIN_TEXT, agentId: agent.id }],
      );
    }

    const endsBeforeAttach = name === "end-date-before-attach" || name === "end-date-at-attach";
    if (name === "lock-before-delivery" || name === "lock-before-attach" || endsBeforeAttach) {
      const scripts = join(agent.workspacePath, ROUTINE_CHECK_SCRIPT_FOLDER);
      const checks = join(agent.workspacePath, "checks.txt");
      mkdirSync(scripts, { recursive: true });
      writeFileSync(join(scripts, "check.sh"), `#!/bin/sh\necho checked >> "${checks}"\n`, { mode: 0o755 });
      const routine = createRoutine("check.sh");
      let pending = true;
      const lockOnce = () => {
        if (!pending) return;
        pending = false;
        if (name === "end-date-at-attach") endAt(routine.id, -1_000);
        lock(SHORT_LOCK_MS);
      };
      const enqueue = mailbox.enqueue;
      Object.defineProperty(mailbox, "enqueue", {
        value: (...input: Parameters<typeof enqueue>) =>
          name === "lock-before-delivery"
            ? Effect.suspend(() => {
                lockOnce();
                return enqueue.apply(mailbox, input);
              })
            : enqueue.apply(mailbox, input).pipe(Effect.tap(() => Effect.sync(lockOnce))),
      });
      if (name === "end-date-before-attach") endAt(routine.id, 4_000);
      makeDue("projection_routine_triggers", routine.id);
      agents.armRoutines();
      if (endsBeforeAttach) {
        const run = () => agents.listRoutineRuns({ agentId: agent.id, routineId: routine.id })[0];
        await waitFor("the run to end", () => run()?.status === "cancelled", 30_000);
        await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Next message." }));
        await waitFor("the next message", () => turns("Next message.") === 1 && idle(), 30_000);
        assert.equal(turns(INSTRUCTION), 0, "The ended routine did not run.");
        assert.equal(run()?.status, "cancelled");
      } else await oneRunSucceeds(routine.id);
      assert.equal(pending, false, "The lock was held.");
      assert.equal(readFileSync(checks, "utf8"), "checked\n", "The check script ran one time.");
      assert.deepEqual(errors, []);
    }

    if (name === "lock-at-end-date") {
      const routine = createRoutine();
      endAt(routine.id, -1_000);
      const notices = () =>
        Number(
          database.connection
            .prepare("SELECT COUNT(*) AS n FROM projection_thread_messages WHERE message_id LIKE ?")
            .get(`routine-end:${routine.id}:%`)?.n,
        );
      lock(SHORT_LOCK_MS);
      agents.armRoutines();
      await waitFor("the end notice", () => notices() === 1, 30_000);
      assert.ok(agents.listRoutines(agent.id).find((item) => item.id === routine.id)?.ended);
      assert.deepEqual(errors, []);
    }

    if (name === "other-error") {
      const routine = createRoutine();
      database.connection.exec(
        "CREATE TRIGGER refuse_runs BEFORE INSERT ON projection_routine_runs BEGIN SELECT RAISE(ABORT, 'other failure'); END",
      );
      makeDue("projection_routine_triggers", routine.id);
      agents.armRoutines();
      await waitFor("the error", () => errors.length > 0, 5_000);
      assert.deepEqual(errors[0], {
        code: "routine_scheduler_failed",
        message: "other failure",
        agentId: agent.id,
      });
    }

    if (name === "channel-short-lock" || name === "channel-lock-at-request") {
      const channelId = randomUUID();
      const author = { id: "local", name: "Alex" };
      await runCauseEffect(
        agents.channels.command(
          {
            type: "save",
            channelId,
            operationId: randomUUID(),
            draft: {
              name: "Orders",
              title: "",
              instructions: "Complete the requested steps.",
              leadAgentId: agent.id,
              members: [{ agentId: agent.id }],
            },
          },
          author,
        ),
      );
      const routine = agents.createChannelRoutine({
        channelId,
        name: "Channel check",
        instruction: INSTRUCTION,
        active: true,
        timezone: "UTC",
        schedule,
      });
      makeDue("projection_channel_routine_triggers", routine.id);
      if (name === "channel-short-lock") lock(SHORT_LOCK_MS);
      else {
        const command = agents.channels.command;
        let pending = true;
        Object.defineProperty(agents.channels, "command", {
          value: (...input: Parameters<typeof command>) =>
            Effect.suspend(() => {
              if (pending) {
                pending = false;
                lock(SHORT_LOCK_MS);
              }
              return command.apply(agents.channels, input);
            }),
        });
      }
      agents.armRoutines();
      const runs = () => agents.listChannelRoutineRuns({ channelId, routineId: routine.id });
      const requests = () =>
        agents.channels.store.get(channelId) &&
        Number(
          database.connection
            .prepare(
              "SELECT COUNT(*) AS n FROM projection_channel_messages WHERE channel_id = ? AND message_json LIKE ?",
            )
            .get(channelId, `%${INSTRUCTION}%`)?.n,
        );
      await waitFor("the channel run", () => runs().some((run) => run.status !== "queued") && requests() === 1, 45_000);
      assert.equal(runs().length, 1);
      assert.notEqual(runs()[0]?.status, "failed");
      assert.deepEqual(errors, []);
    }

    if (name === "chat-send") {
      const text = "Send this message.";
      const send = () => runCauseEffect(agents.sendMessage({ agentId: agent.id, text }));
      lock(SHORT_LOCK_MS);
      const failure = await send().then(
        () => null,
        (error: unknown) => error,
      );
      assert.equal(userErrorMessage(failure, "fallback"), PLAIN_TEXT);
      const overIpc = "Error invoking remote method 'agent:send': Error: database is locked";
      assert.equal(userErrorMessage(overIpc, "fallback"), PLAIN_TEXT);
      for (const provider of [
        "RequestError: Internal error: database is locked",
        "failed to read thread: error returned from database: (code: 5) database is locked",
      ])
        assert.notEqual(userErrorMessage(provider, "fallback"), PLAIN_TEXT);
      await waitFor("the lock to end", () => other === null, 10_000);
      await send();
      await waitFor("the sent message", () => turns(text) === 1 && idle(), 30_000);
    }
    process.stdout.write(`${JSON.stringify({ scenario: name, errors })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ scenario: name, errors })}\n`);
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  } finally {
    unlock();
    await runCauseEffect(agents.stop()).catch(() => {});
    database.close();
    await rm(root, { recursive: true, force: true });
  }
  process.exit();
}

function fakeCodexSource(fakeLog: string): string {
  return `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.170.0\\n");
  process.exit(0);
}
const LOG = ${JSON.stringify(fakeLog)};
const config = { config: { mcp_servers: {} }, layers: [] };
let buffer = "";
let threads = 0;
let turns = 0;
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const log = (entry) => appendFileSync(LOG, JSON.stringify(entry) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const inputText = (input) => (Array.isArray(input) ? input.map((item) => item.text || "").join("\\n") : "");
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-6-luna", displayName: "GPT-6 Luna" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: process.pid + "-thread-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/archive": return write({ id: message.id, result: {} });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = process.pid + "-turn-" + (++turns);
      log({ method: "turn/start", turnId, text: inputText(params.input) });
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      const item = { type: "agentMessage", id: "message-" + turnId, text: "Report: all good.", phase: "final_answer" };
      write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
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
      if (message.method && message.id !== undefined) answer(message);
    }
    newline = buffer.indexOf("\\n");
  }
});
`;
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs: number): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (performance.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 50));
  }
}
