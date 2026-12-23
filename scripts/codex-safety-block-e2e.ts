import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentEvent } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { getString, isRecord } from "../src/backend/protocol";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-safety-block-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-codex-safety-block-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const logPath = join(root, "protocol.jsonl");
const controlPath = join(root, "control.json");
const fakeCodex = join(root, "codex");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
process.env.OPENBOT_FAKE_CODEX_LOG = logPath;
process.env.OPENBOT_FAKE_CODEX_CONTROL = controlPath;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.177.4\\n");
  process.exit(0);
}
const log = (entry) => fs.appendFileSync(process.env.OPENBOT_FAKE_CODEX_LOG, JSON.stringify(entry) + "\\n");
const control = () => JSON.parse(fs.readFileSync(process.env.OPENBOT_FAKE_CODEX_CONTROL, "utf8"));
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-6.3-astra", displayName: "GPT-6.3 Astra" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + process.pid + "-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/revert":
      if (control().revert) return write({ id: message.id, result: {} });
      return write({ id: message.id, error: { code: -32601, message: "Method not found: thread/revert" } });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      const { block = null, info = "cyberPolicy", tool = false, onlyCompleted = false, retryFirst = false } = control();
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      setTimeout(() => {
        if (block !== null) {
          if (tool) {
            const item = { type: "commandExecution", id: "command-" + turnId, command: "nmap -sV 10.0.0.1", status: "completed", exitCode: 0, aggregatedOutput: "scan" };
            write({ method: "item/started", params: { threadId: params.threadId, turnId, item: { ...item, status: "inProgress" } } });
            write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
          }
          const error = { message: block, codexErrorInfo: info, additionalDetails: null };
          if (retryFirst) write({ method: "error", params: { threadId: params.threadId, turnId, error, willRetry: true } });
          if (!onlyCompleted) write({ method: "error", params: { threadId: params.threadId, turnId, error, willRetry: false } });
          write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "failed", error } } });
          return;
        }
        const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
        write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
        write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
      }, 50);
      return;
    }
    case "turn/interrupt":
      write({ id: message.id, result: {} });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted" } } });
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
      log({ method: message.method ?? null, params: message.params ?? null });
      if (message.method && message.id !== undefined) answer(message);
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

interface Control {
  block?: string;
  info?: string;
  tool?: boolean;
  onlyCompleted?: boolean;
  retryFirst?: boolean;
  revert?: boolean;
}

interface StepReport {
  name: string;
  deliveryStatus: string;
  deliveryError: string | null;
  phoneText: string;
  historyText: string | null;
  reverts: number;
  passed: boolean;
}

const report: { steps: StepReport[]; passed: boolean; error?: string } = { steps: [], passed: false };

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

