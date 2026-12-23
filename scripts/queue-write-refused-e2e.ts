import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { FailureSignal } from "../src/backend/agent/failure-signal";
import {
  idleAgentBrowser as browser,
  installFakeAgent,
  readJsonl,
  waitForProvider,
  writeProviderReport,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/queue-write-refused-e2e");
const LOOP_LIMIT = 500;
const NOTIFYING_CODE = "delivery_start_failed";
const SILENT_REPORT_LIMIT = 3;
const RETRY_WAIT_MS = 40_000;
const STOP_LIMIT_MS = 15_000;
const root = await mkdtemp(join(tmpdir(), "openbot-queue-write-refused-"));
const home = join(root, "home");

process.env.HOME = home;
process.env.XDG_CONFIG_HOME = join(home, ".config");
process.env.XDG_DATA_HOME = join(home, ".local/share");
process.env.XDG_CACHE_HOME = join(home, ".cache");
process.env.XDG_STATE_HOME = join(home, ".local/state");
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { McpServerStore } = await import("../src/backend/mcp-server-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { StoredStateFailure } = await import("../src/backend/stored-state-effects");

interface LogEntry {
  event: string;
  text?: string;
}

interface CaseResult {
  attemptsBeforeTimer: number;
  loopStoppedByLimit: boolean;
  reports: number;
  statusWhileRefused: string | null;
  statusAtEnd: string | null;
  prompts: number;
  problems: string[];
}

const report: {
  passed: boolean;
  cases: Record<string, CaseResult>;
  stoppedAfterFailedReport: boolean;
  error?: string;
} = { passed: false, cases: {}, stoppedAfterFailedReport: false };

const log = join(root, "agent.jsonl");
const opencode = join(root, "opencode", "bin", "opencode");
await installFakeAgent(opencode, "provider-switch", { FAKE_FLAVOR: "opencode", FAKE_LOG: log });
process.env.OPENBOT_OPENCODE_PATH = opencode;

const userData = join(root, "user-data");
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  requestTimeoutMs: 5_000,
  preferredProvider: "opencode",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "opencode"),
  busyMessageMode: () => "queue",
});
const failures: FailureSignal[] = [];
agents.on("failure", (failure: FailureSignal) => failures.push(failure));

const statusOf = (deliveryId: string) => mailbox.getDelivery(deliveryId)?.delivery.status ?? null;
const isIdle = (agentId: string) =>
  agents
    .listQueue(agentId)
    .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
const promptsWith = async (text: string) =>
  (await readJsonl<LogEntry>(log)).filter((entry) => entry.event === "prompt" && entry.text?.includes(text)).length;

let refused = false;
let attempts = 0;
let attemptsAtLimit: (() => void) | null = null;
const noteAttempt = () => {
  attempts += 1;
  if (attempts >= LOOP_LIMIT) attemptsAtLimit?.();
};

const refuseStartWrites = () =>
  database.connection.exec(`
    CREATE TEMP TRIGGER refuse_start BEFORE UPDATE ON main.projection_deliveries WHEN NEW.status = 'starting'
    BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END
  `);
const acceptStartWrites = () => database.connection.exec("DROP TRIGGER IF EXISTS temp.refuse_start");

const markStarting = mailbox.markStarting;
mailbox.markStarting = (deliveryId) =>
  Effect.suspend(() => {
    if (refused) noteAttempt();
    return markStarting(deliveryId);
  });

let batchReadFails = false;
let nextReportFails = false;
let secretReadFails = false;
let queueReadFailsWithReport = false;
let failedReports = 0;
const listServers = McpServerStore.prototype.list;
McpServerStore.prototype.list = function (this: InstanceType<typeof McpServerStore>) {
  if (!secretReadFails) return listServers.call(this);
  secretReadFails = false;
  failedReports += 1;
  throw new Error("disk I/O error");
};
const userMessagesToStartWith = mailbox.userMessagesToStartWith.bind(mailbox);
mailbox.userMessagesToStartWith = (...input) => {
  if (batchReadFails) {
    noteAttempt();
    secretReadFails = nextReportFails;
    nextReportFails = false;
    if (batchReadFails) throw new Error("disk I/O error");
  }
  return userMessagesToStartWith(...input);
};

let planEndRefused = false;
const nextQueued = mailbox.nextQueued.bind(mailbox);
mailbox.nextQueued = (...input) => {
  if (secretReadFails && queueReadFailsWithReport) throw new Error("disk I/O error");
  const next = nextQueued(...input);
  return next && planEndRefused ? { ...next, planContinuation: { turnIds: ["ended-turn"], queued: true } } : next;
};
const settlePlanContinuations = mailbox.settlePlanContinuations;
mailbox.settlePlanContinuations = (...input) =>
  Effect.suspend(() => {
    if (!planEndRefused) return settlePlanContinuations(...input);
    noteAttempt();
    return Effect.fail(new StoredStateFailure({ cause: new Error("disk I/O error") }));
  });

