import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, defaultProviderModel } from "@openbot/contracts/ipc";
import type { ClaudeCliInfo } from "../src/backend/cli";
import type { ResponseDecoder } from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import { completeLines } from "./complete-lines";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-routine-steer-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-routine-steer-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const cliLog = join(root, "cli-events.jsonl");
const claudeExecutable = join(root, "claude");
const CLAUDE_MODEL = defaultProviderModel("claude");
const ROUTINE_REFUSAL = "A routine is running now. Your message stays in the queue and starts after the routine.";

process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
process.env.OPENBOT_CLAUDE_PATH = claudeExecutable;
mkdirSync(home, { recursive: true });
writeFileSync(cliLog, "");

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { AgentWaitStore } = await import("../src/backend/agent-waits/agent-wait-store");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const STAND_IN_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("2.1.331 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const log = (entry) => fs.appendFileSync(${JSON.stringify(cliLog)}, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify({ session_id: sessionId, uuid: randomUUID(), ...message }) + "\\n");
const say = (text) => write({ type: "assistant", parent_tool_use_id: null, message: { id: "msg_" + randomUUID(), type: "message",
  role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)}, content: [{ type: "text", text }], stop_reason: null,
  usage: { input_tokens: 1, output_tokens: 1 } } });
const result = (fields) => write({ type: "result", duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0,
  usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [], modelUsage: {}, ...fields });
