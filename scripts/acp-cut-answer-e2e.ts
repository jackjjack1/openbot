import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { idleAgentBrowser, installFakeAgent, readJsonl, xorCipher } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/acp-cut-answer-e2e");
const SECOND_MESSAGE = "Second question.";
const PARTIAL = "Here is the first part";
const PARALLEL_CASES = 6;
const CONTINUES = "The agent stopped before it finished its answer. The agent continues.";
const CUT_OFF =
  "The agent stopped before it finished its answer, so the answer is not complete. Send the message again.";
const SEND_AGAIN = "OpenCode stopped before it answered. Send the message again.";

interface CaseOptions {
  message: string;
  env?: Record<string, string>;
  agents?: number;
  others?: string;
  kind?: "chat" | "routine" | "teammate" | "channel";
  custom?: boolean;
  devin?: boolean;
  stop?: boolean;
  noRestart?: boolean;
  before?: readonly string[];
  otherProvider?: boolean;
  refresh?: boolean;
  quit?: boolean;
  queued?: boolean;
  staysAlive?: boolean;
}

interface CaseResult {
  statuses: string[];
  deliveryErrors: (string | null)[];
  errors: string[];
  prompts: number;
  continuations: number;
  continuationKnowsQuestion: boolean;
  notices: number;
  partialShown: number;
  streaming: number;
  secondPrompts: number;
  secondStatus: string | null;
  routineRun?: { status: string; error: string | null };
  channel?: { task: string; assignments: string[] };
  next: string;
}

const CASES: Record<string, CaseOptions> = {
  partial: { message: "CUT-PARTIAL please" },
  tools: { message: "CUT-TOOLS please" },
  "tools-held-errors": { message: "CUT-TOOLS please", env: { FAKE_EXIT: "held-errors" } },
  twice: { message: "CUT-PARTIAL please", env: { FAKE_CUTS: "2" } },
  four: { message: "CUT-PARTIAL please", env: { FAKE_TOGETHER: "4" }, agents: 4 },
  "held-errors": { message: "CUT-PARTIAL please", env: { FAKE_EXIT: "held-errors" } },
  "closed-output": { message: "CUT-PARTIAL please", staysAlive: true },
  stop: { message: "CUT-PARTIAL please", staysAlive: true, stop: true },
  queued: { message: "CUT-PARTIAL please", queued: true },
  "unread-steer": { message: "CUT-PARTIAL please", queued: true, env: { FAKE_STEER: "unread" } },
  "read-steer": { message: "CUT-PARTIAL please", queued: true, env: { FAKE_STEER: "read" } },
  "prompt-steer": {
    message: "CUT-PARTIAL please",
    queued: true,
    devin: true,
    env: { FAKE_STEER: "prompt", FAKE_MODEL: "swe-fake" },
  },
  "no-restart": { message: "CUT-PARTIAL please", noRestart: true, env: { FAKE_RESTART: "refuse" } },
  "no-restart-other-ready": {
    message: "CUT-PARTIAL please",
    noRestart: true,
    otherProvider: true,
    env: { FAKE_RESTART: "refuse" },
  },
  "refresh-in-restart": { message: "CUT-PARTIAL please", refresh: true },
  "quit-in-restart": { message: "CUT-PARTIAL please", quit: true, env: { FAKE_RESTART: "hang" } },
  "no-restart-tools": { message: "CUT-TOOLS please", noRestart: true, env: { FAKE_RESTART: "refuse" } },
  "gives-up": {
    message: "CUT-PARTIAL please",
    noRestart: true,
    env: { FAKE_CUTS: "99" },
    before: ["CUT-TOOLS one", "CUT-TOOLS two", "CUT-TOOLS three"],
  },
  "stop-in-restart": { message: "CUT-PARTIAL please", noRestart: true, stop: true, env: { FAKE_RESTART: "hang" } },
  relay: { message: "CUT-PARTIAL please", custom: true },
  "custom-together": {
    message: "CUT-PARTIAL please",
    agents: 4,
    env: { FAKE_CUTS: "9", FAKE_CONTINUES: "1" },
    custom: true,
  },
  "custom-siblings": { message: "CUT-PARTIAL please", agents: 3, others: "HOLD-PARTIAL please", custom: true },
  "custom-silent-siblings": { message: "CUT-PARTIAL please", agents: 3, others: "HOLD-SILENT please", custom: true },
  custom: { message: "CUT-PARTIAL please", env: { FAKE_NO_LOAD: "1" }, custom: true },
  routine: { message: "CUT-PARTIAL please", kind: "routine" },
  "routine-tools": { message: "CUT-TOOLS please", kind: "routine" },
  teammate: { message: "CUT-PARTIAL please", kind: "teammate" },
  "teammate-tools": { message: "CUT-TOOLS please", kind: "teammate" },
  channel: { message: "CUT-PARTIAL please", kind: "channel" },
  "channel-tools": { message: "CUT-TOOLS please", kind: "channel" },
};

