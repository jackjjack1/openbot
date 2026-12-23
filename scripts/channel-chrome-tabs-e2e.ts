import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { ClientBrowserHub } from "../src/main/client-browser-hub";
import { idleAgentBrowser } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-chrome-tabs-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-channel-chrome-tabs-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, "codex");
const fakeLog = join(root, "codex.jsonl");
const commandFile = join(root, "commands.jsonl");
const TITLE = "Tangerine Page";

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
const fs = require("node:fs");
if (process.argv.includes("--version")) { process.stdout.write("codex-cli 0.160.1\\n"); process.exit(0); }
const LOG = ${JSON.stringify(fakeLog)};
const COMMANDS = ${JSON.stringify(commandFile)};
const log = (entry) => fs.appendFileSync(LOG, JSON.stringify(entry) + "\\n");
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
const running = new Map();
process.stdout.on("error", (error) => { if (error.code === "EPIPE") process.exit(0); throw error; });
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const finish = (turnId, status) => {
  const turn = running.get(turnId);
  if (!turn) return;
  running.delete(turnId);
  if (status === "completed") {
    const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
    write({ method: "item/completed", params: { threadId: turn.threadId, turnId, item } });
  }
  write({ method: "turn/completed", params: { threadId: turn.threadId, turn: { id: turnId, status } } });
  log({ event: "turn-end", turnId, status });
};
const answers = new Map();
let read = 0;
setInterval(() => {
  const lines = fs.existsSync(COMMANDS) ? fs.readFileSync(COMMANDS, "utf8").split("\\n").slice(0, -1) : [];
  for (const line of lines.slice(read)) {
    const command = JSON.parse(line);
    if (!running.has(command.turnId)) continue;
    if (command.finish) { finish(command.turnId, "completed"); continue; }
    const id = "call-" + command.id;
    answers.set(id, command.id);
    write({ id, method: "item/tool/call", params: { threadId: running.get(command.turnId).threadId, turnId: command.turnId, callId: id, namespace: command.namespace, tool: command.tool, arguments: command.arguments } });
  }
  read = lines.length;
}, 25);
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-5.5", displayName: "GPT-5.5" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + process.pid + "-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      const text = (params.input || []).map((item) => item.text || "").join("\\n");
      const hold = text.includes("Select the channel members") ? null : /HOLD-([a-z-]+)/.exec(text);
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      running.set(turnId, { threadId: params.threadId });
      log({ event: "turn-start", turnId, hold: hold ? hold[1] : null });
      if (!hold) setTimeout(() => finish(turnId, "completed"), 50);
      return;
    }
    case "turn/steer":
      log({ event: "steer", turnId: params.expectedTurnId });
      return write({ id: message.id, result: { turnId: params.expectedTurnId } });
    case "turn/interrupt":
      log({ event: "interrupt", turnId: params.turnId });
      write({ id: message.id, result: {} });
      return finish(params.turnId, "interrupted");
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
      else if (answers.has(message.id)) log({ event: "tool", id: answers.get(message.id), text: JSON.stringify(message.result ?? message.error) });
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

interface FakeEvent {
  event: "turn-start" | "turn-end" | "steer" | "interrupt" | "tool";
  turnId?: string;
  hold?: string | null;
  id?: string;
  text?: string;
}

interface Person {
  id: string;
  name: string;
}

const ANN: Person = { id: "member-ann", name: "Ann" };
const BOB: Person = { id: "member-bob", name: "Bob" };

async function waitFor<T>(label: string, read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function fakeEvents(): FakeEvent[] {
  try {
    return readFileSync(fakeLog, "utf8")
      .split("\n")
      .slice(0, -1)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

const report: { checks: { name: string; passed: boolean; detail: unknown }[]; passed: boolean; error?: string } = {
  checks: [],
  passed: false,
};

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const clientBrowser = new ClientBrowserHub();
clientBrowser.setPresence(ANN.id, "session-ann", {
  sharing: true,
  tabs: [{ id: "7", url: "https://example.com/", title: TITLE, active: true }],
});
const agents = new AgentService({
  store,
  mailbox,
  browser: {
    ...idleAgentBrowser,
    handleDynamicTool: () => Effect.succeed({ success: true, contentItems: [{ type: "inputText", text: "{}" }] }),
  },
  clientBrowser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
});

async function createAgent(name: string) {
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: "Checks shared Chrome tabs in a channel.",
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage: "Hello.",
    }),
  );
  await waitFor(`${name}'s first turn`, () => {
    const { deliveries } = agents.listQueue(agent.id);
    return deliveries.length > 0 && deliveries.every((delivery) => delivery.status === "completed");
  });
  return agent;
}

