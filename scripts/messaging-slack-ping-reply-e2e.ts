import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentEvent } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { sourceText, sourceTranslateFor } from "@openbot/i18n/source";
import { Effect, Scope } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { type MessagingCredentials, MessagingService } from "../src/backend/messaging/messaging-service";
import type {
  MessagingAdapter,
  MessagingDriver,
  MessagingIngress,
  TransportSink,
} from "../src/backend/messaging/messaging-types";
import { slackDriver } from "../src/backend/messaging/slack/slack-driver";
import { slackInboundMessage } from "../src/backend/messaging/slack/slack-events";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import { WorkflowGitHubStore } from "../src/backend/workflows/workflow-github-store";
import { WorkflowRunStore } from "../src/backend/workflows/workflow-run-store";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";
import { workflowScheduleDueAt } from "../src/backend/workflows/workflow-triggers";
import { createWorkflows } from "../src/backend/workflows/workflows";

const OUT = resolve(import.meta.dirname, "../.openbot-build/messaging-slack-ping-reply-e2e");
const REPORT = join(OUT, "report.json");
const root = await mkdtemp(join(tmpdir(), "openbot-slack-ping-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const WORKSPACE = "T-ping-e2e";
const BOT = "UBOT";
const BOT_ID = "BBOT";
const OTHER_APP_BOT_ID = "BOTHERAPP";
const CHANNEL = "C-design";
const PINGED = "UANNA";
const OTHER = "UTOM";
const MENTIONER = "UMIA";

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { steps: Step[]; passed: boolean; unverified: string[] } = {
  steps: [],
  passed: false,
  unverified: [
    "The real Slack Web API and the Signal relay: a fake Slack adapter and transport stand in for them.",
    "The quiet answer (NO_REPLY) of a real turn: a turn needs a signed-in provider, so no turn runs here.",
  ],
};

async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  const entry: Step = { name, passed: false };
  report.steps.push(entry);
  try {
    entry.detail = await run();
    entry.passed = true;
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error);
    throw error;
  }
}