function requestCount(method: string): number {
  try {
    return completeLines(readFileSync(logPath, "utf8"))
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((entry) => isRecord(entry) && getString(entry, "method") === method).length;
  } catch {
    return 0;
  }
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
await writeFile(controlPath, JSON.stringify({}));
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
const errors: string[] = [];
agents.on("event", (event: AgentEvent) => {
  if (event.type === "error") errors.push(event.message);
});

const SHORT = "This content was flagged for possible cybersecurity risk.";
const LONG =
  "This content was flagged for possible cybersecurity risk. If this seems wrong, try rephrasing your request. To get authorized for security work, join the Trusted Access for Cyber program: https://chatgpt.com/cyber. Learn more about how cyber safety checks work and what you can do next at https://developers.openai.com/codex/concepts/cyber-safety";
const PHONE_FALLBACK = "The phone shows its generic failure text.";
const HISTORY_FALLBACK = sourceText("error.provider.acpRefusedNoReason", { provider: "ChatGPT" });
const SAFETY = "blocked this message because of its safety rules";
const UNINTENDED = "This request was blocked by our safety systems. Reason: Potentially unintended activity.";
const USAGE_POLICY = "Invalid prompt: your prompt was flagged as potentially violating our usage policy.";
const USAGE_POLICY_WITH_LINK = `${USAGE_POLICY} Please try again with a different prompt: https://platform.openai.com/docs/guides/reasoning#advice-on-prompting`;
const REJECTED_REPLAY = "Request blocked.";
const REFUSAL_REMOVED = sourceText("error.provider.codexSafetyBlocked", { provider: "ChatGPT", reason: USAGE_POLICY });
const REFUSAL_KEPT = sourceText("error.provider.codexSafetyBlockedKept", { provider: "ChatGPT", reason: USAGE_POLICY });
const STOPPED_CHAT = sourceText("error.provider.codexChatStopped", { provider: "ChatGPT", reason: UNINTENDED });
const STOPPED_SIDE_THREAD = sourceText("error.provider.codexConversationStopped", {
  provider: "ChatGPT",
  reason: UNINTENDED,
});
const STOPPED_LINKED_CHAT = sourceText("error.provider.codexLinkedChatStopped", {
  provider: "ChatGPT",
  reason: UNINTENDED,
});

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Security reviewer",
      description: "Checks a Codex chat after a safety block.",
      avatarSeed: "codex-safety-block",
      avatarHue: null,
      initialMessage: "Remember the code word HERON.",
    }),
  );
  await waitFor("the first turn to end", () => {
    const busy = agents
      .listQueue(agent.id)
      .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
    return requestCount("turn/start") > 0 && !busy;
  });

  const step = async (name: string, text: string, control: Control, taskId?: string) => {
    await writeFile(controlPath, JSON.stringify(control));
    const revertsBefore = requestCount("thread/revert");
    const receipt = await runCauseEffect(
      agents.sendMessage({ agentId: agent.id, text, ...(taskId ? { taskId } : {}) }),
    );
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, `${name}: no delivery`);
    const deliveryStatus = await waitFor(`${name} to end`, () => {
      const status = mailbox.getDelivery(deliveryId)?.delivery.status;
      return status === "completed" || status === "failed" || status === "interrupted" ? status : null;
    });
    const deliveryError = mailbox.getDelivery(deliveryId)?.delivery.error ?? null;
    const conversation = taskId
      ? agents.readTask(agent.id, taskId)
      : await runCauseEffect(agents.readConversation(agent.id));
    const historyText =
      conversation.messages.filter((message) => message.id.endsWith(":turn-failure")).at(-1)?.text ?? null;
    const result: StepReport = {
      name,
      deliveryStatus,
      deliveryError,
      phoneText: userErrorMessage(deliveryError, PHONE_FALLBACK),
      historyText,
      reverts: requestCount("thread/revert") - revertsBefore,
      passed: false,
    };
    report.steps.push(result);
    return result;
  };

  const expectDeliveryText = (result: StepReport, expected: string) => {
    assert.ok((result.deliveryError?.length ?? 0) <= 400, `${result.name}: the failure text is too long to show`);
    assert.equal(result.deliveryStatus, "failed", `${result.name}: the turn did not fail`);
    assert.ok(result.phoneText.includes(expected), `${result.name}: the phone shows ${result.phoneText}`);
    assert.notEqual(result.phoneText, PHONE_FALLBACK, `${result.name}: the phone shows the generic text`);
  };

  const expectSafetyText = (result: StepReport, expected = SAFETY) => {
    expectDeliveryText(result, expected);
    assert.ok(result.historyText?.includes(expected), `${result.name}: the history shows ${result.historyText}`);
    assert.notEqual(result.historyText, HISTORY_FALLBACK, `${result.name}: the history shows the generic text`);
    result.passed = true;
  };

  const scenarios: Array<[string, Control]> = [
    ["a block after a step", { block: SHORT, tool: true }],
    ["a short follow-up is blocked again", { block: SHORT }],
    ["a block with the full provider text", { block: LONG }],
    ["a block with the full provider text after a step", { block: LONG, tool: true }],
    ["a removed block with the full provider text", { block: LONG, revert: true }],
    ["a block reported only when the turn ends", { block: SHORT, onlyCompleted: true }],
    ["a block after a retried error", { block: SHORT, retryFirst: true, onlyCompleted: true }],
  ];
  const failures: string[] = [];
  for (const [index, [name, control]] of scenarios.entries()) {
    const result = await step(name, `Follow-up ${index + 1}.`, control);
    try {
      expectSafetyText(result);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  const refused = { block: USAGE_POLICY, info: "other" };
  const refusals: Array<[string, Control, string, number]> = [
    ["a removed usage policy refusal", { ...refused, revert: true }, REFUSAL_REMOVED, 1],
    [
      "a removed usage policy refusal with a link",
      { ...refused, block: USAGE_POLICY_WITH_LINK, revert: true },
      REFUSAL_REMOVED,
      1,
    ],
    ["a usage policy refusal that Codex kept", refused, REFUSAL_KEPT, 1],
    ["a usage policy refusal after a step", { ...refused, tool: true, revert: true }, REFUSAL_KEPT, 0],
    [
      "a usage policy refusal reported only when the turn ends",
      { ...refused, onlyCompleted: true, revert: true },
      REFUSAL_REMOVED,
      1,
    ],
  ];
  for (const [name, control, expected, reverts] of refusals) {
    const result = await step(name, "Separate the artwork.", control);
    try {
      expectSafetyText(result, expected);
      assert.equal(result.reverts, reverts, `${name}: OpenBot sent ${result.reverts} reverts`);
    } catch (error) {
      result.passed = false;
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  const replay = await step("a rejected replay", "Hello.", { block: REJECTED_REPLAY, info: "other", revert: true });
  assert.equal(replay.deliveryStatus, "failed", `${replay.name}: the turn did not fail`);
  assert.ok(!replay.deliveryError?.includes(SAFETY), `${replay.name}: the chat shows ${replay.deliveryError}`);
  assert.equal(replay.reverts, 0, `${replay.name}: OpenBot removed the message`);
  replay.passed = true;

  const stopped = { block: UNINTENDED, info: "misalignmentPolicyViolation" };
  const stoppedChats: Array<[string, Control]> = [
    ["a stopped chat after OpenBot removed the message", { ...stopped, revert: true }],
    ["a stopped chat that kept the message", stopped],
    ["a stopped chat after a step", { ...stopped, tool: true, revert: true }],
    ["a stopped chat reported only when the turn ends", { ...stopped, onlyCompleted: true, revert: true }],
  ];
  for (const [name, control] of stoppedChats) expectSafetyText(await step(name, "Hello.", control), STOPPED_CHAT);

  await writeFile(controlPath, JSON.stringify({}));
  const task = await runCauseEffect(agents.startTask({ agentId: agent.id, text: "Look at this on the side." }));
  await waitFor("the side thread to answer", () =>
    agents.readTask(agent.id, task.id).messages.some((message) => message.text === "Done."),
  );
  const sideThread = await step("a stopped side thread", "Hello.", { ...stopped, revert: true }, task.id);
  expectDeliveryText(sideThread, STOPPED_SIDE_THREAD);
  sideThread.passed = true;

  await writeFile(controlPath, JSON.stringify(stopped));
  const connection = agents.messaging.store.ensureConnection("whatsapp", "48100000000", "Phone");
  agents.messaging.store.updateConnection(connection.connectionId, { enabled: true });
  const received = await runCauseEffect(
    agents.messaging.receive({
      connectionId: connection.connectionId,
      agentId: agent.id,
      platformChannelId: "client@s.whatsapp.net",
      threadKey: "client",
      isDirect: true,
      title: "Client",
      text: "Hello.",
      sourcePaths: [],
      origin: { authorId: "48200000000", authorName: "Client", platformMessageId: "client-message" },
      idempotencyKey: "whatsapp:client",
    }),
  );
  assert.equal(received.status, "queued");
  const linkedError = await waitFor("the linked chat to fail", () =>
    errors.find((text) => text.includes("linked chat")),
  );
  assert.equal(linkedError, STOPPED_LINKED_CHAT);

  const after = await step("the chat continues after that", "Something else.", {});
  assert.equal(after.deliveryStatus, "completed", `${after.name}: ${after.deliveryError}`);
  after.passed = true;
  assert.deepEqual(failures, []);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