async function runCase(name: string, options: CaseOptions): Promise<CaseResult> {
  const root = await mkdtemp(join(tmpdir(), `openbot-acp-cut-${name}-`));
  const log = join(root, "requests.jsonl");
  const executable = join(root, options.devin ? "devin" : "opencode");
  process.env.HOME = root;
  if (options.devin) process.env.OPENBOT_DEVIN_PATH = executable;
  else if (!options.custom) process.env.OPENBOT_OPENCODE_PATH = executable;
  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { CustomAgentStore } = await import("../src/main/custom-agent-store");
  const { runCauseEffect } = await import("../src/backend/effect-boundary");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");
  const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");
  await installFakeAgent(executable, "acp-cut-answer", { FAKE_LOG: log, ...options.env });
  if (options.otherProvider) {
    const devin = join(root, "devin");
    process.env.OPENBOT_DEVIN_PATH = devin;
    await installFakeAgent(devin, "acp-cut-answer", { FAKE_LOG: join(root, "other.jsonl"), FAKE_MODEL: "swe-fake" });
  }
  if (options.staysAlive) {
    const program = join(root, "program");
    await rename(executable, program);
    await writeFile(
      executable,
      `#!/bin/sh\n[ "$1" = "--version" ] && exec "${program}" "$@"\nexec 3<&0\n"${program}" "$@" <&3 &\nexec 1>&-\nwait\nexec sleep 30\n`,
      { mode: 0o755 },
    );
  }
  const provider = options.custom ? "acp" : options.devin ? "devin" : "opencode";
  const customAgents = new CustomAgentStore({ path: join(root, "custom-agents.json"), cipher: xorCipher });
  await runCauseEffect(customAgents.load());
  if (options.custom)
    await runCauseEffect(
      customAgents.save({ id: "relay", name: "Relay", command: executable, args: [], env: [], usagePrompt: null }),
    );
  const userData = join(root, "user-data");
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, join(root, "home"), database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser: idleAgentBrowser,
    preferredProvider: provider,
    offProviders: AGENT_PROVIDERS.filter((id) => id !== provider && !(options.otherProvider && id === "devin")),
    busyMessageMode: () => (options.env?.FAKE_STEER ? "steer" : "queue"),
    credentials: { ...NO_PROVIDER_CREDENTIALS, customAgents: () => customAgents.configs() },
  });
  const errors: string[] = [];
  const errorCodes: string[] = [];
  agents.on("event", (event) => {
    if (event.type !== "error") return;
    errorCodes.push(event.code);
    if (event.agentId) errors.push(event.message);
  });
  const waitFor = async <T>(label: string, read: () => T | null | undefined | false | Promise<T | false>) => {
    const deadline = Date.now() + 40_000;
    for (;;) {
      const value = await read();
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`${name}: timed out waiting for ${label}.`);
      await new Promise((done) => setTimeout(done, 50));
    }
  };
  const records = () => readJsonl<{ event: string; text?: string }>(log).catch(() => []);
  const idle = (agentId: string) =>
    mailbox
      .listQueue(agentId)
      .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
  try {
    await runCauseEffect(agents.initialize());
    const ids: string[] = [];
    const count = options.kind === "teammate" || options.kind === "channel" ? 2 : (options.agents ?? 1);
    for (let index = 0; index < count; index += 1) {
      const agent = await runCauseEffect(
        agents.createAgent({
          name: `Agent ${index + 1}`,
          description: "Checks a cut answer.",
          avatarSeed: `cut-${index}`,
          avatarHue: null,
          initialMessage: "Hello.",
        }),
      );
      ids.push(agent.id);
    }
    await waitFor("the first turns", () => ids.every(idle));
    const [first = "", second = ""] = ids;
    const before = (await records()).filter((record) => record.event === "prompt").length;
    let routineId: string | null = null;
    let channelId: string | null = null;
    let target = first;
    if (options.kind === "routine") {
      const routine = agents.createRoutine({
        agentId: first,
        name: "Report",
        instruction: options.message,
        active: true,
        timezone: "UTC",
        schedule: { kind: "daily", time: "09:00" },
        missedPolicy: "run-once",
      });
      routineId = routine.id;
      database.connection
        .prepare("UPDATE projection_routine_triggers SET next_run_at = ? WHERE routine_id = ?")
        .run(new Date(Date.now() - 1_000).toISOString(), routine.id);
      agents.armRoutines();
    } else if (options.kind === "teammate") {
      target = second;
      await runCauseEffect(
        mailbox.enqueue({
          sender: { kind: "agent", agentId: first },
          recipientAgentIds: [second],
          text: options.message,
          replyToMessageId: null,
          expectsReply: true,
        }),
      );
      await runCauseEffect(agents.sendMessage({ agentId: second, text: "Wake up." }));
    } else if (options.kind === "channel") {
      channelId = randomUUID();
      const person = { id: "person", name: "Person" };
      await runCauseEffect(
        agents.channels.command(
          {
            type: "save",
            operationId: randomUUID(),
            channelId,
            draft: {
              name: "Launch",
              title: "Prepare the launch",
              instructions: "",
              members: ids.map((agentId) => ({ agentId })),
              leadAgentId: first,
            },
          },
          person,
        ),
      );
      await runCauseEffect(
        agents.channels.command(
          {
            type: "send",
            operationId: randomUUID(),
            channelId,
            text: options.message,
            recipientAgentId: second,
            replyToMessageId: null,
            attachmentDraftIds: [],
          },
          person,
        ),
      );
    } else {
      for (const text of options.before ?? []) {
        await runCauseEffect(agents.sendMessage({ agentId: first, text }));
        await waitFor("an earlier message", () => idle(first));
        await new Promise((done) => setTimeout(done, 1_500));
      }
      const { others } = options;
      if (others) {
        await Promise.all(ids.slice(1).map((agentId) => runCauseEffect(agents.sendMessage({ agentId, text: others }))));
        await waitFor("the other turns", async () => (await records()).length >= before + ids.length - 1);
        await new Promise((done) => setTimeout(done, 300));
      }
      await Promise.all(
        (others ? [first] : ids).map((agentId) =>
          runCauseEffect(agents.sendMessage({ agentId, text: options.message })),
        ),
      );
      if (options.queued) {
        await waitFor("the cut turn to start", async () => (await records()).length > before);
        await runCauseEffect(agents.sendMessage({ agentId: first, text: SECOND_MESSAGE }));
      }
    }
    await waitFor("the cut", async () => (await records()).some((record) => record.event === "cut"));
    if (options.stop) {
      await new Promise((done) => setTimeout(done, options.noRestart ? 2_500 : 300));
      const turnId = mailbox.listQueue(first).deliveries.find((delivery) => delivery.status === "running")?.turnId;
      assert.ok(turnId, "The cut turn waits for the exit.");
      await runCauseEffect(agents.interrupt(first, turnId));
    }
    if (options.refresh) {
      await waitFor("the exit report", () => errorCodes.includes("opencode_exited"));
      await runCauseEffect(agents.refreshProvider("opencode"));
    }
    if (options.quit) {
      await new Promise((done) => setTimeout(done, 2_500));
      await runCauseEffect(agents.stop());
      const { deliveries } = mailbox.listQueue(first);
      const cut = deliveries.filter((delivery) => delivery.text.includes("CUT-"));
      return {
        statuses: cut.map((delivery) => delivery.status),
        deliveryErrors: cut.map((delivery) => delivery.error ?? null),
        errors: [...errors],
        prompts: (await records()).filter((record) => record.event === "prompt").length - before,
        continuations: 0,
        continuationKnowsQuestion: true,
        notices: 0,
        partialShown: 1,
        streaming: 0,
        secondPrompts: 0,
        secondStatus: null,
        next: "",
      };
    }
    const settled = () => {
      if (channelId)
        return agents.channels.store
          .assignments(channelId)
          .every((assignment) => !["queued", "starting", "running"].includes(assignment.state));
      if (routineId)
        return agents
          .listRoutineRuns({ agentId: first, routineId })
          .every((run) => !["queued", "running"].includes(run.status));
      return ids.every(idle);
    };
    await new Promise((done) => setTimeout(done, 3_500));
    await waitFor("the cut turn to settle", settled);
    const queue = ids.flatMap((agentId) => mailbox.listQueue(agentId).deliveries);
    const cutDeliveries = queue.filter((delivery) => /CUT-|HOLD-/u.test(delivery.text));
    const run = routineId ? agents.listRoutineRuns({ agentId: first, routineId })[0] : undefined;
    const prompts = (await records()).filter((record) => record.event === "prompt").slice(before);
    const continuations = prompts.filter((record) =>
      record.text?.includes("Your last turn stopped before you finished"),
    );
    let notices = 0;
    let partialShown = 0;
    let streaming = 0;
    for (const agentId of ids) {
      const snapshot = await runCauseEffect(agents.readConversation(agentId));
      notices += snapshot.messages.filter((message) => message.text === CONTINUES).length;
      partialShown += snapshot.messages.filter((message) => message.text === PARTIAL).length;
      streaming += snapshot.messages.filter((message) => message.status === "streaming").length;
    }
    const result: CaseResult = {
      statuses: cutDeliveries.map((delivery) => delivery.status),
      deliveryErrors: cutDeliveries.map((delivery) => delivery.error ?? null),
      errors: [...errors],
      prompts: prompts.length,
      continuations: continuations.length,
      continuationKnowsQuestion: continuations.every((record) => record.text?.includes("CUT-PARTIAL")),
      notices,
      partialShown,
      streaming,
      secondPrompts: prompts.filter((record) => record.text?.includes(SECOND_MESSAGE)).length,
      secondStatus: queue.find((delivery) => delivery.text === SECOND_MESSAGE)?.status ?? null,
      ...(run ? { routineRun: { status: run.status, error: run.error ?? null } } : {}),
      ...(channelId
        ? {
            channel: {
              task: agents.channels.store.tasks(channelId)[0]?.state ?? "none",
              assignments: agents.channels.store.assignments(channelId).map((assignment) => assignment.state),
            },
          }
        : {}),
      next: "",
    };
    if (options.noRestart) return result;
    await runCauseEffect(agents.sendMessage({ agentId: target, text: "Next question." }));
    await waitFor("the next message", () => idle(target));
    result.next =
      mailbox.listQueue(target).deliveries.find((delivery) => delivery.text === "Next question.")?.status ?? "none";
    return result;
  } finally {
    await runCauseEffect(agents.stop());
    database.close();
    await rm(root, { recursive: true, force: true });
  }
}

