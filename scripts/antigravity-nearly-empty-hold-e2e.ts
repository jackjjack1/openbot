import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { THREAD_TITLE_MARKER } from "../src/backend/agent/thread-title";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/antigravity-nearly-empty-hold-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-antigravity-nearly-empty-hold-"));
const home = join(root, "home");
const geminiHome = join(home, ".gemini");
const install = join(root, "antigravity", "1.5.20", "bin");
const fakeAgy = join(install, "antigravity");
const logPath = join(root, "agy.jsonl");
const quotaPath = join(root, "quota.json");
const MAIN = "gemini-main";
const BACKUP = "gemini-flash";
const MINUTE_MS = 60_000;
const NEARLY_EMPTY = 0.003;
const UNTIMED_LIMIT_TEXT =
  "Agent execution error: Individual quota reached. Please upgrade your subscription to increase your limits.";
const LIMIT_TEXT = `${UNTIMED_LIMIT_TEXT} Resets in 1h0m0s`;

process.env.HOME = home;
process.env.GEMINI_HOME = geminiHome;
process.env.OPENBOT_ANTIGRAVITY_PATH = fakeAgy;
mkdirSync(home, { recursive: true });
mkdirSync(install, { recursive: true });
mkdirSync(join(geminiHome, "antigravity-acp"), { recursive: true });
writeFileSync(join(geminiHome, "antigravity-acp", "antigravity-oauth-token"), "{}");

const PARKED_TIMER_MS = 60_000;
const realNow = Date.now.bind(Date);
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
type Timer = ReturnType<typeof setTimeout>;
const parkedTimers = new Map<Timer, { due: number; run: () => void }>();
let clockOffset = 0;
let clockParks = false;

Object.assign(globalThis, {
  setTimeout: (handler: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const timer = realSetTimeout(handler, delay, ...args);
    if (clockParks && delay >= PARKED_TIMER_MS)
      parkedTimers.set(timer, { due: Date.now() + delay, run: () => handler(...args) });
    return timer;
  },
  clearTimeout: (timer: Timer | undefined) => {
    if (timer === undefined) return;
    parkedTimers.delete(timer);
    realClearTimeout(timer);
  },
});
Date.now = () => realNow() + clockOffset;

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_AGY = `#!/usr/bin/env node
const fs = require("node:fs");
const LOG = ${JSON.stringify(logPath)};
const NL = String.fromCharCode(10);
const log = (entry) => fs.appendFileSync(LOG, JSON.stringify(entry) + NL);
if (process.argv[2] === "--version") {
  process.stdout.write("1.5.20" + NL);
  process.exit(0);
}
if (process.argv[2] === "-p") {
  const buckets = JSON.parse(fs.readFileSync(${JSON.stringify(quotaPath)}, "utf8"));
  log({ event: "usage", buckets });
  process.stdout.write(JSON.stringify({ status: "SUCCESS", num_turns: 0, conversation_id: "", command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets }] } } }) + NL);
  process.exit(0);
}
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + NL);
const MODELS = [${JSON.stringify(MAIN)}, ${JSON.stringify(BACKUP)}];
const current = new Map();
const setup = (sessionId) => ({ sessionId, models: { availableModels: MODELS.map((modelId) => ({ modelId, name: modelId })), currentModelId: current.get(sessionId) ?? MODELS[0] } });
const update = (sessionId, value) => write({ method: "session/update", params: { sessionId, update: value } });
let sessions = 0;
function handle(message) {
  const params = message.params ?? {};
  if (message.id === undefined) return;
  switch (message.method) {
    case "initialize":
      return write({ id: message.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } }, authMethods: [{ id: "oauth-personal", name: "Google" }] } });
    case "session/new":
      return write({ id: message.id, result: setup("s-" + process.pid + "-" + ++sessions) });
    case "session/resume":
    case "session/load":
      return write({ id: message.id, result: setup(params.sessionId) });
    case "session/set_model":
      current.set(params.sessionId, params.modelId);
      return write({ id: message.id, result: {} });
    case "session/prompt": {
      const text = params.prompt.map((block) => block.text ?? "").join("");
      const model = current.get(params.sessionId) ?? MODELS[0];
      if (text.includes(${JSON.stringify(THREAD_TITLE_MARKER)})) {
        update(params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: '{"title":"Work"}' } });
        return write({ id: message.id, result: { stopReason: "end_turn" } });
      }
      const failed = model === ${JSON.stringify(MAIN)} && text.includes("QUOTA-");
      log({ event: "prompt", model, failed });
      update(params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: failed ? NL + "\\u26A0 " + (text.includes("QUOTA-UNTIMED") ? ${JSON.stringify(UNTIMED_LIMIT_TEXT)} : ${JSON.stringify(LIMIT_TEXT)}) : "Done." } });
      return write({ id: message.id, result: { stopReason: "end_turn" } });
    }
    default:
      return write({ id: message.id, result: {} });
  }
}
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf(NL)) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (line.trim()) handle(JSON.parse(line));
  }
});
process.stdin.on("end", () => process.exit(0));
setInterval(() => {}, 1000);
`;
writeFileSync(fakeAgy, FAKE_AGY, { mode: 0o755 });

