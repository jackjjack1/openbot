import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  type AgentEvent,
  type ConversationMessageSender,
  PLAN_CONTINUATION_ITEM_TYPE,
  type WorkflowGraph,
} from "@openbot/contracts/ipc";
import { Deferred, Effect } from "effect";
import { THREAD_TITLE_MARKER } from "../src/backend/agent/thread-title";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { WorkflowsHandle } from "../src/backend/workflows/workflows";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/workflow-run-report-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-workflow-run-report-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, "codex");
const fakeLog = join(root, "codex.jsonl");
const releaseFile = join(root, "release-report");
const CHECK_MARKER = "OpenBot finish check";
const REPORT_MARKER = "Workflow report from OpenBot";

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { WorkflowGitHubStore } = await import("../src/backend/workflows/workflow-github-store");
const { WorkflowRunStore } = await import("../src/backend/workflows/workflow-run-store");
const { WorkflowStore } = await import("../src/backend/workflows/workflow-store");
const { workflowScheduleDueAt } = await import("../src/backend/workflows/workflow-triggers");
const { createWorkflows } = await import("../src/backend/workflows/workflows");

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.160.1\\n");
  process.exit(0);
}
const LOG = ${JSON.stringify(fakeLog)};
const RELEASE = ${JSON.stringify(releaseFile)};
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
const waiting = new Map();
const quiet = new Set();
const held = new Set();
const lastRun = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const log = (entry) => fs.appendFileSync(LOG, JSON.stringify(entry) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const end = ({ threadId, turnId }, text) => {
  if (text !== null) write({ method: "item/completed", params: { threadId, turnId, item: { type: "agentMessage", id: "message-" + turnId, text, phase: "final_answer" } } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const call = (turn, tool, args) =>
  new Promise((done) => {
    const id = "tool-" + turn.turnId + "-" + tool;
    waiting.set(id, (result) => {
      const text = result.contentItems[0].text;
      log({ method: "tool", tool, text, threadId: turn.threadId });
      write({ method: "item/completed", params: { threadId: turn.threadId, turnId: turn.turnId, item: { type: "dynamicToolCall", id: "step-" + id, namespace: "openbot", tool, arguments: args, status: "completed", success: true, contentItems: result.contentItems } } });
      done(JSON.parse(text));
    });
    write({ id, method: "item/tool/call", params: { threadId: turn.threadId, turnId: turn.turnId, callId: "call-" + id, namespace: "openbot", tool, arguments: args } });
  });
const outputOf = (run) => run.steps.map((step) => step.output || step.error || "").filter(Boolean).join(" ");
const work = async (turn, text) => {
  const { threadId } = turn;
  const current = text.split("--- current message ---").at(-1);
  if (current.includes(${JSON.stringify(REPORT_MARKER)})) {
    if (quiet.has(threadId)) {
      await call(turn, "routine_no_update", {});
      return end(turn, null);
    }
    if (held.has(threadId) && !fs.existsSync(RELEASE)) return;
    const [, workflowId, runId] = /workflowId ([^,]+), runId ([^)]+)\\)/.exec(current);
    return end(turn, "Result: " + outputOf(await call(turn, "read_workflow_runs", { workflowId, runId })));
  }
  const start = /RUN (\\S+)/.exec(current);
  if (start) {
    if (current.includes("QUIET")) quiet.add(threadId);
    if (current.includes("HOLD")) held.add(threadId);
    const started = await call(turn, "run_workflow", { workflowId: start[1] });
    lastRun.set(threadId, { workflowId: start[1], runId: started.runId });
    return end(turn, started.status === "done" ? "The workflow is done." : "I started the workflow. It still runs.");
  }
  if (lastRun.has(threadId)) {
    const run = await call(turn, "read_workflow_runs", lastRun.get(threadId));
    return end(turn, "I checked again. The workflow status is " + run.status + ".");
  }
  return end(turn, "Hello.");
};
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
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + process.pid + "-" + (++threads), turns: [] } } });
    case "thread/resume":
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "turn/start": {
      const turn = { threadId: params.threadId, turnId: "turn-" + process.pid + "-" + (++turns) };
      const text = (params.input || []).map((item) => item.text || "").join("\\n");
      write({ id: message.id, result: { turn: { id: turn.turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: turn.threadId, turn: { id: turn.turnId } } });
      if (text.includes(${JSON.stringify(THREAD_TITLE_MARKER)})) return end(turn, '{"title":"Work"}');
      if (text.includes(${JSON.stringify(CHECK_MARKER)})) {
        const verdict = text.includes('- "waiting"') ? "waiting" : "continue";
        log({ method: "check", verdict });
        return end(turn, JSON.stringify(verdict === "waiting" ? { verdict } : { verdict, missing: "Check the workflow run again and give the result." }));
      }
      log({ method: "turn", text, ...turn });
      return void work(turn, text);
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
      else if (!message.method && waiting.has(message.id)) {
        const done = waiting.get(message.id);
        waiting.delete(message.id);
        done(message.result);
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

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

interface LogEntry {
  method: "turn" | "check" | "tool";
  text: string;
  tool?: string;
  verdict?: string;
}

const logged = (): LogEntry[] => {
  try {
    return completeLines(readFileSync(fakeLog, "utf8"))
      .filter(Boolean)
      .map((line): LogEntry => JSON.parse(line));
  } catch {
    return [];
  }
};

async function waitFor<T>(
  label: string,
  read: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

const answers = new Map<string, Deferred.Deferred<string, { message: string }>>();
const answerOf = (prompt: string) => {
  const key = /JOB-\d+/.exec(prompt)?.[0] ?? prompt;
  const found = answers.get(key) ?? Deferred.makeUnsafe<string, { message: string }>();
  answers.set(key, found);
  return found;
};

async function open() {
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  let workflows: WorkflowsHandle | null = null;
  const service = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "codex",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
    finishCheck: true,
    channelRemotePerson: (personId) => personId === "member-1",
    channelPersonAgentLevel: () => "chat",
    workflowTools: () => {
      assert.ok(workflows, "The workflows are open.");
      return workflows;
    },
  });
  const events: AgentEvent[] = [];
  service.on("event", (event) => events.push(event));
  await runCauseEffect(database.initialize());
  const reportKeys: string[] = [];
  workflows = await runCauseEffect(
    createWorkflows({
      store: new WorkflowStore({ database, nextDueAt: workflowScheduleDueAt(() => "UTC") }),
      runs: new WorkflowRunStore({ database }),
      github: new WorkflowGitHubStore({ database }),
      githubApp: () => null,
      delivery: () => null,
      turnAnswer: () => null,
      sendHandoff: unused,
      stopDelivery: () => Effect.void,
      generateText: ({ prompt }) => Deferred.await(answerOf(prompt)),
      notify: () => {},
      connectionOn: () => false,
      post: unused,
      changed: () => {},
      rearm: () => {},
      timezone: () => "UTC",
      reportToStarter: (end) => {
        reportKeys.push(end.reportKey);
        return service.reportWorkflowRun(end);
      },
    }),
  );
  await runCauseEffect(service.initialize());
  return { database, store, mailbox, service, workflows, events, reportKeys };
}

const report: { checks: { name: string; detail?: unknown }[]; passed: boolean; checkedAt?: string; error?: string } = {
  checks: [],
  passed: false,
};
const failures: string[] = [];

async function check(name: string, run: () => Promise<unknown>) {
  try {
    report.checks.push({ name, detail: await run() });
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    failures.push(name);
    process.stdout.write(`FAIL ${name}: ${error instanceof Error ? error.stack : String(error)}\n`);
  }
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
let current = await open();
let jobs = 0;

const ended = (status: string | undefined) =>
  status === "completed" || status === "failed" || status === "interrupted" || status === "cancelled";

async function createAgent(name: string) {
  const agent = await runCauseEffect(
    current.service.createAgent({
      name,
      description: "Starts workflows.",
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await waitFor(`${name}'s first turn`, () =>
    current.service.listQueue(agent.id).deliveries.every((delivery) => ended(delivery.status)),
  );
  return agent;
}

async function createWorkflow(open = true) {
  const job = `JOB-${++jobs}`;
  const graph: WorkflowGraph = {
    nodes: [
      { id: "start", kind: "trigger", at: { x: 0, y: 0 }, fields: { trigger: "manual" } },
      open
        ? { id: "work", kind: "llm", at: { x: 300, y: 0 }, fields: { prompt: `Do ${job}.` } }
        : { id: "work", kind: "output", at: { x: 300, y: 0 }, fields: { target: "notify", message: "Now" } },
    ],
    edges: [{ id: "edge", from: "start", to: "work", type: "text" }],
    strokes: [],
  };
  const { summary } = await runCauseEffect(current.workflows.create({ title: `Workflow ${job}`, graph }));
  return { workflowId: summary.id, title: summary.title, job };
}

const mainThread = (agentId: string) => current.store.list().find((agent) => agent.id === agentId)?.threadId ?? null;
const messagesOf = (agentId: string, threadId = mainThread(agentId)) =>
  current.database.readConversation(agentId, threadId).messages;
const continuationRows = (agentId: string, threadId?: string) =>
  messagesOf(agentId, threadId).filter((message) => message.itemType === PLAN_CONTINUATION_ITEM_TYPE);
const answersOf = (agentId: string, threadId?: string) =>
  messagesOf(agentId, threadId).flatMap((message) => (message.author === "assistant" ? [message.text] : []));
const reportTurns = (title: string) =>
  logged().filter(
    (entry) => entry.method === "turn" && entry.text.includes(REPORT_MARKER) && entry.text.includes(title),
  );
const finish = (job: string, text: string) => Effect.runSync(Deferred.succeed(answerOf(job), text));
const fail = (job: string, message: string) => Effect.runSync(Deferred.fail(answerOf(job), { message }));

const idle = (agentId: string) =>
  waitFor("the agent to be idle", () => {
    const { deliveries } = current.service.listQueue(agentId);
    const started = current.events.filter((event) => event.type === "turn-started").length;
    const completed = current.events.filter((event) => event.type === "turn-completed").length;
    return deliveries.every((delivery) => ended(delivery.status)) && started <= completed;
  });

async function restart() {
  await runCauseEffect(current.workflows.close());
  await runCauseEffect(current.service.stop());
  current.database.close();
  current = await open();
}

async function send(agentId: string, text: string, sender?: ConversationMessageSender) {
  const receipt = await runCauseEffect(current.service.sendMessage({ agentId, text, attachmentDraftIds: [] }, sender));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId);
  await waitFor("the message to end", () => ended(current.mailbox.getDelivery(deliveryId)?.delivery.status));
  await idle(agentId);
}

const runStatus = async (workflowId: string) =>
  (await runCauseEffect(current.workflows.runs({ workflowId, limit: 1 }))).runs[0]?.run.status;

try {
  await check("the chat shows no stop notice while the run works, and the result comes when it ends", async () => {
    const agent = await createAgent("Main");
    const { workflowId, title, job } = await createWorkflow();
    const checks = logged().filter((entry) => entry.method === "check").length;
    await send(agent.id, `RUN ${workflowId}`);
    assert.deepEqual(continuationRows(agent.id), [], "No continuation and no stop notice.");
    assert.equal(logged().filter((entry) => entry.method === "check").length, checks, "No finish check runs.");
    assert.ok(
      logged().some((entry) => entry.tool === "run_workflow" && entry.text.includes("starts a new turn for you")),
    );
    await send(agent.id, "How is it going?");
    assert.deepEqual(continuationRows(agent.id), [], "A status question starts no continuation.");
    assert.equal(
      logged()
        .filter((entry) => entry.method === "check")
        .at(-1)?.verdict,
      "waiting",
    );
    assert.equal(reportTurns(title).length, 0, "No report before the end.");
    finish(job, "42 new leads");
    await waitFor("the result", () => answersOf(agent.id).includes("Result: 42 new leads"));
    await idle(agent.id);
    assert.equal(reportTurns(title).length, 1);
    assert.deepEqual(continuationRows(agent.id), [], "The report starts no continuation.");
    const row = messagesOf(agent.id).find((message) => message.exchange && message.text === title);
    assert.equal(row?.exchange?.expectsReply, false);
    return { answers: answersOf(agent.id) };
  });

  await check("a failed run tells the agent that it failed", async () => {
    const agent = await createAgent("Failed");
    const { workflowId, title, job } = await createWorkflow();
    await send(agent.id, `RUN ${workflowId}`);
    fail(job, "The site did not answer.");
    await waitFor("the failure report", () => answersOf(agent.id).some((text) => text.includes("did not answer")));
    await idle(agent.id);
    const [turn] = reportTurns(title);
    assert.ok(turn?.text.includes("Status: failed"));
    assert.ok(!turn?.text.includes("routine_no_update"), "A failure always gets an answer.");
    return { answers: answersOf(agent.id) };
  });

  await check("a run that ends in the tool call sends no report", async () => {
    const agent = await createAgent("Fast");
    const { workflowId, title } = await createWorkflow(false);
    await send(agent.id, `RUN ${workflowId}`);
    assert.equal(await runStatus(workflowId), "done");
    assert.equal(reportTurns(title).length, 0);
    const [result] = logged()
      .filter((entry) => entry.tool === "run_workflow")
      .slice(-1);
    assert.ok(result && !result.text.includes("starts a new turn"), "The result does not promise a report.");
    return { result: JSON.parse(result.text) };
  });

  await check("the agent can end the report of a done run quietly", async () => {
    const agent = await createAgent("Quiet");
    const { workflowId, title, job } = await createWorkflow();
    await send(agent.id, `RUN ${workflowId} QUIET`);
    const before = answersOf(agent.id).length;
    finish(job, "Nothing new");
    await waitFor("the report turn", () => reportTurns(title).length === 1);
    await idle(agent.id);
    assert.equal(answersOf(agent.id).length, before);
    assert.deepEqual(
      current.events.filter((event) => event.type === "error" && event.agentId === agent.id),
      [],
    );
    return { answers: before };
  });

  await check("a run started in a side thread reports in that thread only", async () => {
    const agent = await createAgent("Side");
    const { workflowId, job } = await createWorkflow();
    const task = await runCauseEffect(
      current.service.startTask({ agentId: agent.id, text: `RUN ${workflowId}`, attachmentDraftIds: [] }),
    );
    await waitFor("the thread's answer", () =>
      answersOf(agent.id, task.threadId).some((text) => text.includes("still runs")),
    );
    await idle(agent.id);
    assert.deepEqual(continuationRows(agent.id, task.threadId), []);
    finish(job, "Side result");
    await waitFor("the thread's result", () => answersOf(agent.id, task.threadId).includes("Result: Side result"));
    await idle(agent.id);
    assert.ok(!answersOf(agent.id).some((text) => text.includes("Side result")), "The main chat stays as it was.");
    return { answers: answersOf(agent.id, task.threadId) };
  });

  await check("the report of a run that a member asked for keeps the member as its requester", async () => {
    const agent = await createAgent("Member");
    const { workflowId, title, job } = await createWorkflow();
    await send(agent.id, `RUN ${workflowId}`, { id: "member-1", name: "Member" });
    finish(job, "Member result");
    const row = await waitFor("the report", () =>
      messagesOf(agent.id).find((message) => message.exchange && message.text === title),
    );
    await idle(agent.id);
    const requesterIds = current.mailbox.requesterIds(row.exchange?.messageId ?? "");
    assert.deepEqual(requesterIds, ["member-1"]);
    assert.ok(answersOf(agent.id).includes("Result: Member result"));
    return { requesterIds };
  });

  await check("a run that a person starts sends no report, also with a key made to look like an agent's", async () => {
    const agent = await createAgent("Person");
    const { workflowId, title, job } = await createWorkflow();
    const starter = { agentId: agent.id, taskId: null, turnId: "turn-1", requesterIds: [] };
    await runCauseEffect(
      current.workflows.startRun({ workflowId, requestId: `agent:${JSON.stringify({ requestId: "1", starter })}` }),
    );
    finish(job, "Person result");
    await waitFor("the run to end", async () => (await runStatus(workflowId)) === "done");
    await idle(agent.id);
    assert.equal(reportTurns(title).length, 0);
    assert.ok(!current.mailbox.listQueue(agent.id).deliveries.some((delivery) => delivery.text === title));
    return { status: await runStatus(workflowId) };
  });

  await check("a run that is open during a restart reports one time, also when its end was not saved", async () => {
    const agent = await createAgent("Restart");
    const { workflowId, title } = await createWorkflow();
    await send(agent.id, `RUN ${workflowId}`);
    await restart();
    await runCauseEffect(current.workflows.sweep());
    await waitFor("the report after the restart", () => reportTurns(title).length === 1);
    await idle(agent.id);
    assert.equal(await runStatus(workflowId), "failed");
    current.database.connection
      .prepare("UPDATE workflow_runs SET status = 'running', ended_at = NULL WHERE workflow_id = ?")
      .run(workflowId);
    await runCauseEffect(current.workflows.sweep());
    await idle(agent.id);
    assert.equal(await runStatus(workflowId), "failed");
    assert.equal(current.reportKeys.length, 2, "The end was handled two times.");
    assert.equal(new Set(current.reportKeys).size, 1);
    assert.equal(reportTurns(title).length, 1, "The agent got one report.");
    return { reportKeys: current.reportKeys, answers: answersOf(agent.id) };
  });

  await check("a report whose turn a restart cuts off runs again and gives the result", async () => {
    const agent = await createAgent("Cut");
    const { workflowId, title, job } = await createWorkflow();
    await send(agent.id, `RUN ${workflowId} HOLD`);
    finish(job, "Late result");
    await waitFor("the held report turn", () => reportTurns(title).length === 1);
    writeFileSync(releaseFile, "");
    await restart();
    await waitFor("the result after the restart", () => answersOf(agent.id).includes("Result: Late result"));
    await idle(agent.id);
    assert.equal(reportTurns(title).length, 2);
    const rows = messagesOf(agent.id).filter((message) => message.exchange && message.text === title);
    assert.equal(rows.length, 1, "The chat shows one report row.");
    return { answers: answersOf(agent.id) };
  });
  report.passed = failures.length === 0;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(current.workflows.close()).catch(() => {});
  await runCauseEffect(current.service.stop()).catch(() => {});
  current.database.close();
  report.checkedAt = new Date().toISOString();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ ...report, failures }, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  if (report.error) process.stdout.write(`${report.error}\n`);
  process.exitCode = report.passed ? 0 : 1;
}
