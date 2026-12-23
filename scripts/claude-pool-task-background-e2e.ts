import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { AGENT_PROVIDERS, DEFAULT_PROVIDER_ACCOUNT_ID, defaultProviderModel } from "@openbot/contracts/ipc";
import { TRANSLATED_LOCALES } from "@openbot/i18n";
import { localizeSourceText } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import type { AppServerNotification, AppServerRequest, RequestId, ResponseDecoder } from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-pool-task-background-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-claude-pool-task-background-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const processLog = join(root, "claude-processes.jsonl");
const claudeExecutable = join(root, "claude");
const CLAUDE_MODEL = defaultProviderModel("claude");
const BACKGROUND = "START-BACKGROUND-WORK";
const LIMIT_RESETS_AT = Math.ceil(Date.now() / 60_000) * 60 + 3 * 3_600;

process.env.HOME = home;
process.env.OPENBOT_CLAUDE_PATH = claudeExecutable;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { ProviderAccountStore } = await import("../src/backend/agent/provider-account-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { chatFailureReason } = await import("../src/backend/messaging/messaging-types");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const STAND_IN_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("2.1.302 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const log = (entry) => fs.appendFileSync(${JSON.stringify(processLog)}, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
log({ event: "start", sessionId, configDir: process.env.CLAUDE_CONFIG_DIR ?? null });
let exited = false;
const exit = (reason) => {
  if (exited) return;
  exited = true;
  log({ event: "exit", reason });
  process.exit(0);
};
process.on("SIGTERM", () => exit("SIGTERM"));
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (text) => {
  write({ type: "assistant", message: { id: "msg_" + process.pid + "_" + randomUUID(), type: "message", role: "assistant",
    model: ${JSON.stringify(CLAUDE_MODEL)}, content: [{ type: "text", text }], stop_reason: null,
    usage: { input_tokens: 1, output_tokens: 1 } }, parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
  write({ type: "result", subtype: "success", is_error: false, result: text, session_id: sessionId, uuid: randomUUID(),
    duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 },
    permission_denials: [] });
};
const accountName = process.env.CLAUDE_CONFIG_DIR ? require("node:path").basename(process.env.CLAUDE_CONFIG_DIR) : "default";
const refuse = () => {
  const text = "You've hit your 5-hour limit";
  const info = { status: "rejected", rateLimitType: "five_hour", resetsAt: ${LIMIT_RESETS_AT} };
  write({ type: "rate_limit_event", rate_limit_info: info, session_id: sessionId, uuid: randomUUID() });
  write({ type: "assistant", error: "rate_limit", api_error: "usage_limit_reached", api_error_params: { rate_limit_info: info },
    message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model: ${JSON.stringify(CLAUDE_MODEL)},
      content: [{ type: "text", text }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
    parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
  write({ type: "result", subtype: "success", is_error: true, result: text, session_id: sessionId, uuid: randomUUID(),
    duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 },
    permission_denials: [] });
};
let background = false;
let finished = false;
setInterval(() => {
  if (!background || finished || !fs.existsSync(${JSON.stringify(root)} + "/finish-" + process.pid)) return;
  finished = true;
  write({ type: "system", subtype: "task_notification", task_id: "bg-" + process.pid, status: "completed",
    summary: "Done.", output_file: "", session_id: sessionId, uuid: randomUUID() });
  write({ type: "system", subtype: "background_tasks_changed", tasks: [], session_id: sessionId, uuid: randomUUID() });
  answer("Background work done.");
  log({ event: "background-ended" });
}, 25).unref();
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\\n");
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request")
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: {} } });
    else if (message.type === "user" && line.includes(${JSON.stringify(BACKGROUND)}) && !background) {
      background = true;
      log({ event: "background-started" });
      answer("Started.");
      write({ type: "system", subtype: "background_tasks_changed", tasks: [{ id: "bg-" + process.pid, type: "local_agent" }],
        session_id: sessionId, uuid: randomUUID() });
    } else if (message.type === "user" && fs.existsSync(${JSON.stringify(root)} + "/limit-" + accountName)) refuse();
    else if (message.type === "user") answer("Done.");
  }
});
process.stdin.on("end", () => exit("stdin"));
`;

const flag = (kind: "limit" | "signed-out", account: string) => join(root, `${kind}-${account}`);

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string, origin?: DiagnosticOrigin];
}

class ClaudeStandIn extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = "claude";
  readonly contextCompaction = "native";
  readonly #real: InstanceType<typeof ClaudeAgentClient>;
  readonly readHistory: ReadProviderHistory;
  readonly #accountName: string;

  constructor(cli: ClaudeCliInfo, accountEnvironment?: Readonly<Record<string, string>>) {
    super();
    this.#accountName = basename(accountEnvironment?.CLAUDE_CONFIG_DIR ?? DEFAULT_PROVIDER_ACCOUNT_ID);
    this.#real = accountEnvironment
      ? new ClaudeAgentClient(
          cli,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          () => accountEnvironment,
        )
      : new ClaudeAgentClient(cli);
    this.readHistory = this.#real.readHistory;
    this.#real.on("notification", (notification) => this.emit("notification", notification));
    this.#real.on("request", (request) => this.emit("request", request));
    this.#real.on("diagnostic", (message) => this.emit("diagnostic", message));
    this.#real.on("exit", (error) => this.emit("exit", error));
  }

  get running(): boolean {
    return this.#real.running;
  }

  start(): void {
    this.#real.start();
  }

  stop() {
    return this.#real.stop();
  }

  canReleaseProcess = () => this.#real.canReleaseProcess();

  holdsBackgroundWork(threadId: string) {
    return this.#real.holdsBackgroundWork(threadId);
  }

  releaseThread(externalThreadId: string) {
    return this.#real.releaseThread(externalThreadId);
  }

  releaseIdleThreads() {
    return this.#real.releaseIdleThreads();
  }

  request<T>(method: string, params: unknown, decoder: ResponseDecoder<T>, timeoutMs?: number) {
    if (!this.#real.running) return this.#real.request(method, params, decoder, timeoutMs);
    switch (method) {
      case "account/read":
        return providerSync(() =>
          decoder({
            account: existsSync(flag("signed-out", this.#accountName))
              ? null
              : { type: "claude", email: "claude@example.com" },
          }),
        );
      case "account/rateLimits/read":
        return providerSync(() =>
          decoder({ rateLimits: { limitId: "claude", primary: null, secondary: null }, rateLimitsByLimitId: null }),
        );
      case "model/list":
        return providerSync(() => decoder({ data: [{ model: CLAUDE_MODEL, displayName: "Claude" }] }));
      default:
        return this.#real.request(method, params, decoder, timeoutMs);
    }
  }

  notify(): void {
    this.#real.notify();
  }

  respond(id: RequestId, result: unknown): void {
    this.#real.respond(id, result);
  }

  respondError(id: RequestId, error: Parameters<AgentClient["respondError"]>[1]): void {
    this.#real.respondError(id, error);
  }
}

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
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

interface ProcessEntry {
  pid: number;
  event: "start" | "exit" | "background-started" | "background-ended";
  sessionId?: string;
  configDir?: string | null;
}

interface Step {
  name: string;
  account: string;
  passed: boolean;
}

const report: { steps: Step[]; processes: ProcessEntry[]; passed: boolean; texts?: string[]; error?: string } = {
  steps: [],
  processes: [],
  passed: false,
};

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

async function waitForAsync(label: string, read: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await read())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function entries(): ProcessEntry[] {
  if (!existsSync(processLog)) return [];
  return completeLines(readFileSync(processLog, "utf8"))
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function live(): number[] {
  const exited = new Set(entries().flatMap((entry) => (entry.event === "exit" ? [entry.pid] : [])));
  return entries()
    .filter((entry) => entry.event === "start" && !exited.has(entry.pid))
    .map((entry) => entry.pid);
}

await writeFile(claudeExecutable, STAND_IN_CLAUDE, { mode: 0o755 });
const accounts = new ProviderAccountStore(
  join(userData, "openbot-provider-accounts-v1.json"),
  join(root, "provider-accounts"),
);
await runCauseEffect(accounts.load());
const second = await runCauseEffect(accounts.create("claude"));
assert.ok(second, "The second Claude account was not created.");
const third = await runCauseEffect(accounts.create("claude"));
assert.ok(third, "The third Claude account was not created.");
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const claudeClients: ClaudeStandIn[] = [];
const agents = new AgentService({
  store,
  mailbox,
  browser,
  providerAccounts: accounts,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  clientFactory: (_provider, cli, _confinement, accountEnvironment) => {
    const client = new ClaudeStandIn(cli, accountEnvironment);
    claudeClients.push(client);
    return client;
  },
});

const accountOf = (agentId: string) => store.get(agentId)?.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
const idle = (agentId: string) =>
  agents
    .listQueue(agentId)
    .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));

function step(name: string, agentId: string, check: () => void): void {
  const entry: Step = { name, account: accountOf(agentId), passed: false };
  report.steps.push(entry);
  check();
  entry.passed = true;
}

async function create(name: string) {
  const agent = await runCauseEffect(
    agents.createAgent({
      name,
      description: name,
      avatarSeed: name.toLowerCase(),
      avatarHue: null,
      initialMessage: "Hello.",
      provider: "claude",
      model: CLAUDE_MODEL,
    }),
  );
  await waitFor(`${name}'s first turn to end`, () => idle(agent.id));
  return agent.id;
}