async function command(turnId: string, call: { namespace: string; tool: string; arguments: unknown }): Promise<string> {
  const id = randomUUID();
  appendFileSync(commandFile, `${JSON.stringify({ id, turnId, ...call })}\n`);
  const answer = await waitFor(`the answer of ${call.tool}`, () => fakeEvents().find((event) => event.id === id));
  return answer.text ?? "";
}

const listTabs = (turnId: string) =>
  command(turnId, { namespace: "openbot_browser", tool: "list_tabs", arguments: {} });

async function openChannel(name: string, memberIds: string[]) {
  const channelId = randomUUID();
  await runCauseEffect(
    agents.channels.command(
      {
        type: "save",
        operationId: randomUUID(),
        channelId,
        draft: {
          name,
          title: "",
          instructions: "",
          members: memberIds.map((agentId) => ({ agentId })),
          leadAgentId: memberIds[0] ?? null,
        },
      },
      ANN,
    ),
  );
  const send = (person: Person, text: string, fromChrome: boolean) =>
    runCauseEffect(
      agents.channels.command(
        {
          type: "send",
          operationId: randomUUID(),
          channelId,
          text,
          recipientAgentId: memberIds[0] ?? null,
          replyToMessageId: null,
          attachmentDraftIds: [],
        },
        person,
        undefined,
        fromChrome,
      ),
    );
  const start = async (person: Person, fromChrome: boolean) => {
    await send(person, `HOLD-${name} read the page`, fromChrome);
    const turn = await heldTurn(name);
    await waitFor("the task to run", () =>
      agents.channels.store.assignments(channelId).some((item) => item.state === "running" && item.turnId === turn),
    );
    return turn;
  };
  const steer = async (person: Person, text: string, fromChrome: boolean, turnId: string) => {
    const before = fakeEvents().filter((event) => event.event === "steer" && event.turnId === turnId).length;
    await send(person, text, fromChrome);
    const after = fakeEvents().filter((event) => event.event === "steer" && event.turnId === turnId).length;
    assert.equal(after, before + 1, `"${text}" did not steer the running turn.`);
  };
  const finish = async (turnId: string) => {
    appendFileSync(commandFile, `${JSON.stringify({ turnId, finish: true })}\n`);
    await waitFor("the channel to be idle", () =>
      agents.channels.store
        .assignments(channelId)
        .every((item) => !["queued", "starting", "running"].includes(item.state)),
    );
  };
  const stop = async (turnId: string) => {
    const task = agents.channels.store.tasks(channelId).find((item) => item.state === "running");
    assert.ok(task, "No task runs.");
    await runCauseEffect(
      agents.channels.command(
        { type: "stop", operationId: randomUUID(), channelId, taskId: task.id, recipientAgentId: null },
        ANN,
      ),
    );
    await waitFor("the stopped turn to end", () =>
      fakeEvents().some((event) => event.event === "interrupt" && event.turnId === turnId),
    );
    await waitFor("the task to pause", () =>
      agents.channels.store.tasks(channelId).some((item) => item.id === task.id && item.state === "paused"),
    );
  };
  return { channelId, send, start, steer, finish, stop };
}

const heldTurn = async (name: string, skip = "") =>
  (
    await waitFor(`the held turn of ${name}`, () =>
      fakeEvents().find((event) => event.event === "turn-start" && event.hold === name && event.turnId !== skip),
    )
  ).turnId ?? "";

const seesTabs = (text: string) => text.includes(TITLE);
const saysManyPeople = (text: string) => !seesTabs(text) && text.includes("messages from more than one person");
const saysNothing = (text: string) => !text.includes("chromeTabs");

function check(name: string, passed: boolean, detail: unknown): void {
  report.checks.push({ name, passed, detail });
}