async function waitFor<T>(what: string, read: () => T | null | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== null && value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((done) => setTimeout(done, 20));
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

const ingress: MessagingIngress = {
  acquire: () => () => {},
  state: () => "online",
  onState: () => () => {},
  handle: () => {},
  telegram: { available: () => false, call: unused, download: unused, upload: unused },
  reconnect: () => {},
  discord: unused,
  onDiscordRoutes: () => () => {},
  onLinkedRoutes: () => () => {},
};

const calls: { method: string; text?: string }[] = [];
let nextTs = 1_700_000_000;
function ts(): string {
  nextTs += 1;
  return `${nextTs}.000100`;
}

function posted(method: string, text: string): string {
  calls.push({ method, text });
  return ts();
}
let sink: TransportSink | null = null;
let heldPost: Promise<void> | null = null;
let agentEvent: ((event: AgentEvent) => void) | null = null;

const adapter: MessagingAdapter = {
  platform: "slack",
  identify: () =>
    Effect.succeed({
      workspaceId: WORKSPACE,
      workspaceName: "Acme",
      botUserId: BOT,
      appId: "A-ping-e2e",
      missingScopes: [],
    }),
  post: (_target, body) =>
    Effect.gen(function* () {
      const messageId = posted("post", body.text);
      const held = heldPost;
      if (held) yield* Effect.promise(() => held);
      return messageId;
    }),
  edit: (_target, id, body) =>
    Effect.sync(() => {
      calls.push({ method: "edit", text: body.text });
      return id;
    }),
  remove: () => Effect.sync(() => void calls.push({ method: "remove" })),
  postPrivate: unused,
  react: (_target, messageId, reaction, on) =>
    Effect.sync(() => void calls.push({ method: "react", text: `${messageId}:${reaction}:${on}` })),
  postAnswer: (_target, markdown) => Effect.sync(() => posted("postAnswer", markdown)),
  upload: unused,
  history: () => Effect.succeed([]),
  recent: unused,
  download: unused,
  authorName: (userId) => Effect.succeed(userId === PINGED ? "Anna" : "Tom"),
  placeName: () => Effect.succeed("#design"),
  places: unused,
  mention: (userId) => `<@${userId}>`,
};

const driver: MessagingDriver = {
  platform: "slack",
  requiredCredential: "botToken",
  createAdapter: () => adapter,
  createTransport: () => ({
    start: (started) => {
      sink = started;
      started.state("connected");
    },
    reconnect: () => {},
    stop: () => Effect.void,
  }),
};

function memoryCredentials(): MessagingCredentials {
  const values = new Map<string, Record<string, string>>();
  return {
    keys: () => [...values.keys()],
    status: (connectionId) => (values.has(connectionId) ? "saved" : "missing"),
    get: (connectionId) => values.get(connectionId) ?? null,
    set: (connectionId, value) => Effect.sync(() => void values.set(connectionId, value)),
    clear: (connectionId) => Effect.sync(() => void values.delete(connectionId)),
    retain: (connectionIds) =>
      Effect.sync(() => {
        for (const key of values.keys()) if (!connectionIds.has(key)) values.delete(key);
      }),
  };
}

function event(type: "message" | "app_mention", user: string, threadTs: string | undefined, text: string) {
  return slackInboundMessage(
    {
      type: "event_callback",
      team_id: WORKSPACE,
      event: { type, channel: CHANNEL, channel_type: "channel", user, ts: ts(), thread_ts: threadTs, text },
    },
    WORKSPACE,
    BOT,
    BOT_ID,
  );
}

function deliver(message: ReturnType<typeof event>): string {
  assert.ok(message, "The Slack event parser dropped a message that addresses OpenBot.");
  assert.ok(sink, "The Slack transport did not start.");
  sink.message(message);
  return message.dedupKey;
}

const credentials = memoryCredentials();
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
await runCauseEffect(sidebar.initialize());
await runCauseEffect(store.initialize());
await runCauseEffect(mailbox.initialize());
const agents = new AgentService({ store, mailbox, browser, sidebarLayout: sidebar });
const record = agents.messaging.store.ensureConnection("slack", WORKSPACE, "Acme");
agents.messaging.store.updateConnection(record.connectionId, { enabled: true });
await runCauseEffect(credentials.set(record.connectionId, { botToken: "fake-bot-token-for-ping-e2e" }));
const messaging = new MessagingService({
  locale: () => "pt",
  threads: agents.messaging,
  agents: {
    listAgents: () => agents.listAgents(),
    respondToApproval: (input) => agents.respondToApproval(input),
    approvalExecutionThreadId: (requestId) => agents.approvalExecutionThreadId(requestId),
    onEvent: (listener) => {
      agentEvent = listener;
      return () => {
        agentEvent = null;
      };
    },
    createAgentProfile: (input) => agents.createAgentProfile(input),
    createMemory: (input) => agents.createMemory(input),
    ensureDeletable: (agentId) => agents.ensureAgentDeletable(agentId),
    deleteAgent: (agentId) => agents.deleteAgent(agentId),
    sidebarChatIds: () => agents.sidebarChatIds(),
  },
  credentials,
  drivers: [driver],
  downloadsRoot: join(userData, "messaging-downloads"),
  ingress,
  sidebar,
});

const pingRows = () =>
  database.connection
    .prepare("SELECT thread_key, user_id, agent_id, text FROM projection_messaging_pings ORDER BY user_id")
    .all()
    .map((row) => ({ ...row }));
const delivery = (dedupKey: string) => mailbox.deliveryForKey(`messaging:${record.connectionId}:${dedupKey}`);

async function post(agentId: string, text: string): Promise<{ messageId: string }> {
  const response = await runCauseEffect(
    agents.messaging.outboundTool(
      agentId,
      { threadId: `thread-${agentId}`, turnId: `turn-${agentId}` },
      "messaging_post",
      { connection: record.connectionId, place: CHANNEL, text },
      () => Effect.succeed([]),
    ),
  );
  const item = response.contentItems[0];
  assert.ok(item && "text" in item, "The post has no tool result.");
  const result = JSON.parse(item.text);
  assert.ok(isDynamicRecord(result) && isString(result.messageId), `The post failed: ${item.text}`);
  assert.equal(result.ping, undefined, "The tool result shows the pinged people to the agent.");
  return { messageId: result.messageId };
}

try {
  await runCauseEffect(messaging.start());
  const orchestrator = await runCauseEffect(messaging.addOrchestrator("slack", { workspaceId: WORKSPACE }));
  const research = await runCauseEffect(
    agents.createAgentProfile({ name: "Research", description: "", avatarSeed: "research", avatarHue: null }),
  );
  let thread = "";
  let dropped = "";

  await step("Slack translates the status and keeps a matching answer unchanged", async () => {
    const input = event("app_mention", MENTIONER, undefined, `<@${BOT}> status test`);
    assert.ok(input);
    const key = deliver(input);
    const request = await waitFor("a Slack request", () => delivery(key));
    const link = agents.messaging.store.linkByKey(record.connectionId, CHANNEL, input.threadKey);
    assert.ok(link);
    const turn = { agentId: link.agentId, threadId: link.threadId, turnId: "status-test" };
    const scope = Effect.runSync(Scope.make());
    await runCauseEffect(mailbox.markStarting(request.delivery.id));
    agents.messaging.event({ type: "turn-started", ...turn }, scope);
    const working = sourceTranslateFor("pt")("status.messaging.working");
    await waitFor("the Portuguese status", () => calls.find((call) => call.text === working));
    const answer = sourceText("status.messaging.working");
    const snapshot = database.readConversation(link.agentId, link.threadId);
    snapshot.messages.push({
      id: "status-answer",
      turnId: turn.turnId,
      author: "assistant",
      text: answer,
      createdAt: new Date().toISOString(),
      status: "completed",
    });
    database.persistStreamingMessage({ snapshot, messageId: "status-answer", eventType: "item.completed" });
    await runCauseEffect(mailbox.markTerminal(request.delivery.id, "completed", null));
    agents.messaging.event({ type: "turn-completed", ...turn, status: "completed" }, scope);
    await waitFor("the original answer", () =>
      calls.find((call) => call.method === "postAnswer" && call.text === answer),
    );
    return { working, answer };
  });

  await step("an approval answered on the host while its Slack post is on the way shows as answered", async () => {
    const link = agents.messaging.store.links(orchestrator.agentId)[0];
    assert.ok(link && agentEvent);
    const release = Promise.withResolvers<void>();
    heldPost = release.promise;
    const command = "ls held-approval";
    const answered = sourceTranslateFor("pt")("status.messaging.answeredOnHost");
    try {
      agentEvent({
        type: "approval",
        approval: {
          requestId: "held-approval",
          agentId: link.agentId,
          threadId: link.threadId,
          turnId: "held-turn",
          kind: "command",
          command,
          cwd: null,
          reason: null,
          grantRoot: null,
          permissions: null,
        },
      });
      await waitFor("the approval post", () =>
        calls.find((call) => call.method === "post" && call.text?.includes(command)),
      );
      agentEvent({
        type: "agent-input-resolved",
        agentId: link.agentId,
        requestId: "held-approval",
        kind: "approval",
      });
    } finally {
      heldPost = null;
      release.resolve();
    }
    const edits = () => calls.filter((call) => call.method === "edit" && call.text?.includes(command));
    await waitFor("the edit that removes the buttons", () => edits()[0]);
    assert.equal(edits().length, 1);
    assert.ok(edits()[0]?.text?.endsWith(answered));
    return { answered };
  });

  await step("a long Slack thread gives its first message and its newest messages as context", async () => {
    const root = "1700000000.000100";
    const at = (index: number) => `${1_700_000_000 + index}.000100`;
    const thread = Array.from({ length: 451 }, (_, index) => ({
      ts: at(index),
      user: OTHER,
      text: `message ${index}`,
    }));
    const requests: { oldest: string | null; cursor: string | null }[] = [];
    let limitedAfterFirstPage = false;
    const server = createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      const params = new URLSearchParams(body);
      const send = (value: unknown) => response.end(JSON.stringify(value));
      response.setHeader("content-type", "application/json");
      if (request.url === "/api/users.info") return send({ ok: true, user: { profile: { display_name: "Tom" } } });
      assert.equal(request.url, "/api/conversations.replies");
      const cursor = params.get("cursor");
      requests.push({ oldest: params.get("oldest"), cursor });
      if (cursor && limitedAfterFirstPage) {
        response.writeHead(429, { "retry-after": "60" });
        return send({ ok: false, error: "ratelimited" });
      }
      const oldest = Number(params.get("oldest") ?? "0");
      const latest = Number(params.get("latest"));
      const range = thread.filter(
        (message) => message.ts !== root && Number(message.ts) > oldest && Number(message.ts) < latest,
      );
      const start = Number(cursor ?? "0");
      const end = start + Number(params.get("limit"));
      return send({
        ok: true,
        messages: [thread[0], ...range.slice(start, end)],
        has_more: end < range.length,
        response_metadata: { next_cursor: end < range.length ? String(end) : "" },
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const slack = slackDriver({ origin: `http://127.0.0.1:${address.port}` }).createAdapter(
        { botToken: "fake-bot-token-for-history-e2e" },
        { connectionId: "history", rateLimited: () => {} },
      );
      const read = async (after: string | null) =>
        (await runCauseEffect(slack.history(CHANNEL, root, after, at(450)))).map((entry) => entry.text);
      const all = await read(null);
      assert.equal(all.length, 100);
      assert.deepEqual([all[0], all[1], all.at(-1)], ["message 0", "message 351", "message 449"]);
      const later = await read(at(200));
      assert.equal(later.length, 100);
      assert.deepEqual([later[0], later.at(-1)], ["message 350", "message 449"]);
      limitedAfterFirstPage = true;
      const limited = await read(null);
      assert.deepEqual([limited[0], limited.at(-1)], ["message 0", "message 200"]);
      return { requests, first: all[0], newest: all.at(-1), withRateLimit: limited.at(-1) };
    } finally {
      server.close();
    }
  });

  await step("a post with a live mention records the person; other posts record nobody", async () => {
    await post(research.id, "Weekly report, no question. Ask `<@UCODE>` or see [<@ULINK>](https://e.x).");
    assert.deepEqual(pingRows(), [], "A post with no live mention recorded a ping.");
    const pinged = await post(research.id, `<@${PINGED}> which logo do we ship: A or B?`);
    thread = pinged.messageId;
    assert.deepEqual(pingRows(), [
      {
        thread_key: thread,
        user_id: PINGED,
        agent_id: research.id,
        text: `<@${PINGED}> which logo do we ship: A or B?`,
      },
    ]);
    return { thread, pings: pingRows() };
  });

  await step("a reply without a mention from a person who was not pinged reaches no agent", async () => {
    const before = calls.length;
    dropped = deliver(event("message", OTHER, thread, "nice"));
    assert.equal(delivery(dropped), null, "A reply of a person who was not pinged reached an agent.");
    assert.equal(agents.messaging.store.linkByKey(record.connectionId, CHANNEL, thread), null);
    assert.deepEqual(calls.slice(before), [], "OpenBot answered a reply that does not address it.");
    return { ignored: true };
  });

  await step("the pinged person's reply reaches the Orchestrator with the post as context", async () => {
    const key = deliver(event("message", PINGED, thread, "B, the blue one."));
    const queued = await waitFor("the delivery of the pinged person's reply", () => delivery(key));
    assert.equal(delivery(dropped), null, "A reply of a person who was not pinged reached an agent.");
    const link = agents.messaging.store.linkByKey(record.connectionId, CHANNEL, thread);
    assert.ok(link, "The thread has no link after the reply.");
    assert.equal(link.agentId, orchestrator.agentId, "The reply did not go to the Slack Orchestrator.");
    const origin = mailbox.messagingOrigin(queued.delivery.id);
    assert.deepEqual(origin?.replyTo, {
      authorName: "OpenBot, a post by your teammate Research",
      text: `<@${PINGED}> which logo do we ship: A or B?`,
      sentAt: origin?.replyTo?.sentAt,
    });
    assert.ok(queued.delivery.text.includes("B, the blue one."), "The delivery does not have the reply.");
    assert.equal(pingRows().length, 1, "The link deleted the pings that decide who the thread hears.");
    return { agentId: link.agentId, replyTo: origin?.replyTo };
  });

  await step("after the link, only the pinged person or a mention reaches the Orchestrator", async () => {
    const link = agents.messaging.store.linkByKey(record.connectionId, CHANNEL, thread);
    const before = calls.length;
    const ignored = deliver(event("message", OTHER, thread, "Agreed, B."));
    assert.equal(delivery(ignored), null, "A reply of a person who was not pinged reached the linked thread.");
    assert.deepEqual(calls.slice(before), [], "OpenBot answered a reply that does not address it.");
    const again = deliver(event("message", PINGED, thread, "Also make it bigger."));
    const queued = await waitFor("the delivery of the pinged person's second reply", () => delivery(again));
    const origin = mailbox.messagingOrigin(queued.delivery.id);
    assert.equal(origin?.linkId, link?.linkId, "The reply did not go to the thread's conversation.");
    assert.equal(origin?.replyTo, undefined, "A later reply got the post again.");
    const mention = deliver(event("app_mention", OTHER, thread, `<@${BOT}> agreed, B.`));
    const mentioned = await waitFor("the delivery of a mention in the thread", () => delivery(mention));
    assert.equal(mailbox.messagingOrigin(mentioned.delivery.id)?.linkId, link?.linkId);
    assert.equal(delivery(ignored), null, "A reply of a person who was not pinged reached the linked thread.");
    return { ignored: true, pingedReply: origin?.linkId, mention: "reached" };
  });

  await step("a pinged person's first reply with a mention also gets the post as context", async () => {
    const asked = await post(research.id, `<@${OTHER}> can you review the copy?`);
    const key = deliver(event("app_mention", OTHER, asked.messageId, `<@${BOT}> yes, it reads well`));
    const queued = await waitFor("the delivery of a pinged reply with a mention", () => delivery(key));
    const origin = mailbox.messagingOrigin(queued.delivery.id);
    assert.equal(
      origin?.replyTo?.text,
      `<@${OTHER}> can you review the copy?`,
      "The reply lost the post that it answers.",
    );
    return { replyTo: origin?.replyTo?.authorName };
  });

  await step("a thread reply that mentions OpenBot is left to its app_mention event", async () => {
    assert.equal(event("message", PINGED, thread, `<@${BOT}> also make it bigger`), null);
    assert.ok(event("app_mention", PINGED, thread, `<@${BOT}> also make it bigger`));
    return { messageEvent: null, appMention: "kept" };
  });

  await step("a thread reply that starts with another person's mention talks to that person (#10669)", async () => {
    assert.equal(event("message", PINGED, thread, `<@${OTHER}> what do you think?`), null);
    assert.equal(event("message", PINGED, thread, ` <@${OTHER}|ola> what do you think?`), null);
    assert.ok(event("message", PINGED, thread, `Also ask <@${OTHER}> about it.`), "A later mention dropped a reply.");
    assert.ok(event("message", PINGED, thread, "<!here> also make it bigger"), "A room mention dropped a reply.");
    return { leadingMention: null, laterMention: "kept", roomMention: "kept" };
  });

  await step("a thread mention tells the agent that the message mentions it (#20995)", async () => {
    const MENTION_LINE = "This message mentions you: answer it. Do not answer NO_REPLY.";
    const mention = deliver(event("app_mention", MENTIONER, thread, `<@${BOT}> <@${PINGED}> what do you think?`));
    const mentioned = await waitFor("the delivery of a mention that also names a person", () => delivery(mention));
    assert.equal(mailbox.messagingOrigin(mentioned.delivery.id)?.mentioned, true, "The mention was not stored.");
    const mentionPrompt = await runCauseEffect(agents.messaging.prepare(mentioned));
    assert.ok(mentionPrompt?.text.includes(MENTION_LINE), "The agent is not told that the message mentions it.");
    const link = agents.messaging.store.linkByKey(record.connectionId, CHANNEL, thread);
    assert.ok(link, "The thread has no link.");
    const replied = mailbox
      .unresolvedMessagingDeliveries(link.linkId)
      .find((context) => mailbox.messagingOrigin(context.delivery.id)?.authorId === PINGED);
    assert.ok(replied, "No reply without a mention waits in the thread.");
    assert.equal(mailbox.messagingOrigin(replied.delivery.id)?.mentioned, undefined);
    const replyPrompt = await runCauseEffect(agents.messaging.prepare(replied));
    assert.ok(replyPrompt, "The reply without a mention has no prompt.");
    assert.ok(
      !replyPrompt.text.includes(MENTION_LINE),
      "A reply without a mention is told that it mentions the agent.",
    );
    return { mention: "told", reply: "not told" };
  });

  await step("a mention by the app's bot ID reaches the Orchestrator like a mention (#25883)", async () => {
    const topLevel = event("message", MENTIONER, undefined, `<@${BOT_ID}> summarize this channel`);
    assert.ok(topLevel, "A channel message that mentions the app's bot ID was dropped.");
    assert.equal(topLevel.mentioned, true, "A bot ID mention is not a mention.");
    assert.equal(topLevel.requiresLink, false, "A bot ID mention needs a linked thread.");
    assert.equal(topLevel.text, "summarize this channel", "The bot ID stays in the text.");
    const queued = await waitFor("the delivery of a bot ID mention", () => delivery(deliver(topLevel)));
    assert.equal(mailbox.messagingOrigin(queued.delivery.id)?.mentioned, true, "The bot ID mention was not stored.");
    const inThread = event("message", PINGED, thread, `<@${BOT_ID}|OpenBot> also make it bigger`);
    assert.equal(inThread?.mentioned, true, "A thread reply that starts with the bot ID mention was dropped.");
    assert.equal(event("message", PINGED, thread, `<@${BOT}> <@${BOT_ID}> again`), null);
    assert.equal(event("message", MENTIONER, undefined, `<@${OTHER_APP_BOT_ID}> summarize this channel`), null);
    assert.equal(event("message", PINGED, thread, `<@${OTHER_APP_BOT_ID}> what do you think?`), null);
    return { topLevel: "delivered", threadReply: "mention", bothForms: "left to app_mention", otherApp: null };
  });

  await step("only explicit mentions with a text filter start workflows in a linked Slack thread", async () => {
    const first = event("app_mention", "UOWNER", undefined, `<@${BOT}> start a conversation`);
    assert.ok(first);
    const firstKey = deliver(first);
    await waitFor("the linked conversation", () => delivery(firstKey));
    const link = agents.messaging.store.linkByKey(record.connectionId, CHANNEL, first.threadKey);
    assert.ok(link);
    const workflows = await Effect.runPromise(
      createWorkflows({
        store: new WorkflowStore({ database, nextDueAt: workflowScheduleDueAt(() => "UTC") }),
        runs: new WorkflowRunStore({ database }),
        github: new WorkflowGitHubStore({ database }),
        githubApp: () => null,
        delivery: () => null,
        turnAnswer: () => null,
        sendHandoff: unused,
        stopDelivery: unused,
        generateText: () => Effect.never,
        notify: () => {},
        connectionOn: (id) => id === record.connectionId,
        post: unused,
        changed: () => {},
        rearm: () => {},
        timezone: () => "UTC",
      }),
    );
    const results: string[] = [];
    agents.messaging.setSlackMentionHandler((mention) =>
      workflows.receiveSlack(mention).pipe(
        Effect.orDie,
        Effect.tap((result) => Effect.sync(() => results.push(result))),
      ),
    );
    async function addTrigger(text: string) {
      const created = await runCauseEffect(workflows.create({ title: `Slack ${text}` }));
      const workflowId = created.summary.id;
      const saved = await runCauseEffect(
        workflows.saveGraph({
          workflowId,
          baseRevision: created.revision,
          graph: {
            nodes: [
              {
                id: "trigger",
                kind: "trigger",
                at: { x: 0, y: 0 },
                fields: {
                  trigger: "slack",
                  event: "mention",
                  connectionId: record.connectionId,
                  placeId: CHANNEL,
                  text,
                },
              },
              { id: "answer", kind: "llm", at: { x: 300, y: 0 }, fields: { text: "Answer the mention." } },
            ],
            edges: [{ id: "answer-edge", from: "trigger", to: "answer", type: "text" }],
            strokes: [],
          },
        }),
      );
      assert.ok(saved.ok);
      return workflowId;
    }
    const mention = (text: string) => event("app_mention", "URELEASE", first.threadKey, `<@${BOT}> ${text}`);
    async function expectConversation(message: ReturnType<typeof event>) {
      const key = deliver(message);
      const queued = await waitFor("a reply in the linked conversation", () => delivery(key));
      assert.equal(mailbox.messagingOrigin(queued.delivery.id)?.linkId, link?.linkId);
    }
    try {
      const filtered = await addTrigger("  release to beta  ");
      const matching = mention("Release to beta");
      assert.ok(matching);
      const key = deliver(matching);
      deliver(matching);
      await waitFor("the first route", () => results[0] ?? delivery(key));
      assert.deepEqual(results, ["started"]);
      assert.equal(delivery(key), null);
      await expectConversation(event("message", "UOWNER", first.threadKey, "release to beta"));
      await expectConversation(mention("any news?"));
      const skipped = mention("release to beta again");
      assert.ok(skipped);
      await expectConversation(skipped);
      assert.ok(!calls.some((call) => call.text === `${skipped.platformMessageId}:failed:true`));
      assert.deepEqual(results, ["started", "none", "skipped"]);
      assert.equal((await runCauseEffect(workflows.runs({ workflowId: filtered, limit: 10 }))).runs.length, 1);
      const unlinked = event("app_mention", OTHER, undefined, `<@${BOT}> release to beta`);
      assert.ok(unlinked);
      const unlinkedKey = deliver(unlinked);
      await waitFor("a failed reaction outside the linked thread", () =>
        calls.find((call) => call.text === `${unlinked.platformMessageId}:failed:true`),
      );
      assert.equal(delivery(unlinkedKey), null);
      await runCauseEffect(workflows.setConcurrency({ workflowId: filtered, mode: "queue" }));
      const queuedKey = deliver(mention("release to beta next"));
      await waitFor("the queued mention", () => results[4]);
      assert.equal((await runCauseEffect(workflows.runs({ workflowId: filtered, limit: 10 }))).queuedTotal, 1);
      assert.equal(delivery(queuedKey), null);
      const stop = mention("stop");
      assert.ok(stop);
      deliver(stop);
      await waitFor("the stop reaction", () =>
        calls.find((call) => call.text === `${stop.platformMessageId}:stopped:true`),
      );
      await expectConversation(mention("cancel"));
      const anyText = await addTrigger("   ");
      await expectConversation(mention("continue"));
      assert.equal((await runCauseEffect(workflows.runs({ workflowId: anyText, limit: 1 }))).runs.length, 0);
      const asked = await post(research.id, "<@UREVIEW> can you check this?");
      for (const text of ["review", "release to beta"]) {
        const ping = deliver(event("app_mention", "UREVIEW", asked.messageId, `<@${BOT}> ${text}`));
        await waitFor("the pinged user's reply", () => delivery(ping));
      }
      assert.deepEqual(results, ["started", "none", "skipped", "skipped", "started", "none"]);
      const freshKey = deliver(event("app_mention", OTHER, undefined, `<@${BOT}> continue`));
      await waitFor("the unfiltered trigger in a new thread", () => results[6]);
      assert.equal((await runCauseEffect(workflows.runs({ workflowId: anyText, limit: 1 }))).runs.length, 1);
      assert.equal(delivery(freshKey), null);
      return { results, linkedRuns: 1, queued: 1, unfilteredRuns: 1 };
    } finally {
      agents.messaging.setSlackMentionHandler(null);
      await Effect.runPromise(workflows.close());
    }
  });

  report.passed = true;
} finally {
  await runCauseEffect(messaging.stop());
  await runCauseEffect(agents.stop());
  database.close();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
}
process.stdout.write(`Slack ping reply check passed. Report: ${REPORT}\n`);