async function send(agentId: string, text: string) {
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId, "The message has no delivery.");
  const status = await waitFor("the message to end", () => {
    const value = mailbox.getDelivery(deliveryId)?.delivery.status;
    return value === "completed" || value === "failed" || value === "interrupted" ? value : null;
  });
  assert.equal(status, "completed", mailbox.getDelivery(deliveryId)?.delivery.error ?? status);
}

const claudeAccount = (accountId: string) =>
  agents
    .getStatus()
    .providers?.find((row) => row.id === "claude")
    ?.accounts?.find((account) => account.id === accountId);

async function failedSend(agentId: string, text: string): Promise<string> {
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId, "The message has no delivery.");
  const delivery = await waitFor(`"${text}" to fail`, () => {
    const value = mailbox.getDelivery(deliveryId)?.delivery;
    return value && ["failed", "completed", "interrupted"].includes(value.status) ? value : null;
  });
  assert.equal(delivery.status, "failed");
  assert.equal(accountOf(agentId), DEFAULT_PROVIDER_ACCOUNT_ID);
  return delivery.error ?? "";
}

async function failedChannelTask(agentId: string): Promise<string> {
  const channelId = randomUUID();
  const author = { id: "local", name: "Alex" };
  const operation = () => ({ channelId, operationId: randomUUID() });
  const draft = { name: "Pool", title: "", instructions: "", leadAgentId: agentId, members: [{ agentId }] };
  await runCauseEffect(agents.channels.command({ ...operation(), type: "save", draft }, author));
  const target = { recipientAgentId: agentId, replyToMessageId: null, attachmentDraftIds: [] };
  await runCauseEffect(agents.channels.command({ ...operation(), type: "send", text: "Work.", ...target }, author));
  const assignment = await waitFor("the channel work to fail", () =>
    agents.channels.store.assignments(channelId).find((entry) => {
      const status = entry.deliveryId ? mailbox.getDelivery(entry.deliveryId)?.delivery.status : null;
      return status === "failed";
    }),
  );
  return JSON.stringify([assignment, agents.channels.store.tasks(channelId)]);
}