interface LogEntry {
  event: "prompt" | "usage";
  model?: string;
  failed?: boolean;
}

interface Check {
  minutes: number;
  model: string;
  returnNotes: number;
  passed: boolean;
}

interface CaseReport {
  name: string;
  checks: Check[];
  prompts: string[];
}

const report: { cases: CaseReport[]; passed: boolean; error?: string } = { cases: [], passed: false };

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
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

async function settle() {
  for (let pass = 0; pass < 8; pass += 1) await new Promise((done) => realSetTimeout(done, 25));
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = realNow() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (realNow() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => realSetTimeout(done, 25));
  }
}

async function passTime(ms: number) {
  const end = Date.now() + ms;
  for (;;) {
    await settle();
    const due = [...parkedTimers].filter(([, timer]) => timer.due <= end).sort(([, a], [, b]) => a.due - b.due);
    const next = due[0];
    if (!next) break;
    const [handle, timer] = next;
    clockOffset += Math.max(0, timer.due - Date.now());
    parkedTimers.delete(handle);
    realClearTimeout(handle);
    timer.run();
  }
  clockOffset += Math.max(0, end - Date.now());
  await settle();
}

function logEntries(): LogEntry[] {
  if (!existsSync(logPath)) return [];
  return completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .map((line): LogEntry => JSON.parse(line));
}

interface Quota {
  week: number;
  fiveHours?: number;
}

interface LimitedAgent {
  runs(model: string, returnNotes: number): Promise<void>;
  passUntil(minute: number): Promise<void>;
  setQuota(quota: Quota): void;
  restartApp(): Promise<void>;
}

