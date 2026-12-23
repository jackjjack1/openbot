import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { CodexAppServerClient } from "../src/backend/app-server-client";
import { resolveCodexCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { getRecord, getString } from "../src/backend/protocol";
import { MODEL_CATALOG, SEARCH_MODEL } from "./provider-fakes/codex-code-mode-model";
import { idleAgentBrowser as browser } from "./provider-fakes/host";

if (process.platform !== "linux") throw new Error("This check needs the Codex Linux sandbox.");

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-workspace-background-job-e2e");
const cli = await runCauseEffect(resolveCodexCli());
await mkdir(OUT, { recursive: true });
const root = await mkdtemp(join(OUT, "run-"));
const home = join(root, "home");
const codexHome = join(home, ".codex");
await mkdir(codexHome, { recursive: true });
Object.assign(process.env, { HOME: home, CODEX_HOME: codexHome, OPENBOT_CODEX_PATH: cli.executable });
const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const JOB = "echo started > job.start; while [ ! -e job.release ]; do sleep 0.1; done; echo done > job.finish";
const STARTED = "The job runs.";
const report = {
  codexVersion: cli.version ?? null,
  instructionsUseBackgroundTerminal: false,
  instructionsAvoidDetach: false,
  turnEndedWhileJobRan: false,
  processKeptDuringJob: false,
  jobFinishedAfterTurn: false,
  processReleasableAfterJob: false,
  passed: false,
};
let requests = 0;
let failure: unknown;
let instructions = "";
let client: CodexAppServerClient | undefined;
let commandEnded = false;
let turnEnded = false;

const JOB_REQUEST = "Start the long job.";

function modelOutput(input: { type?: string }[], jobTurn: boolean) {
  requests++;
  if (jobTurn && !input.some((item) => item.type === "function_call_output"))
    return [
      {
        type: "function_call",
        name: "exec_command",
        arguments: JSON.stringify({ cmd: JOB, yield_time_ms: 500 }),
        call_id: "call_job",
        id: "fc_job",
      },
    ];
  return [
    {
      type: "message",
      id: `msg_${requests}`,
      role: "assistant",
      phase: "final_answer",
      content: [{ type: "output_text", text: STARTED }],
    },
  ];
}

const server = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    if (!request.url?.endsWith("/responses")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = JSON.parse(raw);
      const jobTurn = raw.includes(JOB_REQUEST);
      if (jobTurn && !instructions) instructions = raw;
      const output = modelOutput(body.input, jobTurn);
      const id = `response_${requests}`;
      const send = (event: { type: string; response?: object; output_index?: number; item?: object }) =>
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      response.writeHead(200, { "content-type": "text/event-stream" });
      send({ type: "response.created", response: { id, status: "in_progress" } });
      for (const [output_index, item] of output.entries())
        send({ type: "response.output_item.done", output_index, item });
      send({
        type: "response.completed",
        response: { id, status: "completed", output, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } },
      });
      response.end();
    } catch (error) {
      failure ??= error;
      response.writeHead(400).end();
    }
  });
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
assert(address && typeof address !== "string");
const catalog = join(codexHome, "catalog.json");
await writeFile(catalog, JSON.stringify(MODEL_CATALOG));
await writeFile(
  join(codexHome, "config.toml"),
  `model_provider="fixture"
model_catalog_json=${JSON.stringify(catalog)}
[model_providers.fixture]
name="Fixture"
base_url="http://127.0.0.1:${address.port}/v1"
wire_api="responses"
env_key="FIXTURE_KEY"
`,
);

async function waitFor(label: string, ready: () => boolean | Promise<boolean>, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await ready())) {
    if (failure) throw failure;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const database = new OpenBotDatabase(join(root, "data"));
const store = new AgentStore(database.userDataPath, home, database);
const mailbox = new MailboxStore(database.userDataPath, store.sharedRoot, database);
const service = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  clientFactory(provider, info) {
    assert.equal(provider, "codex");
    const created = new CodexAppServerClient(
      info.executable,
      15000,
      { CODEX_HOME: codexHome, FIXTURE_KEY: "test" },
      undefined,
      [],
      undefined,
      undefined,
      info.version,
    );
    created.on("notification", ({ method, params }) => {
      const item = getRecord(params, "item");
      if (method === "item/completed" && getString(item, "type") === "commandExecution") commandEnded = true;
      if (method === "turn/completed") turnEnded = true;
    });
    client = created;
    return created;
  },
});
try {
  await runCauseEffect(service.initialize());
  const agent = await runCauseEffect(
    service.createAgent({
      name: "Maple",
      description: "Runs a long job.",
      avatarSeed: "maple",
      avatarHue: null,
      provider: "codex",
      model: SEARCH_MODEL,
      initialMessage: "Say hello.",
    }),
  );
  await waitFor("the end of the first turn", () => turnEnded);
  turnEnded = false;
  await runCauseEffect(service.updateAgent({ agentId: agent.id, access: "workspace" }));
  const workspace = store.get(agent.id)?.workspacePath;
  assert.ok(workspace);
  const file = (name: string) => join(workspace, name);
  await runCauseEffect(service.sendMessage({ agentId: agent.id, text: JOB_REQUEST }));
  await waitFor("the end of the turn", () => turnEnded);
  report.instructionsUseBackgroundTerminal = instructions.includes("your sandbox ends a detached job");
  report.instructionsAvoidDetach = !instructions.includes("setsid nohup ...");
  assert.ok(existsSync(file("job.start")), "The job started.");
  assert.equal(commandEnded, false, "The job still runs after the turn.");
  report.turnEndedWhileJobRan = true;
  assert.ok(client);
  report.processKeptDuringJob = client.canReleaseProcess() === false && client.backgroundWorkThreads().length === 1;
  await writeFile(file("job.release"), "");
  await waitFor("the end of the job", () => commandEnded);
  report.jobFinishedAfterTurn = existsSync(file("job.finish"));
  report.processReleasableAfterJob = client.canReleaseProcess();
  report.passed =
    report.instructionsUseBackgroundTerminal &&
    report.instructionsAvoidDetach &&
    report.turnEndedWhileJobRan &&
    report.processKeptDuringJob &&
    report.jobFinishedAfterTurn &&
    report.processReleasableAfterJob;
  assert.ok(report.passed, "Each check passed.");
} finally {
  await runCauseEffect(service.stop());
  database.close();
  server.close();
  const result = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(join(OUT, "report.json"), result);
  process.stdout.write(result);
  await rm(root, { recursive: true, force: true });
}
