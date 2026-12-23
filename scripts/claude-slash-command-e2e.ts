import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { redactPostText } from "@openbot/logging";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { isRecord } from "../src/backend/protocol";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-slash-command-e2e");
const CLAUDE =
  process.env.OPENBOT_E2E_CLAUDE_PATH ??
  resolve(
    import.meta.dirname,
    `../node_modules/@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`,
  );
const MODEL = "claude-sonnet-5-5";
const ALICE = { id: "member-alice", name: "Alice" };
const SENDER = 'This message is from "Alice" (member member-alice).';
const SKILL_MARKER = "SHIP-SKILL-BODY";
const COMPACTION_PROMPT = "Respond with TEXT ONLY";
const SUGGESTION_PROMPT = "[SUGGESTION MODE:";

interface ModelRequest {
  text: string;
  compaction: boolean;
}

interface Report {
  claude: string;
  checks: { name: string; requests: ModelRequest[] }[];
  imported: string[];
  passed: boolean;
  error?: string;
}

const report: Report = { claude: CLAUDE, checks: [], imported: [], passed: false };
const root = await mkdtemp(join(tmpdir(), "openbot-claude-slash-"));
const home = join(root, "home");
const config = join(home, ".claude");
const userData = join(root, "user-data");
mkdirSync(config, { recursive: true });
writeFileSync(join(config, "settings.json"), "{}");

const requests: ModelRequest[] = [];
const heldTurn: { release: (() => void) | null } = { release: null };

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => (isRecord(block) && typeof block.text === "string" ? block.text : "")).join("\n");
}

function newestPrompt(body: unknown): string {
  const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages.filter(isRecord) : [];
  const answered = messages.map((message) => message.role).lastIndexOf("assistant");
  return messages
    .slice(answered + 1)
    .map((message) => contentText(message.content))
    .join("\n");
}

const api = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", async () => {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!request.url?.includes("/v1/messages") || request.url.includes("count_tokens")) {
      response.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":10}');
      return;
    }
    const text = newestPrompt(body);
    const compaction = text.includes(COMPACTION_PROMPT);
    const fromChat = isRecord(body) && body.stream === true && Array.isArray(body.tools) && body.tools.length > 0;
    const suggestion = text.includes(SUGGESTION_PROMPT);
    if (!suggestion && (fromChat || compaction)) requests.push({ text, compaction });
    if (fromChat && !suggestion && !compaction && text.includes("Hold this turn."))
      await new Promise<void>((done) => (heldTurn.release = done));
    const usage = { input_tokens: 50, output_tokens: 5 };
    const message = { id: `msg_${requests.length}`, type: "message", role: "assistant", model: MODEL, content: [] };
    const events = [
      { type: "message_start", message: { ...message, stop_reason: null, stop_sequence: null, usage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "<summary>Done.</summary>" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage },
      { type: "message_stop" },
    ];
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
  });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const address = api.address();
assert.ok(address && typeof address === "object");

