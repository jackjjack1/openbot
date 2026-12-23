import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AGENT_PROVIDERS, decodeUsageTokens, type UsageTokens } from "@openbot/contracts/ipc";
import { THREAD_TITLE_MARKER } from "../src/backend/agent/thread-title";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-subagent-usage-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-codex-subagent-usage-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, "codex");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_CODEX = `#!/usr/bin/env node
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.179.0\\n");
  process.exit(0);
}
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
const usage = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const breakdown = (input, cached, written, output) => ({ totalTokens: input + output, inputTokens: input, cachedInputTokens: cached, cacheWriteInputTokens: written, outputTokens: output, reasoningOutputTokens: 0 });
const request = (threadId, turnId, prompt, repeat = 1) => {
  const total = usage.get(threadId) ?? { input: 0, cached: 0, written: 0, output: 0, prompt: 0 };
  const cached = Math.min(total.prompt, prompt);
  const written = Math.floor((prompt - cached) / 2);
  Object.assign(total, { input: total.input + prompt, cached: total.cached + cached, written: total.written + written, output: total.output + 100, prompt });
  usage.set(threadId, total);
  const tokenUsage = { total: breakdown(total.input, total.cached, total.written, total.output), last: breakdown(prompt, cached, written, 100), modelContextWindow: 1000000 };
  for (let index = 0; index < repeat; index++) write({ method: "thread/tokenUsage/updated", params: { threadId, turnId, tokenUsage } });
};
const runSubagents = (threadId, turnId) => {
  const parent = (method, item) => write({ method, params: { threadId, turnId, item } });
  request(threadId, turnId, 12000);
  const spawn = { type: "collabAgentToolCall", id: "spawn-1", tool: "spawnAgent", status: "inProgress", senderThreadId: threadId, receiverThreadIds: [], prompt: "Summarize the README.", model: null, agentsStates: {} };
  parent("item/started", spawn);
  parent("item/completed", { ...spawn, status: "completed", receiverThreadIds: ["child-1"], agentsStates: { "child-1": { status: "running", message: null } } });
  parent("item/completed", { type: "subAgentActivity", id: "activity-started", kind: "started", agentThreadId: "child-2", agentPath: "/root/review", model: "gpt-5.6-luna" });
  write({ method: "turn/started", params: { threadId: "child-1", turn: { id: "child-turn-1" } } });
  write({ method: "turn/started", params: { threadId: "child-2", turn: { id: "child-turn-2" } } });
  request("child-1", "child-turn-1", 8000, 2);
  request("child-2", "child-turn-2", 5000);
  request("child-2", "child-turn-2", 6000);
  request("child-unknown", "child-turn-x", 9000);
  write({ method: "item/completed", params: { threadId: "child-1", turnId: "child-turn-1", item: { type: "agentMessage", id: "child-msg-1", text: "Summary." } } });
  const wait = { type: "collabAgentToolCall", id: "wait-1", tool: "wait", status: "completed", senderThreadId: threadId, receiverThreadIds: ["child-1"], agentsStates: { "child-1": { status: "completed", message: "Summary." } } };
  parent("item/started", { ...wait, status: "inProgress", agentsStates: {} });
  parent("item/completed", wait);
  parent("item/completed", { type: "subAgentActivity", id: "activity-completed", kind: "completed", agentThreadId: "child-2", agentPath: "/root/review", model: "gpt-5.6-luna" });
  request("child-2", "child-turn-2", 7000);
  request(threadId, turnId, 15000);
};
const followUp = (threadId, turnId) => {
  const parent = (method, item) => write({ method, params: { threadId, turnId, item } });
  parent("item/completed", { type: "collabAgentToolCall", id: "send-1", tool: "sendInput", status: "completed", senderThreadId: threadId, receiverThreadIds: ["child-1"], prompt: "One more check.", model: null, agentsStates: { "child-1": { status: "running", message: null } } });
  parent("item/completed", { type: "subAgentActivity", id: "activity-old", kind: "interacted", agentThreadId: "child-old", agentPath: "/root/old", model: "gpt-5.6-luna" });
  parent("item/completed", { type: "collabAgentToolCall", id: "spawn-3", tool: "spawnAgent", status: "completed", senderThreadId: threadId, receiverThreadIds: ["child-3"], prompt: "Check the tests.", model: "gpt-5.6-luna", agentsStates: { "child-3": { status: "running", message: null } } });
  request("child-1", "child-turn-3", 9000);
  request(threadId, turnId, 21000);
  setTimeout(() => {
    usage.set("child-old", { input: 500000, cached: 400000, written: 50000, output: 5000, prompt: 4000 });
    request("child-old", "child-turn-old", 4000);
    request("child-3", "child-turn-4", 3000);
  }, 300);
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
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + (++turns);
      const input = JSON.stringify(params.input);
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      if (input.includes(${JSON.stringify(THREAD_TITLE_MARKER)})) {
        write({ method: "item/completed", params: { threadId: params.threadId, turnId, item: { type: "agentMessage", id: "message-" + turnId, text: '{"title":"Work"}', phase: "final_answer" } } });
        return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
      }
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      if (input.includes("use subagents")) runSubagents(params.threadId, turnId);
      else if (input.includes("follow up")) followUp(params.threadId, turnId);
      else request(params.threadId, turnId, 20000);
      setTimeout(() => {
        write({ method: "item/completed", params: { threadId: params.threadId, turnId, item: { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" } } });
        write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
      }, input.includes("follow up") ? 800 : 50);
      return;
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

const RATES: Record<string, { input: number; cached: number; cacheWrite: number; output: number }> = {
  "gpt-6-luna": { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 },
  "gpt-5.6-luna": { input: 0.2, cached: 0.02, cacheWrite: 0.25, output: 1.2 },
};

interface Expected {
  source: string;
  model: string;
  tokens: UsageTokens;
  cost: number;
}

function request(source: string, model: string, prompt: number, previousPrompt: number): Expected {
  const cachedInput = Math.min(previousPrompt, prompt);
  const cacheCreation = Math.floor((prompt - cachedInput) / 2);
  const tokens = { uncachedInput: prompt - cachedInput - cacheCreation, cachedInput, cacheCreation, output: 100 };
  const rates = RATES[model];
  assert.ok(rates);
  const cost =
    (tokens.uncachedInput * rates.input +
      tokens.cachedInput * rates.cached +
      tokens.cacheCreation * rates.cacheWrite +
      tokens.output * rates.output) /
    1_000_000;
  return { source, model, tokens, cost };
}

interface UsageRecord {
  agentId: string;
  threadId: string;
  model: string;
  tokens: UsageTokens;
  cost: number | null;
}

const report: {
  subagentTurn?: { turnId: string; records: UsageRecord[]; expected: Expected[] };
  laterTurn?: { turnId: string; records: UsageRecord[] };
  followUpTurn?: { turnId: string; records: UsageRecord[]; expected: Expected[] };
  childCounters?: Record<string, UsageTokens>;
  analytics?: { estimatedCostUsd: number | null; processedTokens: number; unpricedRecords: number };
  passed: boolean;
  error?: string;
} = { passed: false };

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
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
let connection: DatabaseSync | null = null;
const sqlite = () => {
  connection ??= new DatabaseSync(database.path);
  return connection;
};
const closeReader = () => connection?.close();

function records(turnId: string): UsageRecord[] {
  return sqlite()
    .prepare(
      `SELECT r.agent_id, s.thread_id, r.model, r.tokens_json, r.estimated_cost_usd
       FROM agent_usage_records r JOIN projection_provider_sessions s ON s.id = r.session_id
       WHERE r.turn_id = ? ORDER BY r.recorded_at, r.rowid`,
    )
    .all(turnId)
    .map((row) => ({
      agentId: String(row.agent_id),
      threadId: String(row.thread_id),
      model: String(row.model),
      tokens: decodeUsageTokens(JSON.parse(String(row.tokens_json))),
      cost: typeof row.estimated_cost_usd === "number" ? row.estimated_cost_usd : null,
    }));
}

function turnsOf(threadId: string): string[] {
  return sqlite()
    .prepare(
      `SELECT a.turn_id FROM agent_usage_activity a JOIN projection_provider_sessions s ON s.id = a.session_id
       WHERE a.kind = 'turn' AND s.thread_id = ? ORDER BY a.occurred_at, a.rowid`,
    )
    .all(threadId)
    .map((row) => String(row.turn_id));
}

function childCounters(agentId: string): Record<string, UsageTokens> {
  return Object.fromEntries(
    sqlite()
      .prepare("SELECT counter_id, tokens_json FROM agent_usage_checkpoints WHERE agent_id = ? AND counter_id LIKE ?")
      .all(agentId, "%:codex:subagent:%")
      .map((row) => {
        const { reportedCost: _cost, ...tokens } = JSON.parse(String(row.tokens_json));
        return [String(row.counter_id).replace(/^.*:codex:subagent:/u, ""), decodeUsageTokens(tokens)];
      }),
  );
}

function sumTokens(entries: readonly { tokens: UsageTokens }[]): number {
  return entries.reduce(
    (sum, { tokens }) =>
      sum +
      (tokens.uncachedInput ?? 0) +
      (tokens.cachedInput ?? 0) +
      (tokens.cacheCreation ?? 0) +
      (tokens.output ?? 0),
    0,
  );
}

function idle(agentId: string): boolean {
  return agents
    .listQueue(agentId)
    .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
}

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Subagents",
      description: "Checks Codex subagent usage.",
      avatarSeed: "subagents",
      avatarHue: null,
      initialMessage: "Please use subagents for a summary.",
    }),
  );
  assert.equal(agent.model, "gpt-6-luna", "The check prices GPT-6 Luna.");
  const chatThread = await waitFor(
    "the agent's own thread",
    () => store.list().find((a) => a.id === agent.id)?.threadId,
  );
  const subagentTurn = await waitFor("the subagent turn", () => turnsOf(chatThread)[0]);
  await waitFor(
    "the subagent turn to end",
    () => new Set(records(subagentTurn).map((record) => record.model)).size === 2 && idle(agent.id),
  );

  const expected = [
    request("parent", "gpt-6-luna", 12000, 0),
    request("child-1 (parent model)", "gpt-6-luna", 8000, 0),
    request("child-2 (own model)", "gpt-5.6-luna", 5000, 0),
    request("child-2 (own model)", "gpt-5.6-luna", 6000, 5000),
    request("child-2 after it ended", "gpt-5.6-luna", 7000, 6000),
    request("parent", "gpt-6-luna", 15000, 12000),
  ];
  const got = records(subagentTurn);
  report.subagentTurn = { turnId: subagentTurn, records: got, expected };
  for (const record of got) {
    assert.equal(record.agentId, agent.id, "Each record belongs to the parent agent.");
    assert.equal(record.threadId, chatThread, "Each record belongs to the parent thread.");
  }
  for (const model of Object.keys(RATES)) {
    const want = expected.filter((entry) => entry.model === model);
    const have = got.filter((record) => record.model === model);
    assert.equal(sumTokens(have), sumTokens(want), `${model}: each parent and child request counts once`);
    const cost = have.reduce((sum, record) => sum + (record.cost ?? Number.NaN), 0);
    const wantCost = want.reduce((sum, entry) => sum + entry.cost, 0);
    assert.ok(Math.abs(cost - wantCost) < 1e-12, `${model}: cost ${cost} is not ${wantCost}`);
  }

  const counters = childCounters(agent.id);
  report.childCounters = counters;
  assert.deepEqual(Object.keys(counters).sort(), ["child-1", "child-2"], "Only known subagents have a counter.");
  for (const [child, prompts] of [
    ["child-1", expected.slice(1, 2)],
    ["child-2", expected.slice(2, 5)],
  ] as const) {
    const counter = counters[child];
    assert.ok(counter);
    assert.equal(sumTokens([{ tokens: counter }]), sumTokens(prompts), `${child}: the counter has all its requests`);
  }

  const later = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Thanks." }));
  assert.ok(later.deliveries[0]?.id);
  const laterTurn = await waitFor("the later turn", () => turnsOf(chatThread)[1]);
  await waitFor("the later turn to end", () => records(laterTurn).length >= 1 && idle(agent.id));
  const laterRecords = records(laterTurn);
  report.laterTurn = { turnId: laterTurn, records: laterRecords };
  assert.equal(laterRecords.length, 1, "A later turn without subagents records only its own request.");
  assert.deepEqual(laterRecords[0]?.tokens, request("parent", "gpt-6-luna", 20000, 15000).tokens);
  assert.deepEqual(childCounters(agent.id), counters, "The subagent counters do not change in a later turn.");

  const followUpReceipt = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Please follow up." }));
  assert.ok(followUpReceipt.deliveries[0]?.id);
  const followUpTurn = await waitFor("the follow-up turn", () => turnsOf(chatThread)[2]);
  const followUpExpected = [
    request("child-1 again, model from the parent turn", "gpt-6-luna", 9000, 8000),
    request("older child, only its newest request", "gpt-5.6-luna", 4000, 4000),
    request("new child in the follow-up turn", "gpt-5.6-luna", 3000, 0),
    request("parent", "gpt-6-luna", 21000, 20000),
  ];
  const ownModel = (entries: readonly { model: string; tokens: UsageTokens }[]) =>
    sumTokens(entries.filter((entry) => entry.model === "gpt-5.6-luna"));
  await waitFor(
    "the follow-up turn to end",
    () => idle(agent.id) && ownModel(records(followUpTurn)) >= ownModel(followUpExpected),
  );
  const followUpRecords = records(followUpTurn);
  report.followUpTurn = { turnId: followUpTurn, records: followUpRecords, expected: followUpExpected };
  for (const model of Object.keys(RATES))
    assert.equal(
      sumTokens(followUpRecords.filter((record) => record.model === model)),
      sumTokens(followUpExpected.filter((entry) => entry.model === model)),
      `${model}: a child used again counts its new requests, and an older child does not count its old total`,
    );
  assert.deepEqual(childCounters(agent.id)["child-2"], counters["child-2"], "child-2 does not change.");
  assert.deepEqual(records(subagentTurn), got, "The subagent turn keeps its records.");

  const today = new Date().toISOString().slice(0, 10);
  const analytics = agents.getAnalytics({ agentId: agent.id, startDate: today, endDate: today, timeZone: "UTC" });
  report.analytics = {
    estimatedCostUsd: analytics.totals.estimatedCostUsd,
    processedTokens: analytics.totals.processedTokens,
    unpricedRecords: analytics.totals.unpricedRecords,
  };
  const all = [...got, ...laterRecords, ...followUpRecords];
  assert.equal(analytics.totals.unpricedRecords, 0, "Every record is priced.");
  assert.equal(analytics.totals.processedTokens, sumTokens(all), "Usage counts parent and subagent tokens once.");
  const cost = all.reduce((sum, record) => sum + (record.cost ?? 0), 0);
  assert.ok(
    analytics.totals.estimatedCostUsd !== null && Math.abs(analytics.totals.estimatedCostUsd - cost) < 1e-12,
    "The cost estimate includes the subagents once.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  closeReader();
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