const finish = (text) => {
  say(text);
  result({ subtype: "success", is_error: false, result: text });
};
let working = false;
let background = null;
setInterval(() => {
  if (!background || !fs.existsSync(${JSON.stringify(root)} + "/wake-" + background)) return;
  const mark = background;
  background = null;
  working = true;
  write({ type: "system", subtype: "task_notification", task_id: "bg", status: "completed", summary: "Done.", output_file: "" });
  write({ type: "system", subtype: "background_tasks_changed", tasks: [] });
  say("The command ended. I go on with the work.");
  log({ event: "woke", mark });
}, 25).unref();
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let newline = buffer.indexOf("\\n"); newline >= 0; newline = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const stops = message.request.subtype === "interrupt";
      if (stops) log({ event: "stopped" });
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id,
        response: stops ? { still_queued: [] } : {} } });
      if (stops && working) {
        working = false;
        result({ subtype: "error_during_execution", is_error: true, errors: [], terminal_reason: "aborted_streaming" });
      }
      continue;
    }
    if (message.type !== "user") continue;
    const text = JSON.stringify(message.message.content);
    const mark = (text.match(/MARK-[A-Z]+-[A-Z]+/g) ?? []).pop() ?? null;
    log({ event: working ? "steered" : "prompted", mark });
    if (working) continue;
    if (text.includes("KEEP-WORKING")) {
      working = true;
      say("I work on it.");
    } else if (text.includes("START-BACKGROUND")) {
      background = mark;
      say("Started.");
      write({ type: "system", subtype: "background_tasks_changed", tasks: [{ id: "bg", type: "local_bash" }] });
      result({ subtype: "success", is_error: false, result: "Started." });
    } else finish("Done.");
  }
});
process.stdin.on("end", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
`;

function standInClient(cli: ClaudeCliInfo) {
  const client = new ClaudeAgentClient(cli);
  const request = client.request.bind(client);
  return Object.assign(client, {
    request<T>(method: string, params: unknown, decoder: ResponseDecoder<T>, timeoutMs?: number) {
      if (client.running) {
        if (method === "account/read")
          return providerSync(() => decoder({ account: { type: "claude", email: "claude@example.com" } }));
        if (method === "account/rateLimits/read")
          return providerSync(() => decoder({ rateLimits: null, rateLimitsByLimitId: null }));
        if (method === "model/list")
          return providerSync(() => decoder({ data: [{ model: CLAUDE_MODEL, displayName: "Claude" }] }));
      }
      return request(method, params, decoder, timeoutMs);
    },
  });
}

interface CliEvent {
  pid: number;
  event: "prompted" | "steered" | "woke" | "stopped";
  mark?: string | null;
}

interface Check {
  name: string;
  passed: boolean;
  detail: unknown;
}

const report: { passed: boolean; checks: Check[]; error?: string } = { passed: false, checks: [] };

function check(name: string, passed: boolean, detail: unknown): void {
  report.checks.push({ name, passed, detail });
}

function cliEvents(): CliEvent[] {
  return completeLines(readFileSync(cliLog, "utf8"))
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await writeFile(claudeExecutable, STAND_IN_CLAUDE, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const waits = new AgentWaitStore({ database: store.database });
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  busyMessageMode: () => "queue",
  clientFactory: (_provider, cli) => standInClient(cli),
});

const deliveryOf = (id: string) => mailbox.getDelivery(id)?.delivery;
const activeTurn = (agentId: string) =>
  agents.getRuntimeSnapshot().activeTurns.find((turn) => turn.agentId === agentId)?.turnId ?? null;
const idle = (agentId: string) =>
  !activeTurn(agentId) &&
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const cliEvent = (event: CliEvent["event"], mark: string) =>
  cliEvents().find((entry) => entry.event === event && entry.mark === mark);

async function createAgent(name: string) {
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: `${name} of the steer check.`,
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage: "Hello.",
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  await waitFor(`${name} to be idle`, () => idle(agent.id));
  return agent;
}

async function send(agentId: string, text: string): Promise<string> {
  const id = (await runCauseEffect(agents.sendMessage({ agentId, text }))).deliveries[0]?.id;
  assert.ok(id, "The message has no delivery.");
  return id;
}

async function sendFromTeammate(senderId: string, agentId: string, text: string): Promise<string> {
  const receipt = await runCauseEffect(
    mailbox.enqueue({
      sender: { kind: "agent", agentId: senderId },
      recipientAgentIds: [agentId],
      text,
      draftIds: [],
      replyToMessageId: null,
      idempotencyKey: text,
      expectsReply: true,
    }),
  );
  const id = receipt.deliveries[0]?.id;
  assert.ok(id, "The teammate message has no delivery.");
  return id;
}

async function steer(agentId: string, deliveryId: string): Promise<string | null> {
  return runCauseEffect(
    agents.steerQueuedMessage({ agentId, deliveryId, expectedTurnId: activeTurn(agentId) ?? "none" }),
  ).then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
}

async function checkOwnTurn(kind: "ROUTINE" | "WAIT", senderId: string): Promise<void> {
  const label = kind === "ROUTINE" ? "a routine turn" : "an await_event turn";
  const agent = await createAgent(kind === "ROUTINE" ? "Routine" : "Waiter");
  const request = await send(agent.id, `START-BACKGROUND MARK-${kind}-BACKGROUND`);
  await waitFor("the background command", () => cliEvent("prompted", `MARK-${kind}-BACKGROUND`) && idle(agent.id));
  const routine = agents.createRoutine(
    {
      agentId: agent.id,
      name: "Watch",
      instruction: `KEEP-WORKING MARK-${kind}-RUN`,
      active: false,
      timezone: "UTC",
      schedule: { kind: "daily", time: "11:00" },
      runIn: kind === "ROUTINE" ? "chat" : "thread",
    },
    { legacyChat: kind === "ROUTINE" },
  );
  if (kind === "WAIT")
    waits.open({
      agentId: agent.id,
      requestMessageId: request,
      requestText: "Watch the build.",
      note: "Build",
      routineId: routine.id,
    });
  await runCauseEffect(agents.testRoutine({ agentId: agent.id, routineId: routine.id }));
  const openTurn = await waitFor(label, () => activeTurn(agent.id));
  const openDelivery = await waitFor(`the delivery of ${label}`, () =>
    mailbox
      .findDeliveriesByTurn(agent.id, openTurn)
      .find(({ delivery }) => delivery.sender.kind === "routine" && delivery.status === "running"),
  );

  const refused = await sendFromTeammate(senderId, agent.id, `Check MARK-${kind}-REFUSED`);
  const refusal = await steer(agent.id, refused);
  check(`Steer into ${label} is still refused`, refusal === ROUTINE_REFUSAL, refusal);

  writeFileSync(join(root, `wake-MARK-${kind}-BACKGROUND`), "");
  const woke = await waitFor("Claude's own turn", () => cliEvent("woke", `MARK-${kind}-BACKGROUND`));
  const ownTurn = await waitFor("Claude's own turn in the chat", () => {
    const turn = activeTurn(agent.id);
    return turn !== openTurn && turn;
  });
  const steered = await sendFromTeammate(senderId, agent.id, `Check MARK-${kind}-STEERED`);
  const failure = await steer(agent.id, steered);
  const received = failure
    ? undefined
    : await waitFor("the steered message", () => cliEvent("steered", `MARK-${kind}-STEERED`));
  check(
    `Steer reaches Claude's own turn while ${label} is open`,
    failure === null && received?.pid === woke.pid && deliveryOf(steered)?.turnId === ownTurn,
    { failure, status: deliveryOf(steered)?.status },
  );

  const before = cliEvents().length;
  await runCauseEffect(agents.interrupt(agent.id, ownTurn));
  const stopped = await waitFor("the stop signal", () =>
    cliEvents()
      .slice(before)
      .filter((entry) => entry.event === "stopped")
      .map((entry) => (entry.pid === woke.pid ? "chat session" : "other session"))
      .join(),
  );
  await waitFor("the stopped turn to end", () => activeTurn(agent.id) !== ownTurn);
  check(
    `Stop ends Claude's own turn and keeps ${label}`,
    stopped === "chat session" && deliveryOf(openDelivery.delivery.id)?.status === "running",
    { stopped, openTurn: deliveryOf(openDelivery.delivery.id)?.status },
  );
}

try {
  await runCauseEffect(agents.initialize());
  const sender = await createAgent("Sender");
  await checkOwnTurn("ROUTINE", sender.id);
  await checkOwnTurn("WAIT", sender.id);
  report.passed = report.checks.length === 6 && report.checks.every((entry) => entry.passed);
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  for (const entry of report.checks)
    process.stdout.write(`${entry.passed ? "PASS" : "FAIL"} ${entry.name} ${JSON.stringify(entry.detail)}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  process.exitCode = report.passed ? 0 : 1;
}
