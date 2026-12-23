import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type ConversationMessage } from "@openbot/contracts/ipc";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { TEAM_PROTOCOL_V9 } from "@openbot/contracts/team-protocol/v9";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pi-retried-answer-e2e");
const MODEL = "deepseek-flash";
const root = await mkdtemp(join(tmpdir(), "openbot-pi-retry-"));
const home = join(root, "home");
const userData = join(root, "user-data");
const piDirectory = join(root, "pi-agent");
process.env.OPENBOT_PI_PATH =
  process.env.OPENBOT_REAL_PI_PATH ??
  join(homedir(), ".config/OpenBot/provider-runtimes/pi", `${process.platform}-${process.arch}`, "1.11.0/bin/pi");
process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = piDirectory;
process.env.PI_OFFLINE = "1";
await mkdir(home);
await mkdir(piDirectory);

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const { routeAgentConversation } = await import("../src/main/team-api/route-agent-conversation");
const { decodeConversationPageFromHost } = await import("../src/main/remote-conversation-decoding");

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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function startService() {
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    preferredProvider: "deepseek",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "deepseek"),
    credentials: {
      apiKey: (provider) => (provider === "deepseek" ? "local-test-key" : null),
      customProviders: () => [],
      mcpServers: () => [
        {
          id: "text-format",
          name: "text-format",
          transport: "stdio",
          enabled: true,
          command: process.execPath,
          args: ["-e", "process.exit(1)"],
          env: [{ key: "LOG_FORMAT", value: "text" }],
          envPassthrough: [],
          workingDirectory: "",
          url: "",
          headers: [],
        },
      ],
    },
    finishCheck: false,
    cacheExpiryCompaction: () => false,
  });
  return { database, store, mailbox, agents };
}

let scenario = "first";
let attempt = 0;
let finishRetry: (() => void) | null = null;
let lastRequest = "";
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const part of req) chunks.push(part);
  if (req.method === "GET") {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const agentId = url.pathname.split("/")[3] ?? "";
    const json = (status: number, value: object | null) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
      return "handled" as const;
    };
    void routeAgentConversation(
      {
        request: req,
        response: res,
        method: "GET",
        url,
        protocol: TEAM_PROTOCOL_V9,
        capabilities: new Set(),
        member: {
          id: "test-member",
          username: "member",
          email: null,
          name: null,
          role: "member",
          createdAt: new Date().toISOString(),
          disabled: false,
        },
        token: "test",
        sessionId: "test",
        sessionExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        fromChrome: false,
        sentMessage: () => {},
        agentLevel: () => "chat",
        json,
        empty: (status) => json(status, null),
      },
      { agentId, action: "conversation-page" },
      { agents: service.agents },
    ).catch(() => json(500, null));
    return;
  }
  attempt++;
  lastRequest = Buffer.concat(chunks).toString();
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const chunk = (
    delta: Partial<{
      role: string;
      reasoning_content: string;
      content: string;
      tool_calls: { index: number; id: string; type: string; function: { name: string; arguments: string } }[];
    }>,
    finishReason: string | null = null,
  ) => {
    res.write(
      `data: ${JSON.stringify({ id: "test", object: "chat.completion.chunk", created: 1, model: MODEL, choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`,
    );
  };
  chunk({ role: "assistant", reasoning_content: "Step." });
  if (scenario === "cancel" && attempt === 2) return;
  if (scenario === "fail" && attempt > 1) {
    res.end();
    return;
  }
  const callTool = () => {
    chunk({
      tool_calls: [
        {
          index: 0,
          id: `read-${scenario}`,
          type: "function",
          function: { name: "read", arguments: JSON.stringify({ path: "example.txt" }) },
        },
      ],
    });
    chunk({}, "tool_calls");
    res.end("data: [DONE]\n\n");
  };
  if (scenario === "steer" && attempt === 2) {
    chunk({ content: "Answer steer." });
    finishRetry = () => {
      chunk({}, "stop");
      res.end("data: [DONE]\n\n");
    };
    return;
  }
  if (scenario === "steered tool" && attempt === 2) {
    chunk({ content: "Checking a file." });
    finishRetry = callTool;
    return;
  }
  if (scenario === "steered failure" && (attempt === 2 || attempt === 3)) {
    chunk({ content: "Answer steered failure." });
    if (attempt === 2) res.end();
    else finishRetry = () => res.end();
    return;
  }
  if (scenario === "failed answers" || scenario === "channel failure") {
    chunk({ content: ["Part.", `Answer ${scenario}.`, "Answer"][attempt - 1] ?? "Too many requests." });
    res.end();
    return;
  }
  if (scenario === "stopped retry" && attempt === 2) {
    chunk({ content: "Unfinished try " });
    return;
  }
  if (scenario === "tool" && attempt === 2) chunk({ content: "Checking a file." });
  else if (attempt > 1 && lastRequest.includes("Test follow-up.") && scenario.startsWith("steer"))
    chunk({ content: `Answer ${scenario} follow-up.` });
  else chunk({ content: scenario === "changed" && attempt === 1 ? "Partial." : `Answer ${scenario}.` });
  const cuts = scenario === "twice" ? 2 : scenario === "first" || scenario === "normal" ? 0 : 1;
  if (attempt <= cuts) {
    res.end();
    return;
  }
  if (scenario === "tool" && attempt === 2) {
    callTool();
    return;
  }
  chunk({}, scenario === "length" ? "length" : "stop");
  res.end("data: [DONE]\n\n");
});