async function signedOutPoolSteps(secondId: string, thirdId: string) {
  const pool = (leftOut: string[]) => runCauseEffect(agents.setProviderAccountPool("claude", true, leftOut));
  const refresh = () => runCauseEffect(agents.refreshProviders({ automatic: false }));
  await runCauseEffect(agents.setProviderAccountPool("claude", false, []));
  await refresh();
  await waitFor("the third account to connect", () => claudeAccount(thirdId)?.state === "connected");
  const lead = await create("Lead");
  const healthy = await create("Healthy");
  const limited = await create("Limited");
  const spent = await create("Spent");
  writeFileSync(flag("signed-out", DEFAULT_PROVIDER_ACCOUNT_ID), "");
  await refresh();
  await waitFor("the default account to sign out", () => claudeAccount("default")?.state === "signed-out");
  await pool([]);
  await send(healthy, "Use the pool.");
  step("a signed-out pool agent moves to an account that is ready", healthy, () =>
    assert.notEqual(accountOf(healthy), DEFAULT_PROVIDER_ACCOUNT_ID),
  );
  await runCauseEffect(agents.setProviderAccountPool("claude", false, []));

  for (const [agentId, account] of [
    [limited, secondId],
    [spent, thirdId],
  ] as const) {
    writeFileSync(flag("limit", account), "");
    await runCauseEffect(agents.updateAgent({ agentId, providerAccountId: account }));
    await runCauseEffect(agents.sendMessage({ agentId, text: "Reach the limit." }));
    await waitFor("an added account to reach its limit", () =>
      agents.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agentId && limit.resetsAt !== null),
    );
  }
  const texts: string[] = [];
  const explain = async (name: string, leftOut: string[], expected: RegExp) => {
    await pool(leftOut);
    const text = await failedSend(lead, name);
    texts.push(text);
    step(name, lead, () => assert.match(text, expected));
  };
  const utc = new Date((LIMIT_RESETS_AT + 60) * 1_000).toISOString().replace("T", " ").slice(0, 16);
  await explain(
    "a signed-out pool agent names left-out accounts",
    [secondId, thirdId],
    /^Account 1 of Claude is signed out\. Every other account is left out of the pool\./u,
  );
  await explain(
    "a signed-out pool agent names the usage limit and its reset time",
    [],
    new RegExp(
      `^Account 1 of Claude is signed out\\. Every other account is at its usage limit\\..*after ${utc} UTC\\.$`,
      "u",
    ),
  );
  step("the limit of another account is not saved for the signed-out account", lead, () =>
    assert.ok(!agents.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === lead)),
  );
  await explain(
    "a signed-out pool agent names both reasons",
    [thirdId],
    /The other accounts are left out of the pool or at their usage limit\./u,
  );
  await runCauseEffect(agents.renameProviderAccount("claude", DEFAULT_PROVIDER_ACCOUNT_ID, "Weekly limit resets soon"));
  await explain(
    "an account name that reads like a limit does not queue the message again",
    [],
    /^The Claude account "Weekly limit resets soon" is signed out\./u,
  );
  await runCauseEffect(agents.renameProviderAccount("claude", DEFAULT_PROVIDER_ACCOUNT_ID, "W".repeat(60)));
  await explain("a long account name is cut", [], /^The Claude account "W{39}…" is signed out\./u);
  await runCauseEffect(agents.renameProviderAccount("claude", DEFAULT_PROVIDER_ACCOUNT_ID, "ana@example.com"));
  await explain("an account name with an email address is not shown", [], /^Account 1 of Claude is signed out\./u);
  step("WhatsApp keeps its sign-in text", lead, () =>
    assert.equal(chatFailureReason(texts.at(-1)), "Your Claude sign-in expired. Sign in again to continue."),
  );
  const channelText = await failedChannelTask(lead);
  step("a channel shows the same reason", lead, () =>
    assert.match(channelText, /Every other account is at its usage/u),
  );

  assert.ok(await runCauseEffect(accounts.create("claude")), "The unchecked Claude account was not created.");
  await explain(
    "an account that is not connected gives the neutral reason",
    [],
    /No other account in the pool is ready\./u,
  );

  await runCauseEffect(agents.setProviderAccountPool("claude", false, []));
  const alone = await failedSend(lead, "Pool off.");
  step("without a pool the sign-in text stays the same", lead, () =>
    assert.equal(alone, "Connect Claude to continue."),
  );

  step("each language shows a full text with the local reset time", lead, () => {
    for (const locale of TRANSLATED_LOCALES)
      for (const text of texts) {
        const shown = userErrorMessage(text, "fallback", locale);
        assert.ok(shown.length <= 300, `${locale}: ${shown.length} characters`);
        assert.ok(!shown.includes(`${utc} UTC`), `${locale}: ${shown}`);
        assert.ok(locale === "en" || shown !== text, `${locale} shows English.`);
        assert.equal(shown, localizeSourceText(text, locale));
      }
  });
  report.texts = texts;
}