async function idleAgent(name: string): Promise<string> {
  const opening = `opening message for ${name}`;
  const { id: agentId } = await runCauseEffect(
    agents.createAgent({
      name: `Refused writes ${Object.keys(report.cases).length + 1}`,
      description: "Checks a queue whose start is not saved.",
      avatarSeed: "queue-write-refused",
      avatarHue: null,
      initialMessage: opening,
    }),
  );
  await waitForProvider("the opening message to run", async () => (await promptsWith(opening)) === 1);
  await waitForProvider("the agent to be idle", () => isIdle(agentId));
  return agentId;
}

function failStartAndReport(): void {
  batchReadFails = true;
  nextReportFails = true;
  failedReports = 0;
}

async function checkStopAfterFailedReport(): Promise<void> {
  const agentId = await idleAgent("a stop");
  failStartAndReport();
  queueReadFailsWithReport = true;
  await runCauseEffect(agents.sendMessage({ agentId, text: "refused message before a stop" }));
  await waitForProvider("the failed report", () => failedReports === 1);
  report.stoppedAfterFailedReport = await stopsInTime();
  assert.ok(report.stoppedAfterFailedReport, "The service stops after a failed report.");
}

function stopsInTime(): Promise<boolean> {
  return Promise.race([
    runCauseEffect(agents.stop()).then(() => true),
    new Promise<boolean>((done) => setTimeout(() => done(false), STOP_LIMIT_MS)),
  ]);
}

async function check(name: string, code: string, refuse: () => void, accept: () => void): Promise<void> {
  const agentId = await idleAgent(name);
  const text = `refused message for ${name}`;
  attempts = 0;
  failures.length = 0;
  let loopStoppedByLimit = false;
  attemptsAtLimit = () => {
    loopStoppedByLimit = true;
    accept();
  };
  refuse();
  const timer = new Promise<number>((done) => setTimeout(() => done(attempts), 0));
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId, "The message has a delivery.");
  await waitForProvider("the first start attempt", () => attempts > 0);
  await timer;
  const attemptsBeforeTimer = await new Promise<number>((done) => setTimeout(() => done(attempts), 0));
  const attemptsBeforeSecond = attempts;
  await runCauseEffect(agents.sendMessage({ agentId, text: `second message for ${name}` }));
  await waitForProvider("the second start attempt", () => attempts > attemptsBeforeSecond);
  await new Promise((done) => setTimeout(done, 0));
  const statusWhileRefused = statusOf(deliveryId);
  const reports = failures.filter((failure) => failure.code === code).length;
  accept();
  attemptsAtLimit = null;
  await waitForProvider(
    "the message to finish",
    () => ["completed", "failed"].includes(statusOf(deliveryId) ?? ""),
    RETRY_WAIT_MS,
  );
  await waitForProvider("the agent to be idle", () => isIdle(agentId));
  const result: CaseResult = {
    attemptsBeforeTimer,
    loopStoppedByLimit,
    reports,
    statusWhileRefused,
    statusAtEnd: statusOf(deliveryId),
    prompts: await promptsWith(text),
    problems: [],
  };
  if (loopStoppedByLimit) result.problems.push(`The queue tried ${attemptsBeforeTimer} times with no pause.`);
  const reportLimit = code === NOTIFYING_CODE ? 1 : SILENT_REPORT_LIMIT;
  if (reports < 1 || reports > reportLimit) result.problems.push(`The failure was reported ${reports} times.`);
  if (statusWhileRefused !== "queued") result.problems.push("The message did not stay in the queue.");
  if (result.statusAtEnd !== "completed") result.problems.push("The message did not complete.");
  if (result.prompts !== 1) result.problems.push(`The message ran ${result.prompts} times.`);
  report.cases[name] = result;
}

try {
  await runCauseEffect(agents.initialize());
  await check(
    "refused start write",
    NOTIFYING_CODE,
    () => {
      refused = true;
      refuseStartWrites();
    },
    () => {
      refused = false;
      acceptStartWrites();
    },
  );
  await check(
    "failed step before the start",
    NOTIFYING_CODE,
    () => {
      batchReadFails = true;
    },
    () => {
      batchReadFails = false;
    },
  );
  await check(
    "refused end of a plan continuation",
    "delivery_reconciliation_pending",
    () => {
      planEndRefused = true;
    },
    () => {
      planEndRefused = false;
    },
  );
  await check("failed report of a failed start", NOTIFYING_CODE, failStartAndReport, () => {
    batchReadFails = false;
  });
  assert.equal(failedReports, 1);
  await checkStopAfterFailedReport();
  const problems = Object.entries(report.cases).flatMap(([name, { problems: found }]) =>
    found.map((problem) => `${name}: ${problem}`),
  );
  assert.deepEqual(problems, []);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  if (!report.passed) await stopsInTime().catch(() => false);
  database.close();
  process.stdout.write(await writeProviderReport(OUT, report));
  await rm(root, { recursive: true, force: true });
  process.exit();
}
