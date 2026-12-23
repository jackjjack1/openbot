import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defaultProviderModel } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import { ChannelClient, connectChannelE2e, SHORT_PROMPT, waitFor, writeReport } from "./channel-e2e-support";

const NAME = "channel-routine-status-e2e";
const ROUTINE = "One-time status check";
const CHANNEL = "Routine status check";
const MIN_LEAD_MS = 10_000;
const MODEL = defaultProviderModel("codex");
const OUT = resolve(import.meta.dirname, "../.openbot-build", NAME);
const CLI = resolve(OUT, "codex");
const FAIL_FILE = resolve(OUT, "fail-turns");

const STAND_IN_CODEX = `#!/usr/bin/env node
import { existsSync } from "node:fs";
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.160.1\\n");
  process.exit(0);
}
const config = { config: { mcp_servers: {} }, layers: [] };
let buffer = "";
let threads = 0;
let turns = 0;
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const turnStart = (message) => {
  const params = message.params || {};
  const threadId = params.threadId;
  const turnId = "turn-" + process.pid + "-" + (++turns);
  const text = (params.input || []).map((item) => item.text || "").join("\\n");
  write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
  write({ method: "turn/started", params: { threadId, turn: { id: turnId } } });
  if (text.includes(${JSON.stringify(SHORT_PROMPT)}) && existsSync(${JSON.stringify(FAIL_FILE)})) {
    const error = { message: "The upstream service refused the call." };
    write({ method: "error", params: { threadId, turnId, willRetry: false, error } });
    return write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "failed", error } } });
  }
  const item = { type: "agentMessage", id: "message-" + turnId, text: "All good.", phase: "final_answer" };
  write({ method: "item/completed", params: { threadId, turnId, item } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: ${JSON.stringify(MODEL)}, displayName: "Primary" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + process.pid + "-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": return turnStart(message);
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

mkdirSync(OUT, { recursive: true });
if (process.argv.includes("--prepare")) {
  writeFileSync(CLI, STAND_IN_CODEX, { mode: 0o755 });
  process.stdout.write(`Start the app with OPENBOT_CODEX_PATH=${CLI} bun run dev\n`);
  process.exit(0);
}

const t = translateFor("en");
const report: { leadAgentId?: string; shown: string[]; runs: string[]; error: string | null; passed: boolean } = {
  shown: [],
  runs: [],
  error: null,
  passed: false,
};
const session = await connectChannelE2e(NAME);
const { page } = session;
const client = new ChannelClient(page);
const nextMinute = () => {
  const due = new Date(Math.ceil((Date.now() + MIN_LEAD_MS) / 60_000) * 60_000).toISOString();
  return { kind: "once" as const, date: due.slice(0, 10), time: due.slice(11, 16) };
};

try {
  writeFileSync(FAIL_FILE, "");
  const lead = await page.evaluate((input) => window.openbot.agent.createAgent(input), {
    name: "Routine status lead",
    description: "Leads the routine status check.",
    avatarSeed: "routine-status-lead",
    avatarHue: null,
    provider: "codex" as const,
    model: MODEL,
    initialMessage: "Hello.",
  });
  report.leadAgentId = lead.id;
  const channel = await client.create(CHANNEL, [lead.id], lead.id);
  const routine = await page.evaluate((input) => window.openbot.agent.createChannelRoutine(input), {
    channelId: channel.id,
    name: ROUTINE,
    instruction: SHORT_PROMPT,
    active: true,
    timezone: "UTC",
    schedule: nextMinute(),
  });
  const runStatus = async () => {
    const [run] = await page.evaluate((input) => window.openbot.agent.listChannelRoutineRuns(input), {
      channelId: channel.id,
      routineId: routine.id,
      limit: 1,
    });
    const status = run?.status ?? "none";
    if (report.runs.at(-1) !== status) report.runs.push(status);
    return status;
  };

  const nav = page.getByRole("navigation", { name: t("sidebar.nav.label") });
  await nav.getByRole("button", { name: new RegExp(`^${CHANNEL}`) }).click();
  await page.getByRole("button", { name: t("channel.settings.title"), exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${t("channel.settings.routines")}`) }).click();
  const summary = page
    .getByRole("button", { name: new RegExp(ROUTINE) })
    .locator("small")
    .first();
  const shownStatus = async () => {
    const text = (await summary.innerText()).trim();
    if (report.shown.at(-1) !== text) report.shown.push(text);
    return text;
  };
  const failed = t("routine.runStatus.failed");
  const done = t("routine.settings.completed", { schedule: "" }).trim();

  await waitFor(page, "the scheduled run fails", runStatus, (status) => status === "failed", 100_000);
  await waitFor(page, "the list shows the failed run", shownStatus, (text) => text.startsWith(failed), 10_000);
  await page.screenshot({ path: resolve(OUT, "failed.png") });

  rmSync(FAIL_FILE);
  const task = (await client.read(channel.id)).tasks.find((item) => item.state === "failed");
  assert.ok(task, "The channel has no failed task.");
  await client.taskCommand("resume", channel.id, task.id);
  await waitFor(page, "the resumed run succeeds", runStatus, (status) => status === "succeeded", 60_000);
  await waitFor(page, "the list shows the new result", shownStatus, (text) => text.startsWith(done), 10_000);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
} finally {
  await page.screenshot({ path: resolve(OUT, "end.png") }).catch(() => null);
  rmSync(FAIL_FILE, { force: true });
  await client.cleanup();
  if (report.leadAgentId) await page.evaluate((id) => window.openbot.agent.deleteAgent(id), report.leadAgentId);
  writeReport(NAME, report);
  await session.close();
}

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) process.exitCode = 1;