try {
  await runCauseEffect(agents.initialize());
  await waitFor("the second Claude account to connect", () =>
    agents
      .getStatus()
      .providers?.find((row) => row.id === "claude")
      ?.accounts?.some((candidate) => candidate.id === second.id && candidate.state === "connected"),
  );
  const worker = await create("Worker");
  const neighbor = await create("Neighbor");
  assert.equal(accountOf(worker), DEFAULT_PROVIDER_ACCOUNT_ID);
  assert.equal(accountOf(neighbor), DEFAULT_PROVIDER_ACCOUNT_ID);

  const task = await runCauseEffect(agents.startTask({ agentId: worker, text: `${BACKGROUND} in a task.` }));
  await waitFor("the task turn to end", () => idle(worker));
  const session = await waitFor("the task's provider session", () =>
    store.database.listProviderSessions(task.threadId).find((candidate) => candidate.state === "active"),
  );
  const started = await waitFor("the task's background work to start", () =>
    entries().find(
      (entry) =>
        entry.event === "start" &&
        entry.sessionId === session.externalSessionId &&
        entries().some((other) => other.pid === entry.pid && other.event === "background-started"),
    ),
  );
  assert.equal(accountOf(worker), DEFAULT_PROVIDER_ACCOUNT_ID);
  await runCauseEffect(accounts.setPool("claude", { leftOut: [third.id], strategy: "spread" }));

  await send(worker, "A new message in the main chat.");
  step("a pool move waits while a task runs background work", worker, () => {
    assert.equal(accountOf(worker), DEFAULT_PROVIDER_ACCOUNT_ID, "The agent moved while its task ran background work.");
    assert.ok(live().includes(started.pid), "The process of the task's background work stopped.");
  });

  writeFileSync(join(root, `finish-${started.pid}`), "");
  await waitFor("the background work to end", () =>
    entries().some((entry) => entry.pid === started.pid && entry.event === "background-ended"),
  );
  await waitFor("the task to settle", () => idle(worker));
  await waitFor("Claude's turn for the background result to end", () =>
    (() => {
      const conversation = agents.readTask(worker, task.id);
      return (
        conversation.activeTurnId === null && JSON.stringify(conversation.messages).includes("Background work done.")
      );
    })(),
  );
  await waitForAsync("Claude to read the background result", async () => {
    for (const client of claudeClients)
      if (await runCauseEffect(client.holdsBackgroundWork(session.externalSessionId))) return false;
    return true;
  });
  await send(worker, "Another message after the background work.");
  step("the pool move runs after the background work ends", worker, () => {
    assert.equal(accountOf(worker), second.id, "The agent did not move after its background work ended.");
  });
  await signedOutPoolSteps(second.id, third.id);
  report.passed = report.steps.every((entry) => entry.passed);
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  report.processes = entries();
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  for (const entry of report.steps) process.stdout.write(`${entry.passed ? "PASS" : "FAIL"} ${entry.name}\n`);
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