const answers = (messages: readonly ConversationMessage[]) =>
  messages.filter((m) => m.author === "assistant" && m.itemType === "final_answer").map((m) => m.text);
const finishedAnswers = (messages: readonly ConversationMessage[]) =>
  answers(messages.filter((message) => message.status === "completed"));
const cases: Record<string, { attempt: number; status: string; answers: string[] }> = {};
let service = startService();
try {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await writeFile(
    join(piDirectory, "models.json"),
    JSON.stringify({ providers: { deepseek: { baseUrl: `http://127.0.0.1:${address.port}/v1` } } }),
  );
  await writeFile(
    join(piDirectory, "settings.json"),
    JSON.stringify({ retry: { enabled: true, maxRetries: 2, baseDelayMs: 700 } }),
  );
  await runCauseEffect(service.agents.initialize());
  const agent = await runCauseEffect(
    service.agents.createAgent({
      name: "Retry",
      description: "Checks a reply after an interrupted stream.",
      avatarSeed: "retry",
      avatarHue: null,
      initialMessage: "Start.",
      provider: "deepseek",
      model: MODEL,
      reasoningEffort: "high",
    }),
  );
  const idle = () =>
    service.agents.listQueue(agent.id).deliveries.every((d) => !["queued", "starting", "running"].includes(d.status));
  await waitFor("the first reply", () => attempt > 0 && idle());
  const thread = service.store.get(agent.id)?.threadId;
  assert.ok(thread);
  const expected = ["Answer first."];
  let live: string[] = [];
  let sawPartial = false;
  let streamed = "";
  service.agents.on("event", (event) => {
    if (event.type === "conversation-delta") streamed += event.delta;
    if (event.type === "conversation" && event.snapshot.agentId === agent.id) {
      live = finishedAnswers(event.snapshot.messages);
      if (live.includes("Partial.")) sawPartial = true;
    }
  });
  for (const [name, requests] of [
    ["normal", 1],
    ["cut", 2],
    ["changed", 2],
    ["twice", 3],
    ["tool", 3],
    ["steer", 3],
    ["steered wait", 2],
    ["steered tool", 3],
    ["steered failure", 4],
    ["cancel", 2],
    ["stopped retry", 2],
    ["length", 2],
    ["fail", 3],
    ["failed answers", 3],
  ] as const) {
    scenario = name;
    attempt = 0;
    const receipt = await runCauseEffect(service.agents.sendMessage({ agentId: agent.id, text: `Test ${name}.` }));
    const id = receipt.deliveries[0]?.id;
    assert.ok(id);
    const stops = name === "cancel" || name === "stopped retry";
    if (stops) {
      await waitFor(
        "the pending retry",
        () =>
          attempt === 2 && live.includes(`Answer ${name}.`) && (name === "cancel" || streamed.includes("Unfinished")),
      );
      const { activeTurnId } = await runCauseEffect(service.agents.readConversation(agent.id));
      assert.ok(activeTurnId);
      await runCauseEffect(service.agents.interrupt(agent.id, activeTurnId));
    }
    if (name.startsWith("steer")) {
      const waits = name === "steered wait";
      const finish = await waitFor("the retry", () =>
        waits ? live.includes(`Answer ${name}.`) && (() => {}) : finishRetry,
      );
      const steer = await runCauseEffect(service.agents.sendMessage({ agentId: agent.id, text: "Test follow-up." }));
      const steerId = steer.deliveries[0]?.id;
      assert.ok(steerId);
      await waitFor("the follow-up", () => service.mailbox.getDelivery(steerId)?.delivery.status === "running");
      assert.equal(attempt, waits ? 1 : name === "steered failure" ? 3 : 2, name);
      finish();
      finishRetry = null;
    }
    const status = await waitFor(name, () => idle() && service.mailbox.getDelivery(id)?.delivery.status);
    const stored = answers(service.database.readConversationPage(agent.id, thread, { type: "latest" }, 200).messages);
    cases[name] = { attempt, status, answers: stored };
    assert.equal(attempt, requests, name);
    assert.equal(status, name.startsWith("fail") ? "failed" : stops ? "interrupted" : "completed", name);
    const answersBoth = name.startsWith("steered ");
    if (!answersBoth) expected.push(`Answer ${name}.`);
    if (name.startsWith("steer")) {
      expected.push(`Answer ${name} follow-up.`);
      assert.ok(lastRequest.includes(`Test ${name}.`), name);
      assert.equal(lastRequest.includes(`Answer ${name}.`), !answersBoth, name);
    }
    assert.deepEqual(stored, expected, name);
    assert.deepEqual(live, expected, name);
  }
  assert.ok(sawPartial);
  const person = { id: "local", name: "Alex" };
  const channelAnswers: Record<string, string[]> = {};
  for (const name of ["channel", "channel failure"]) {
    scenario = name;
    attempt = 0;
    const channelId = randomUUID();
    const posts = () =>
      service.agents.channels.store
        .messages(channelId)
        .filter(({ author, message }) => author.kind === "agent" && message.itemType === "final_answer");
    const shown = new Set<string>();
    service.agents.on("event", () => {
      for (const { message } of posts()) shown.add(message.text);
    });
    await runCauseEffect(
      service.agents.channels.command(
        {
          type: "save",
          operationId: randomUUID(),
          channelId,
          draft: { name, title: "", instructions: "", members: [{ agentId: agent.id }], leadAgentId: agent.id },
        },
        person,
      ),
    );
    await runCauseEffect(
      service.agents.channels.command(
        {
          type: "send",
          operationId: randomUUID(),
          channelId,
          text: `Test ${name}.`,
          recipientAgentId: null,
          replyToMessageId: null,
          attachmentDraftIds: [],
        },
        person,
      ),
    );
    const state = name === "channel" ? "completed" : "failed";
    await waitFor(name, () => service.agents.channels.store.tasks(channelId).some((task) => task.state === state));
    channelAnswers[name] = posts().map(({ message }) => message.text);
    assert.deepEqual(channelAnswers[name], [`Answer ${name}.`], name);
    assert.deepEqual([...shown], [`Answer ${name}.`], name);
  }
  const session = service.database.activeProviderSession(thread, "deepseek");
  assert.ok(session);
  const items = service.database
    .stagedProviderHistoryTurns(session.id)
    .flatMap(({ turnId }) =>
      service.database
        .stagedProviderHistoryItems({ sessionId: session.id, turnId, afterIndex: -1, limit: 100 })
        .map((row) => row.item),
    );
  const history = items.filter((item) => item.phase === "final_answer").map((item) => item.text);
  assert.deepEqual(history.sort(), [...expected].sort());
  assert.ok(items.some((item) => item.type === "dynamicToolCall" && item.id === "read-tool"));
  await runCauseEffect(service.agents.stop());
  service.database.close();
  service = startService();
  await runCauseEffect(service.agents.initialize());
  await waitFor("Pi history import", () => service.database.providerHistoryImport(session.id)?.state === "complete");
  const reopened = answers((await runCauseEffect(service.agents.readConversation(agent.id))).messages);
  assert.deepEqual(reopened, expected);
  const response = await fetch(
    `http://127.0.0.1:${address.port}${TEAM_API_ROUTES.agent.conversationPage(agent.id)}?limit=100`,
  );
  assert.equal(response.status, 200);
  const joined = answers(decodeConversationPageFromHost(await response.json()).messages);
  assert.deepEqual(joined, expected);
  await mkdir(OUT, { recursive: true });
  await writeFile(
    join(OUT, "report.json"),
    JSON.stringify({ cases, channelAnswers, sawPartial, history, reopened, joined }, null, 2),
  );
  process.stdout.write(`PASS ${OUT}\n`);
} finally {
  await runCauseEffect(service.agents.stop());
  service.database.close();
  server.close();
  await rm(root, { recursive: true, force: true });
}
