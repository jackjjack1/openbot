import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolvePiCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { PiAgentClient } from "../src/backend/pi-client";
import { getArray, getString } from "../src/backend/protocol";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pi-startup-dialog-e2e");
const DIALOGS = {
  select: `ctx.ui.select("Project?", ["a", "b"])`,
  confirm: `ctx.ui.confirm("Allow?", "Allow this project?")`,
  input: `ctx.ui.input("Project name?")`,
  editor: `ctx.ui.editor("Notes?", "draft")`,
};
const CANCELLED: Record<string, string> = {
  select: "undefined",
  confirm: "false",
  input: "undefined",
  editor: "undefined",
};

interface CaseResult {
  name: string;
  account: string;
  chat: string;
  startupAnswers: string[];
  laterAnswer: string | null;
  foldersLeft: string[];
}

const cli = await runCauseEffect(resolvePiCli({}));
const root = await mkdtemp(join(tmpdir(), "openbot-pi-startup-dialog-e2e-"));

async function outcome(run: () => Promise<unknown>): Promise<string> {
  return run().then(
    () => "ok",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
}

async function runCase(name: string, startup: string): Promise<CaseResult> {
  const home = join(root, name);
  const agent = join(home, "agent");
  const state = join(home, "state");
  const log = join(home, "answers.log");
  await mkdir(join(agent, "extensions"), { recursive: true });
  await writeFile(log, "");
  await writeFile(
    join(agent, "extensions", "ask.js"),
    `import { appendFileSync } from "node:fs";
const note = (text) => appendFileSync(${JSON.stringify(log)}, text + "\\n");
export default (pi) => {
  pi.on("session_start", async (_event, ctx) => { ${startup} });
  pi.registerCommand("later", { handler: async (_args, ctx) => note("later " + (await ctx.ui.input("Later?"))) });
};
`,
  );
  const client = new PiAgentClient(cli, {
    requestTimeoutMs: 15_000,
    providerStateDirectory: state,
    extraEnv: () => ({ PI_CODING_AGENT_DIR: agent, PI_OFFLINE: "1", ANTHROPIC_API_KEY: "fake", HOME: home }),
  });
  const laterAnswered = Promise.withResolvers<void>();
  client.on("request", (request) => {
    const id = getString(getArray(request.params, "questions")[0], "id");
    assert.ok(id, "Pi asks a question");
    client.respond(request.id, { answers: { [id]: { answers: ["hello"] } } });
  });
  client.on("notification", (notification) => {
    if (notification.method === "turn/completed") laterAnswered.resolve();
  });
  client.start();
  try {
    const account = await outcome(() => runCauseEffect(client.request("account/read", {}, (value) => value)));
    let threadId = "";
    const chat = await outcome(async () => {
      const started = await runCauseEffect(
        client.request("thread/start", { cwd: home, dynamicTools: [] }, (value) => JSON.stringify(value)),
      );
      threadId = JSON.parse(started).thread.id;
    });
    if (threadId) {
      await runCauseEffect(
        client.request("turn/start", { threadId, input: [{ type: "text", text: "/later" }] }, (value) => value),
      );
      await laterAnswered.promise;
    }
    await runCauseEffect(client.stop());
    const lines = (await readFile(log, "utf8")).split("\n").filter(Boolean);
    return {
      name,
      account,
      chat,
      startupAnswers: lines.filter((line) => line.startsWith("start ")),
      laterAnswer: lines.find((line) => line.startsWith("later ")) ?? null,
      foldersLeft: await readdir(state).catch(() => []),
    };
  } finally {
    await runCauseEffect(client.stop()).catch(() => undefined);
  }
}

const report: { passed: boolean; piVersion: string; cases: CaseResult[]; error?: string } = {
  passed: false,
  piVersion: cli.version,
  cases: [],
};
try {
  await chmod(root, 0o700);
  report.cases = await Promise.all([
    ...Object.entries(DIALOGS).map(([name, dialog]) => runCase(name, `note("start " + (await ${dialog}));`)),
    runCase("endless", `while (!(await ctx.ui.input("Again?"))) {}`),
  ]);
  for (const result of report.cases) {
    assert.deepEqual(result.foldersLeft, [], `${result.name}: no extension folder stays`);
    if (result.name === "endless") {
      assert.match(
        result.account,
        /Pi process closed/u,
        "an extension that asks without end stops Pi and does not hang it",
      );
      continue;
    }
    assert.equal(result.account, "ok", `${result.name}: the account check passes`);
    assert.equal(result.chat, "ok", `${result.name}: a new chat opens`);
    assert.deepEqual(
      [...new Set(result.startupAnswers)],
      [`start ${CANCELLED[result.name]}`],
      `${result.name}: the dialog at start is cancelled`,
    );
    assert.equal(result.laterAnswer, "later hello", `${result.name}: a later dialog gets the answer of the user`);
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
