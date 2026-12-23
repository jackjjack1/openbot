import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import type { ProviderClientContext } from "../src/backend/provider-drivers";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

type Harness = "pi" | "opencode";
type RequestKind = "turn" | "tool-result" | "finish-check" | "thread-title" | "continuation" | "other";

interface RequestRecord {
  turn: number;
  kind: RequestKind;
  promptChars: number;
  previousChars: number;
  reusedChars: number;
}

interface HarnessReport {
  harness: Harness;
  cli: string;
  requests: RequestRecord[];
  passed: boolean;
  error?: string;
}

const OUT = resolve(import.meta.dirname, "../.openbot-build/custom-endpoint-prefix-cache-e2e");
const RUNTIMES = join(homedir(), ".config/OpenBot/provider-runtimes");
const CLI: Record<Harness, string> = {
  pi: process.env.OPENBOT_REAL_PI_PATH ?? join(RUNTIMES, "pi/linux-x64/1.10.0/bin/pi"),
  opencode: process.env.OPENBOT_REAL_OPENCODE_PATH ?? join(RUNTIMES, "opencode/linux-x64/2.6.5/bin/opencode"),
};
const ENDPOINT_ID = "lab";
const MODEL = "lab-model";
const TURNS = 3;
const TURN_TEXT = "PREFIX_CACHE_TURN";
const CONTINUATION_NOTE = "OpenBot note, not a message from the user";
const LATER_STEP_ANSWER = "I read the notes. I will update the summary.";

const harnessArgument = process.argv.indexOf("--harness");
const only = harnessArgument >= 0 ? process.argv[harnessArgument + 1] : undefined;

if (only !== "pi" && only !== "opencode") {
  mkdirSync(OUT, { recursive: true });
  const reports: HarnessReport[] = [];
  for (const harness of ["pi", "opencode"] as const) {
    const run = spawnSync(process.execPath, [import.meta.filename, "--harness", harness], {
      stdio: ["ignore", "pipe", "inherit"],
      encoding: "utf8",
    });
    const line = run.stdout
      .split("\n")
      .reverse()
      .find((text) => text.startsWith("REPORT "));
    reports.push(
      line
        ? JSON.parse(line.slice("REPORT ".length))
        : { harness, cli: CLI[harness], requests: [], passed: false, error: `exit ${run.status}` },
    );
  }
  const passed = reports.every((entry) => entry.passed);
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ passed, reports }, null, 2)}\n`);
  for (const entry of reports)
    process.stdout.write(
      `${entry.passed ? "PASS" : "FAIL"} ${entry.harness}${entry.error ? `: ${entry.error}` : ""}\n`,
    );
  process.stdout.write(`${join(OUT, "report.json")}\n`);
  process.exit(passed ? 0 : 1);
}

const harness: Harness = only;
if (!existsSync(CLI[harness])) {
  process.stdout.write(
    `REPORT ${JSON.stringify({ harness, cli: CLI[harness], requests: [], passed: false, error: `No ${harness} CLI at ${CLI[harness]}. Set OPENBOT_REAL_${harness.toUpperCase()}_PATH.` })}\n`,
  );
  process.exit(1);
}
const root = await mkdtemp(join(tmpdir(), `openbot-prefix-cache-${harness}-`));
for (const key of ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) {
  process.env[key] = join(root, key.toLowerCase());
  mkdirSync(process.env[key], { recursive: true });
}
process.env.PI_CODING_AGENT_DIR = join(root, "pi-agent");
process.env.OPENCODE_DISABLE_MODELS_FETCH = "true";
process.env.OPENCODE_DISABLE_AUTOUPDATE = "true";
process.env[`OPENBOT_${harness.toUpperCase()}_PATH`] = CLI[harness];
const home = join(root, "home");
process.env.HOME = home;
const userData = join(root, "user-data");
const notes = join(home, "notes.txt");
writeFileSync(notes, "Lab notes.\n");

const report: HarnessReport = { harness, cli: CLI[harness], requests: [], passed: false };
let turn = 0;
let cachedPrompt = "";

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    let text = "";
    request.setEncoding("utf8");
    request.on("data", (part) => {
      text += part;
    });
    request.on("end", () => done(text));
    request.on("error", fail);
  });
}

function messageText(message: unknown): string {
  return isDynamicRecord(message) ? JSON.stringify(message.content ?? "") : "";
}

function requestKind(messages: readonly unknown[]): RequestKind {
  const last = messages.at(-1);
  if (isDynamicRecord(last) && last.role === "tool") return "tool-result";
  const text = messages.map(messageText).join("\n");
  if (text.includes("Choose one verdict")) return "finish-check";
  if (text.includes("OpenBot thread title")) return "thread-title";
  if (messageText(last).includes(CONTINUATION_NOTE)) return "continuation";
  return messageText(last).includes(TURN_TEXT) ? "turn" : "other";
}

function toolName(tools: readonly unknown[]): string {
  const names = tools.flatMap((tool) =>
    isDynamicRecord(tool) && isDynamicRecord(tool.function) && typeof tool.function.name === "string"
      ? [tool.function.name]
      : [],
  );
  const name = names.find((candidate) => candidate === "read") ?? names[0];
  assert.ok(name, "The provider sent no tools.");
  return name;
}

function reply(kind: RequestKind, tools: readonly unknown[]): { message: DynamicRecord; finish: string } {
  if (kind === "turn")
    return {
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            index: 0,
            id: `call_${report.requests.length}`,
            type: "function",
            function: { name: toolName(tools), arguments: JSON.stringify({ path: notes, filePath: notes }) },
          },
        ],
      },
      finish: "tool_calls",
    };
  const content =
    kind === "finish-check"
      ? '{"verdict":"done","otherSubject":false}'
      : kind === "thread-title"
        ? '{"title":"Lab notes"}'
        : kind === "tool-result" && turn === TURNS - 1
          ? LATER_STEP_ANSWER
          : "I read the notes.";
  return { message: { role: "assistant", content }, finish: "stop" };
}

const server = createServer(async (request, response) => {
  const body = JSON.parse((await readBody(request)) || "{}");
  if (!isDynamicRecord(body) || !Array.isArray(body.messages)) {
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [] }));
    return;
  }
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const prompt =
    JSON.stringify(tools) +
    body.messages
      .map((message) => (isDynamicRecord(message) ? `${message.role}:${messageText(message)}` : ""))
      .join("");
  let reused = 0;
  while (reused < cachedPrompt.length && cachedPrompt[reused] === prompt[reused]) reused++;
  const kind = requestKind(body.messages);
  report.requests.push({
    turn,
    kind,
    promptChars: prompt.length,
    previousChars: cachedPrompt.length,
    reusedChars: reused,
  });
  cachedPrompt = prompt;
  const { message, finish } = reply(kind, tools);
  const base = { id: `chatcmpl-${report.requests.length}`, created: Math.floor(Date.now() / 1000), model: MODEL };
  const usage = { prompt_tokens: 1000, completion_tokens: 5, total_tokens: 1005 };
  if (body.stream !== true) {
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        ...base,
        object: "chat.completion",
        choices: [{ index: 0, message, finish_reason: finish }],
        usage,
      }),
    );
    return;
  }
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const piece of [
    { choices: [{ index: 0, delta: message, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: finish }] },
    { choices: [], usage },
  ])
    response.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...piece })}\n\n`);
  response.end("data: [DONE]\n\n");
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
assert.ok(address && typeof address === "object");

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