try {
  await runCauseEffect(agents.initialize());
  const lead = await createAgent("Lead");
  const helper = await createAgent("Helper");

  const joined = await openChannel("joined", [lead.id]);
  const joinedTurn = await joined.start(ANN, true);
  const own = await listTabs(joinedTurn);
  check("a channel message from Chrome gives the agent the person's tabs", seesTabs(own), own);
  await joined.steer(BOB, "also read the footer", false, joinedTurn);
  const other = await listTabs(joinedTurn);
  check("another member's correction ends the tabs for that turn, with the reason", saysManyPeople(other), other);
  await joined.steer(ANN, "also read the title", true, joinedTurn);
  const again = await listTabs(joinedTurn);
  check("a later correction from Chrome does not give the tabs back", saysManyPeople(again), again);
  await joined.finish(joinedTurn);

  const desktop = await openChannel("desktop", [lead.id]);
  const desktopTurn = await desktop.start(ANN, false);
  const plain = await listTabs(desktopTurn);
  check("a channel message from the app gives no tabs", saysNothing(plain), plain);
  await desktop.steer(ANN, "also read the title", true, desktopTurn);
  const corrected = await listTabs(desktopTurn);
  check("the same person's correction from Chrome gives the tabs", seesTabs(corrected), corrected);
  await desktop.finish(desktopTurn);

  const mixed = await openChannel("mixed", [lead.id]);
  const mixedTurn = await mixed.start(ANN, false);
  await listTabs(mixedTurn);
  await mixed.steer(BOB, "also read the footer", false, mixedTurn);
  await listTabs(mixedTurn);
  await mixed.steer(ANN, "also read the title", true, mixedTurn);
  const late = await listTabs(mixedTurn);
  check("a turn that another member corrected gets no tabs from a later Chrome message", saysManyPeople(late), late);
  await mixed.finish(mixedTurn);

  for (const [name, starter, passes, title] of [
    ["resume-other", BOB, saysManyPeople, "another member's stopped task that is continued from Chrome gets no tabs"],
    ["resume-own", ANN, seesTabs, "the person's own stopped task that is continued from Chrome gives the tabs"],
  ] as const) {
    const resumed = await openChannel(name, [lead.id]);
    const stoppedTurn = await resumed.start(starter, false);
    await resumed.stop(stoppedTurn);
    await resumed.send(ANN, "continue", true);
    const resumedTurn = await heldTurn(name, stoppedTurn);
    const answer = await listTabs(resumedTurn);
    check(title, passes(answer), answer);
    await resumed.finish(resumedTurn);
  }

  for (const [name, tool] of [
    ["assign", "channel_assign"],
    ["transfer", "channel_transfer"],
  ] as const) {
    const shared = await openChannel(name, [lead.id, helper.id]);
    const leadTurn = await shared.start(ANN, true);
    const [task] = agents.channels.store.tasks(shared.channelId);
    assert.ok(task);
    const answer = await command(leadTurn, {
      namespace: "openbot",
      tool,
      arguments: {
        recipientAgentId: helper.id,
        task: `HOLD-${name} read the page`,
        expectedResult: "The page text.",
        sourceMessageIds: [task.requestMessageId],
      },
    });
    appendFileSync(commandFile, `${JSON.stringify({ turnId: leadTurn, finish: true })}\n`);
    const helperTurn = await heldTurn(name, leadTurn).catch((error: unknown) => {
      throw new Error(`${String(error)} ${tool}: ${answer}`);
    });
    const handed = await listTabs(helperTurn);
    check(`work given to another agent with ${tool} gets no tabs`, saysNothing(handed), handed);
    appendFileSync(commandFile, `${JSON.stringify({ turnId: helperTurn, finish: true })}\n`);
  }

  report.passed = report.checks.every((entry) => entry.passed);
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  clientBrowser.sessionEnded("session-ann");
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  for (const entry of report.checks)
    process.stdout.write(
      `${entry.passed ? "PASS" : "FAIL"} ${entry.name}${entry.passed ? "" : `: ${String(entry.detail)}`}\n`,
    );
  if (report.error) process.stdout.write(`${report.error}\n`);
  process.exit(report.passed ? 0 : 1);
}
