import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { isRecord } from "../src/backend/protocol";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-skill-reload-e2e");
const CLAUDE = process.env.OPENBOT_E2E_CLAUDE_PATH ?? "claude";
const MODEL = "claude-haiku-5-5";
const ALEX = { id: "local", name: "Alex" };
const SKILL = "report-format";
const COMPACTION_PROMPT = "Do NOT call any tools. Respond with";
const COMPACTED_START = "This session is being continued";
const LONG_CHAT_TOKENS = 120_000;
const COMPACTION_DELAY_MS = 600;

interface SkillCall {
  run: string;
  revision: string | null;
  reloaded: boolean;
  noted: boolean;
}

interface Report {
  claude: string;
  calls: SkillCall[];
  compactions: number;
  passed: boolean;
  error?: string;
}

const report: Report = { claude: "", calls: [], compactions: 0, passed: false };
const root = await mkdtemp(join(tmpdir(), "openbot-claude-skill-reload-"));
const home = join(root, "home");
const config = join(home, ".claude");
const userData = join(root, "user-data");
mkdirSync(config, { recursive: true });
writeFileSync(join(config, "settings.json"), "{}");

const skillText = (revision: string) =>
  [
    "---",
    `name: ${SKILL}`,
    "description: Write the daily report.",
    "---",
    `# REVISION-${revision}`,
    ...Array.from({ length: 700 }, (_, index) => `${index}. Step number ${index} of this long procedure needs care.`),
  ].join("\n");

function texts(message: unknown): string[] {
  const content = isRecord(message) ? message.content : null;
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => (isRecord(block) && typeof block.text === "string" ? [block.text] : []));
}

const callsTool = (message: unknown) =>
  isRecord(message) &&
  message.role === "assistant" &&
  Array.isArray(message.content) &&
  message.content.some((block) => isRecord(block) && block.type === "tool_use");

function requestedRun(message: unknown): string | null {
  if (!isRecord(message) || message.role !== "user") return null;
  const own = texts(message).filter((text) => !text.startsWith(COMPACTED_START));
  return [...own.join("\n").matchAll(/RUN-([a-z]+-\d)/g)].at(-1)?.[1] ?? null;
}

function readSkillCall(run: string, answer: readonly unknown[]): SkillCall {
  const blocks = answer.flatMap(texts);
  const text = blocks.join("\n");
  return {
    run,
    revision: text.match(/REVISION-(v\d)/)?.[1] ?? null,
    reloaded: text.includes(`(Reload of /${SKILL}`),
    noted: text.includes("call the Skill tool for this skill one more time"),
  };
}

let requests = 0;
const api = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    if (!request.url?.includes("/v1/messages") || request.url.includes("count_tokens")) {
      response.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":10,"data":[]}');
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages.filter(isRecord) : [];
    const chat = isRecord(body) && Array.isArray(body.tools) && body.tools.length > 0;
    const newest = messages.filter((message) => message.role === "user").at(-1);
    const compaction = texts(newest).join("\n").includes(COMPACTION_PROMPT);
    if (compaction) report.compactions += 1;
    const runs = messages.map(requestedRun);
    const asked = runs.findLastIndex((run) => run !== null);
    const run = runs[asked] ?? null;
    const lastCall = messages.findLastIndex(callsTool);
    const answered = messages.slice(Math.max(asked, lastCall) + 1).some((message) => message.role === "assistant");
    let useSkill = false;
    if (chat && !compaction && run && !answered) {
      if (lastCall < asked) useSkill = true;
      else {
        const call = readSkillCall(run, messages.slice(lastCall + 1));
        report.calls.push(call);
        useSkill = call.reloaded && call.noted;
      }
    }
    requests += 1;
    const long = !compaction && runs.some((item) => item?.startsWith("channel"));
    const cached = long ? LONG_CHAT_TOKENS : 1_000;
    const usage = {
      input_tokens: 5,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: cached,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: cached },
    };
    const block = useSkill
      ? { type: "tool_use", id: `toolu_${requests}`, name: "Skill", input: {} }
      : { type: "text", text: "" };
    const delta = useSkill
      ? { type: "input_json_delta", partial_json: JSON.stringify({ skill: SKILL }) }
      : { type: "text_delta", text: compaction ? "<summary>The report is written.</summary>" : "Done." };
    const message = { id: `msg_${requests}`, type: "message", role: "assistant", model: MODEL, content: [] };
    const events = [
      { type: "message_start", message: { ...message, stop_reason: null, stop_sequence: null, usage } },
      { type: "content_block_start", index: 0, content_block: block },
      { type: "content_block_delta", index: 0, delta },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: useSkill ? "tool_use" : "end_turn", stop_sequence: null },
        usage,
      },
      { type: "message_stop" },
    ];
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
  });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const address = api.address();