for (const name of ["ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete process.env[name];
process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = config;
process.env.OPENBOT_CLAUDE_PATH = CLAUDE;
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${address.port}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-fake";
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { claudeHistoryReader } = await import("../src/backend/claude-history");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { importProviderHistory } = await import("../src/backend/provider-history-import");

const unused = () => Effect.die(new Error("The browser is not part of this check."));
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

async function importedUserTexts(agentId: string): Promise<string[]> {
  const projects = join(config, "projects");
  const transcripts = readdirSync(projects, { recursive: true, encoding: "utf8" }).filter(
    (path) => path.endsWith(".jsonl") && path.includes(agentId),
  );
  const state = join(root, "import");
  const target = new OpenBotDatabase(state);
  try {
    const agentStore = new AgentStore(state, join(root, "import-home"), target);
    await runCauseEffect(agentStore.initialize());
    const texts: string[] = [];
    for (const [index, path] of transcripts.entries()) {
      const agent = await runCauseEffect(agentStore.getOrCreate(`import-${index}`, "Import", "Import"));
      const publicThreadId = await runCauseEffect(agentStore.ensureThreadId(agent.id));
      await Effect.runPromise(
        importProviderHistory({
          database: target,
          readHistory: claudeHistoryReader({
            configDirectory: config,
            projectDirectoryName: dirname(path),
            indexDirectory: join(root, `index-${index}`),
          }),
          sessionId: `import-${index}`,
          provider: "claude",
          externalSessionId: basename(path, ".jsonl"),
          agentId: agent.id,
          publicThreadId,
          cwd: root,
          findDelivery: () => null,
          findMessageDelivery: () => null,
          quietRoutineDelivery: () => false,
          redactModelText: redactPostText,
        }),
      );
      for (const message of target.readConversation(agent.id, publicThreadId).messages)
        if (message.author === "user") texts.push(message.text);
    }
    return texts;
  } finally {
    target.close();
  }
}

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "claude",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
});

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Slash",
      description: "Checks typed slash commands.",
      avatarSeed: "slash-command",
      avatarHue: null,
      initialMessage: "Hello.",
      provider: "claude",
      model: MODEL,
    }),
  );
  const skill = join(agent.workspacePath, ".claude/skills/ship");
  mkdirSync(skill, { recursive: true });
  writeFileSync(
    join(skill, "SKILL.md"),
    `---\nname: ship\ndescription: Ship one order\n---\n${SKILL_MARKER} $ARGUMENTS`,
  );
  mkdirSync(join(agent.workspacePath, ".claude/commands"), { recursive: true });
  writeFileSync(join(agent.workspacePath, ".claude/commands/deploy.md"), "DEPLOY-COMMAND-BODY $ARGUMENTS");
  const send = async (text: string) => {
    const receipt = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text }, ALICE));
    const id = receipt.deliveries[0]?.id;
    assert.ok(id, `${text}: no delivery`);
    return id;
  };
  const settled = (id: string) =>
    waitFor(`delivery ${id} to end`, () => {
      const delivery = mailbox.getDelivery(id)?.delivery;
      assert.ok(delivery?.status !== "failed", delivery?.error ?? "The delivery failed.");
      return delivery?.status === "completed" && delivery;
    });
  const idle = () =>
    waitFor("the chat to be idle", () =>
      agents.listQueue(agent.id).deliveries.every((item) => !["queued", "starting", "running"].includes(item.status)),
    );
  const check = async (name: string, run: () => Promise<void>) => {
    const before = requests.length;
    await run();
    await idle();
    const seen = requests.slice(before);
    report.checks.push({ name, requests: seen });
    return seen;
  };
  await waitFor("the first message", () => requests.length > 0);
  await idle();
  await runCauseEffect(agents.skillsChanged(agent.id, "manual"));

  const [plain] = await check("normal message", async () => void (await settled(await send("Say hello."))));
  assert.ok(plain?.text.includes(`${SENDER}\nSay hello.`), "A normal message keeps the sender line in one text.");

  const [skillTurn] = await check("skill command", async () => void (await settled(await send("/ship order-42"))));
  assert.ok(skillTurn?.text.includes(`${SKILL_MARKER} order-42`), "The skill runs with its arguments.");
  assert.ok(skillTurn?.text.includes(SENDER), "The skill turn keeps the sender line.");

  const memory = "The user ships only after a tested backup.";
  const saved = agents.createMemory({ agentId: agent.id, text: memory });
  const revision = agents
    .getMemorySelection(agent.id)
    .selections.find((entry) => entry.memoryId === saved.id)?.revision;
  assert.ok(revision !== undefined, "The new memory has a selection.");
  agents.setMemoryInclusion({
    agentId: agent.id,
    changes: [{ memoryId: saved.id, inclusion: "essential", expectedRevision: revision }],
  });
  await runCauseEffect(agents.clearAgentContext(agent.id));
  const [firstTurn] = await check("skill first in a new chat", async () => {
    await settled(await send("/ship order-43"));
  });
  assert.ok(firstTurn?.text.includes(`${SKILL_MARKER} order-43`), "The skill runs as the first message.");
  for (const context of ["<openbot_agent_context>", memory, SENDER])
    assert.ok(firstTurn?.text.includes(context), `The first skill turn has ${context}.`);
  const [nextTurn] = await check("message after the skill", async () => void (await settled(await send("Say more."))));
  assert.ok(!nextTurn?.text.includes(memory), "The context is not sent again.");

  const [commandFile] = await check("command file", async () => void (await settled(await send("/deploy web"))));
  assert.ok(commandFile?.text.includes("DEPLOY-COMMAND-BODY web"), "The command file runs with its arguments.");
  assert.ok(commandFile?.text.includes(SENDER), "The command turn keeps the sender line.");

  for (const text of [
    "/tmp is full",
    "/please approve the deploy",
    "/help",
    "/status page gives a 500",
    "/login page is broken",
    "/clear button does nothing",
  ]) {
    const seen = await check(text, async () => void (await settled(await send(text))));
    assert.equal(seen.length, 1, `${text}: the model answers it.`);
    assert.ok(seen[0]?.text.includes(`${SENDER}\n${text}`), `${text}: it stays a normal message.`);
  }

  const compact = await check("/compact", async () => void (await settled(await send("/compact"))));
  assert.deepEqual(
    compact.map((request) => request.compaction),
    [true],
    "/compact asks only for a summary.",
  );

  await check("/compact during a turn", async () => {
    const before = requests.length;
    await send("Hold this turn.");
    await waitFor("the held turn", () => heldTurn.release);
    const id = await send("/compact");
    await waitFor("the steer", () => mailbox.getDelivery(id)?.delivery.status !== "queued");
    heldTurn.release?.();
    heldTurn.release = null;
    await waitFor("the steered compaction", () => requests.slice(before).some((request) => request.compaction));
  });

  const queued = await check("/compact between queued messages", async () => {
    await runCauseEffect(store.updateAgent({ agentId: agent.id, busyMessageMode: "queue" }));
    await send("Hold this turn.");
    await waitFor("the held turn", () => heldTurn.release);
    for (const text of ["First queued.", "/compact", "Second queued."]) await send(text);
    heldTurn.release?.();
    heldTurn.release = null;
  });
  const order = queued.map((request) => {
    if (request.compaction) return "compact";
    return request.text.slice(request.text.lastIndexOf(SENDER) + SENDER.length + 1).split("\n")[0];
  });
  assert.deepEqual(
    order,
    ["Hold this turn.", "First queued.", "compact", "Second queued."],
    "A queued command runs in its own turn.",
  );

  const shown = (await runCauseEffect(agents.readConversation(agent.id))).messages
    .filter((message) => message.author === "user")
    .map((message) => message.text);
  assert.ok(!shown.some((text) => text.includes("This message is from")), "The chat shows only the typed text.");
  assert.equal(shown.filter((text) => text === "/compact").length, 3);
  assert.equal(shown.filter((text) => text === "/ship order-42").length, 1);

  report.imported = await importedUserTexts(agent.id);
  assert.ok(
    report.imported.some((text) => text.includes("Second queued.")),
    "The import reads the chat.",
  );
  assert.ok(
    !report.imported.some((text) => text.includes("<command-name>/compact")),
    "The import hides /compact records.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  heldTurn.release?.();
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  api.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