async function limitedAgentCase(
  name: string,
  steps: (agent: LimitedAgent) => Promise<void>,
  { quota = { week: NEARLY_EMPTY }, message = "QUOTA-NOW" }: { quota?: Quota; message?: string } = {},
) {
  const caseReport: CaseReport = { name, checks: [], prompts: [] };
  report.cases.push(caseReport);
  const userData = await mkdtemp(join(root, "user-data-"));
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const startApp = async () => {
    const started = new AgentService({
      store,
      mailbox,
      browser,
      preferredProvider: "antigravity",
      offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "antigravity"),
    });
    await runCauseEffect(started.initialize());
    return started;
  };
  writeFileSync(logPath, "");
  const fiveHourReset = new Date(Date.now() + 50 * MINUTE_MS).toISOString();
  const setQuota = ({ week, fiveHours }: Quota) =>
    writeFileSync(
      quotaPath,
      JSON.stringify([
        { id: "gemini-weekly", window: "weekly", remaining_fraction: week, reset_time: "2099-01-01T00:00:00Z" },
        ...(fiveHours === undefined
          ? []
          : [{ id: "gemini-5h", window: "5h", remaining_fraction: fiveHours, reset_time: fiveHourReset }]),
      ]),
    );
  setQuota(quota);
  let service = await startApp();
  try {
    const { id: agentId } = await runCauseEffect(
      service.createAgent({
        name: "Gemini worker",
        description: "Works on Gemini.",
        avatarSeed: MAIN,
        avatarHue: null,
        provider: "antigravity",
        model: MAIN,
        initialMessage: "Hello.",
      }),
    );
    const idle = () =>
      service
        .listQueue(agentId)
        .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
    await waitFor("the first turn", idle);
    await runCauseEffect(
      service.updateAgent({
        agentId,
        backupModels: { automatic: true, order: [{ provider: "antigravity", model: BACKUP }] },
      }),
    );
    clockParks = true;
    const limitedAt = Date.now();
    const receipt = await runCauseEffect(service.sendMessage({ agentId, text: message }));
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, "The message has a delivery.");
    await waitFor(
      "the message to run on the backup",
      () => mailbox.getDelivery(deliveryId)?.delivery.status === "completed",
    );
    await waitFor("the queue to settle", idle);

    const agent: LimitedAgent = {
      runs: async (model, returnNotes) => {
        const conversation = await runCauseEffect(service.readConversation(agentId));
        const check: Check = {
          minutes: Math.round((Date.now() - limitedAt) / MINUTE_MS),
          model: store.get(agentId)?.model ?? "missing",
          returnNotes: conversation.messages.filter((message) => message.text.startsWith("Usage limit ended.")).length,
          passed: false,
        };
        caseReport.checks.push(check);
        assert.equal(check.model, model, `${name}: the model at minute ${check.minutes}`);
        assert.equal(check.returnNotes, returnNotes, `${name}: the return notes at minute ${check.minutes}`);
        check.passed = true;
      },
      passUntil: (minute) => passTime(limitedAt + minute * MINUTE_MS - Date.now()),
      setQuota,
      restartApp: async () => {
        clockParks = false;
        await runCauseEffect(service.stop());
        parkedTimers.clear();
        clockParks = true;
        service = await startApp();
      },
    };
    await agent.runs(BACKUP, 0);
    await steps(agent);
    caseReport.prompts = logEntries()
      .filter((entry) => entry.event === "prompt")
      .map((entry) => `${entry.model} ${entry.failed ? "refused" : "ok"}`);
  } finally {
    clockParks = false;
    await runCauseEffect(service.stop()).catch(() => {});
    parkedTimers.clear();
    database.close();
  }
}

try {
  await limitedAgentCase("0.3% left holds until the stated reset", async (agent) => {
    await agent.passUntil(16);
    await agent.runs(BACKUP, 0);
    await agent.passUntil(58);
    await agent.runs(BACKUP, 0);
    await agent.passUntil(63);
    await agent.runs(MAIN, 1);
  });
  await limitedAgentCase("quota that comes back early ends the limit", async (agent) => {
    agent.setQuota({ week: 0.6 });
    await agent.passUntil(14);
    await agent.runs(BACKUP, 0);
    await agent.passUntil(16);
    await agent.runs(MAIN, 1);
  });
  await limitedAgentCase("2% left ends the limit", async (agent) => {
    agent.setQuota({ week: 0.02 });
    await agent.passUntil(16);
    await agent.runs(MAIN, 1);
  });
  await limitedAgentCase("an app restart keeps the backup until quota is back", async (agent) => {
    await agent.restartApp();
    await agent.passUntil(10);
    await agent.runs(BACKUP, 0);
    agent.setQuota({ week: 0.6 });
    await agent.passUntil(30);
    await agent.runs(MAIN, 1);
  });
  const spentFiveHours = { week: 0.005, fiveHours: 0 };
  const waitsForFiveHours = async (agent: LimitedAgent) => {
    await agent.passUntil(40);
    await agent.runs(BACKUP, 0);
    agent.setQuota({ week: 0.005, fiveHours: 1 });
    await agent.passUntil(48);
    await agent.runs(BACKUP, 0);
    await agent.passUntil(53);
    await agent.runs(MAIN, 1);
  };
  await limitedAgentCase(
    "after a restart a nearly used week does not extend a 5-hour limit",
    async (agent) => {
      await agent.restartApp();
      await waitsForFiveHours(agent);
    },
    { quota: spentFiveHours },
  );
  await limitedAgentCase("a nearly used week does not extend a limit with no stated reset", waitsForFiveHours, {
    quota: spentFiveHours,
    message: "QUOTA-UNTIMED",
  });
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  rmSync(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
  process.exit(report.passed ? 0 : 1);
}