const only = process.argv.find((argument) => argument.startsWith("--case="))?.slice("--case=".length);
if (only) {
  const options = CASES[only];
  assert.ok(options, `Unknown case ${only}.`);
  const result = await runCase(only, options);
  process.stdout.write(`\nCASE ${JSON.stringify(result)}\n`);
  process.exit(0);
}

const continued = { statuses: ["completed"], errors: [], prompts: 2, continuations: 1, notices: 1, partialShown: 1 };
const refused = { statuses: ["failed"], errors: [SEND_AGAIN], prompts: 1, continuations: 0, notices: 0 };
const failedRun = { errors: [], prompts: 1, continuations: 0, notices: 0 };
const EXPECTED: Record<string, Partial<CaseResult>> = {
  partial: { ...continued, next: "completed" },
  tools: { ...refused, partialShown: 0, next: "completed" },
  "tools-held-errors": { ...refused, partialShown: 0, next: "completed" },
  twice: { ...refused, prompts: 2, continuations: 1, notices: 1, next: "completed" },
  four: {
    statuses: ["completed", "completed", "completed", "completed"],
    errors: [],
    prompts: 8,
    continuations: 4,
    notices: 4,
    partialShown: 4,
  },
  "held-errors": { ...continued, next: "completed" },
  "closed-output": { ...refused, partialShown: 1 },
  stop: { statuses: ["interrupted"], errors: [], prompts: 1, continuations: 0, notices: 0, partialShown: 1 },
  queued: { statuses: ["failed"], errors: [CUT_OFF], prompts: 2, continuations: 0, notices: 0, next: "completed" },
  "unread-steer": { statuses: ["failed"], continuations: 0, notices: 0, secondPrompts: 1, secondStatus: "completed" },
  "read-steer": { statuses: ["completed"], errors: [], continuations: 1, notices: 1, secondPrompts: 0 },
  "prompt-steer": { statuses: ["failed"], continuations: 0, notices: 0, secondPrompts: 1, secondStatus: "failed" },
  "no-restart": { statuses: ["failed"], errors: [CUT_OFF], prompts: 1, continuations: 0, notices: 0, partialShown: 1 },
  "no-restart-other-ready": {
    statuses: ["failed"],
    errors: [CUT_OFF],
    prompts: 1,
    continuations: 0,
    notices: 0,
    partialShown: 1,
  },
  "refresh-in-restart": { ...continued, next: "completed" },
  "quit-in-restart": { statuses: ["running"], errors: [], prompts: 1, continuations: 0, notices: 0 },
  "no-restart-tools": { ...refused, partialShown: 0 },
  "gives-up": {
    statuses: ["failed", "failed", "failed", "failed"],
    errors: [SEND_AGAIN, SEND_AGAIN, SEND_AGAIN, CUT_OFF],
    prompts: 4,
    continuations: 0,
    partialShown: 1,
  },
  "stop-in-restart": { statuses: ["interrupted"], errors: [], prompts: 1, continuations: 0, notices: 0 },
  relay: { ...continued, next: "completed" },
  "custom-together": {
    statuses: ["completed", "completed", "completed", "completed"],
    errors: [],
    continuations: 4,
    notices: 4,
    partialShown: 4,
    next: "completed",
  },
  "custom-siblings": {
    statuses: ["completed", "completed", "completed"],
    errors: [],
    continuations: 3,
    notices: 3,
    partialShown: 3,
    next: "completed",
  },
  "custom-silent-siblings": {
    statuses: ["completed", "failed", "failed"],
    errors: [
      "Relay stopped before it answered. Send the message again.",
      "Relay stopped before it answered. Send the message again.",
    ],
    continuations: 1,
    notices: 1,
    partialShown: 1,
    next: "completed",
  },
  custom: { ...continued, continuationKnowsQuestion: true, next: "completed" },
  routine: failedRun,
  "routine-tools": failedRun,
  teammate: { ...refused, prompts: 3, next: "completed" },
  "teammate-tools": { ...refused, prompts: 3, next: "completed" },
  channel: { ...refused, statuses: [], channel: { task: "failed", assignments: ["failed"] }, next: "completed" },
  "channel-tools": {
    ...refused,
    statuses: [],
    channel: { task: "failed", assignments: ["failed"] },
    next: "completed",
  },
};
const results: Record<string, CaseResult | string> = {};
const failures: string[] = [];
const names = Object.keys(CASES);
await Promise.all(
  Array.from({ length: PARALLEL_CASES }, async () => {
    for (let name = names.shift(); name !== undefined; name = names.shift()) {
      const output = await promisify(execFile)(process.execPath, [import.meta.filename, `--case=${name}`], {
        timeout: 110_000,
        maxBuffer: 16 * 1024 * 1024,
      }).then(
        ({ stdout }) => stdout,
        (error: Error & { stderr?: string }) => `${error.message.slice(0, 200)} ${error.stderr?.slice(-600) ?? ""}`,
      );
      const line = output.split("\n").find((candidate) => candidate.startsWith("CASE "));
      results[name] = line ? JSON.parse(line.slice("CASE ".length)) : output.slice(-900);
    }
  }),
);
for (const [name, expected] of Object.entries(EXPECTED)) {
  const result = results[name];
  try {
    assert.ok(typeof result === "object", String(result));
    assert.deepEqual({ ...result, ...expected }, result);
    assert.equal(result.streaming, 0);
    if (result.routineRun) assert.equal(result.routineRun.status, "failed");
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const report = { passed: failures.length === 0, cases: Object.keys(EXPECTED).length, failures, results };
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ ...report, results: undefined }, null, 2)}\n`);
if (!report.passed) process.exitCode = 1;