const endpoint: ReturnType<ProviderClientContext["customProviders"]>[number] = {
  id: ENDPOINT_ID,
  name: "Lab",
  baseUrl: `http://127.0.0.1:${address.port}/v1`,
  apiKey: "lab-key",
  headers: [],
  models: [{ id: MODEL, name: "Lab model", contextWindow: 262_144 }],
  harness,
};

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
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
  preferredProvider: harness,
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== harness),
  credentials: { ...NO_PROVIDER_CREDENTIALS, customProviders: () => [endpoint] },
  promptSuggestions: () => false,
  finishCheck: true,
});

const settled = (agentId: string) =>
  agents
    .listQueue(agentId)
    .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));
const quietFor = async (agentId: string, ms: number) => {
  const seen = report.requests.length;
  await new Promise((done) => setTimeout(done, ms));
  return report.requests.length === seen && settled(agentId);
};

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Prefix cache",
      description: "Checks the endpoint prompt cache.",
      avatarSeed: "prefix-cache",
      avatarHue: null,
      initialMessage: `${TURN_TEXT} 0: read the notes.`,
      provider: harness,
      model: `${ENDPOINT_ID}/${MODEL}`,
    }),
  );
  for (turn = 0; turn < TURNS; turn++) {
    if (turn > 0)
      await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: `${TURN_TEXT} ${turn}: read the notes.` }));
    await waitFor(`turn ${turn}`, () => agents.listQueue(agent.id).deliveries.length > turn && settled(agent.id));
    for (let attempt = 0; attempt < 20 && !(await quietFor(agent.id, 1500)); attempt++);
    const delivery = agents
      .listQueue(agent.id)
      .deliveries.find((entry) => entry.text.startsWith(`${TURN_TEXT} ${turn}`));
    assert.equal(delivery?.status, "completed", `turn ${turn}: ${delivery?.error ?? delivery?.status}`);
  }
  const sideRequests = report.requests.filter(
    (entry) => entry.kind === "finish-check" || entry.kind === "thread-title",
  );
  assert.deepEqual(sideRequests, [], "No side request goes to the agent's own endpoint model.");
  for (let index = 1; index < TURNS; index++) {
    const first = report.requests.find((entry) => entry.turn === index && entry.kind === "turn");
    assert.ok(first, `turn ${index}: no request`);
    assert.ok(report.requests.some((entry) => entry.turn === index - 1 && entry.kind === "tool-result"));
    assert.equal(first.reusedChars, first.previousChars, `turn ${index}: the cached prompt is a prefix`);
  }
  assert.ok(
    report.requests.some((entry) => entry.turn === TURNS - 1 && entry.kind === "continuation"),
    "An answer that names a later step still gets its next-step turn.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  server.close();
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`REPORT ${JSON.stringify(report)}\n`);
}