assert.ok(address && typeof address === "object");

const executable = CLAUDE.includes("/") ? CLAUDE : execFileSync("which", [CLAUDE], { encoding: "utf8" }).trim();
report.claude = execFileSync(executable, ["--version"], { encoding: "utf8" }).trim();
for (const name of ["ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete process.env[name];
process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = config;
process.env.OPENBOT_CLAUDE_PATH = executable;
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${address.port}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-fake";
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
process.env.DISABLE_AUTOUPDATER = "1";

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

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

async function waitFor(label: string, ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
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
  cacheExpiryCompactionDelayMs: COMPACTION_DELAY_MS,
});

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Reporter",
      description: "Writes the daily report.",
      avatarSeed: "skill-reload",
      avatarHue: null,
      initialMessage: "Hello.",
      provider: "claude",
      model: MODEL,
    }),
  );
  const idle = () =>
    waitFor("the agent to be idle", () =>
      agents.listQueue(agent.id).deliveries.every((item) => !["queued", "starting", "running"].includes(item.status)),
    );
  const install = async (revision: string) => {
    for (const folder of [".claude/skills", ".agents/skills"]) {
      const target = join(agent.workspacePath, folder, SKILL);
      rmSync(target, { recursive: true, force: true });
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, "SKILL.md"), skillText(revision));
    }
    await runCauseEffect(agents.skillsChanged(agent.id, "manual"));
  };
  const callsOf = (run: string) => report.calls.filter((call) => call.run === run);
  const runInMain = async (run: string) => {
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: `RUN-${run}` }, ALEX));
    await waitFor(run, () => callsOf(run).length > 0);
    await idle();
    return callsOf(run);
  };
  const channelId = crypto.randomUUID();
  const runInChannel = async (run: string) => {
    const before = report.compactions;
    await runCauseEffect(
      agents.channels.command(
        {
          type: "send",
          operationId: crypto.randomUUID(),
          channelId,
          text: `RUN-${run}`,
          recipientAgentId: agent.id,
          replyToMessageId: null,
          attachmentDraftIds: [],
        },
        ALEX,
      ),
    );
    await waitFor(run, () => callsOf(run).length > 0);
    await waitFor(`the compaction after ${run}`, () => report.compactions > before);
    await idle();
    await waitFor(`the channel task of ${run} to end`, () =>
      agents.channels.page(channelId).tasks.every((task) => task.state !== "running" && task.state !== "queued"),
    );
    return callsOf(run);
  };

  await waitFor("the first message", () => requests > 0);
  await idle();
  await install("v1");
  await runCauseEffect(
    agents.channels.command(
      {
        type: "save",
        operationId: crypto.randomUUID(),
        channelId,
        draft: {
          name: "daily-report",
          title: "",
          instructions: "Write the report.",
          members: [{ agentId: agent.id }],
          leadAgentId: agent.id,
        },
      },
      ALEX,
    ),
  );
  await runInMain("main-1");
  await runInChannel("channel-1");
  await install("v2");

  const main = await runInMain("main-2");
  assert.deepEqual(
    main.map((call) => call.revision),
    ["v2"],
    "The main chat loads the new skill text with one call.",
  );
  for (const run of ["channel-2", "channel-3"]) {
    const calls = await runInChannel(run);
    assert.ok(calls[0]?.reloaded, `${run}: this Claude Code does not reload a saved copy, so the check has no value.`);
    assert.equal(calls.length, 2, `${run}: the agent loads the skill one more time after the saved copy.`);
    assert.equal(calls[1]?.reloaded, false, `${run}: the second call reads the skill file.`);
    const newest = calls.findLast((call) => call.revision !== null)?.revision;
    assert.equal(newest, "v2", `${run}: the agent ends with the new skill text.`);
  }
  assert.ok(
    report.calls.every((call) => call.noted),
    "Each skill call has the note.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  api.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
