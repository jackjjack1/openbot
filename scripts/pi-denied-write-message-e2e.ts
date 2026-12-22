import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TRANSLATED_LOCALES } from "@openbot/i18n/locale";
import { sourceText, sourceTranslateFor } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { resolvePiCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { PiAgentClient } from "../src/backend/pi-client";
import { withWorkspaceOnlyHint } from "../src/backend/process-confinement";
import { getRecord, getString } from "../src/backend/protocol";
import { startThread, stopClients, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/pi-denied-write-message-e2e");
const FALLBACK = "openbot-e2e-fallback";
const DESKTOP_ERROR_LIMIT = 300;
const TURN_END_TIMEOUT_MS = 10_000;

const FAKE_PI = `#!/usr/bin/env node
if (process.argv.includes("--version")) {
  console.log("1.8.0");
  process.exit(0);
}
const stage = process.env.FAKE_STAGE;
const crash = () => process.stderr.write(process.env.FAKE_LINE + "\\n", () => process.exit(1));
if (stage === "start") crash();
else {
  const send = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
  const model = { provider: "deepseek", id: "fake", name: "Fake", reasoning: false };
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, type } = JSON.parse(line);
    const answer = (data) => send({ type: "response", id, command: type, success: true, data });
    if (type === "get_state") return answer({ sessionFile: process.env.FAKE_SESSION, model, thinkingLevel: "off" });
    if (type === "get_available_models") return answer({ models: [model] });
    if (type === "prompt") {
      answer({});
      send({ type: "agent_start" });
      if (stage === "turn") crash();
      return;
    }
    if (type === "abort") return crash();
    answer({});
  });
}
`;

interface Case {
  name: string;
  line: string;
  stage: "start" | "turn" | "stop";
  confined: boolean;
  shown: string | null;
}

interface Outcome {
  status: string;
  error: string | null;
}

const extensionText = (detail: string) => sourceText("error.provider.piExtensionFailed", { detail });
const denied = withWorkspaceOnlyHint;
const lockFile = "Error: EPERM: operation not permitted, mkdir '/Users/ada/.pi/free.json.lock'";

const CASES: readonly Case[] = [
  {
    name: "a read-only SQLite database",
    line: "SQLiteError: attempt to write a readonly database",
    stage: "start",
    confined: true,
    shown: denied("attempt to write a readonly database"),
  },
  {
    name: "a lock file in the home folder",
    line: lockFile,
    stage: "start",
    confined: true,
    shown: denied("operation not permitted, mkdir 'free.json.lock'"),
  },
  {
    name: "a log file with no quotes",
    line: "Failed to write to log file: open /Users/ada/.pi/free.log (EPERM)",
    stage: "start",
    confined: true,
    shown: denied("Failed to write to log file: open free.log (operation not permitted)"),
  },
  {
    name: "an extension that fails to load",
    line: `Error: Failed to load extension "/Users/ada/.pi/agent/extensions/store.ts": Failed to load extension: EPERM: operation not permitted, open '/Users/ada/Library/Application Support/ctx/store.db'`,
    stage: "start",
    confined: true,
    shown: denied(extensionText(`"store.ts": operation not permitted, open 'store.db'`)),
  },
  {
    name: "a folder extension that fails to load",
    line: `Error: Failed to load extension "/Users/ada/.pi/agent/extensions/pi-free/index.ts": Failed to load extension: EPERM: operation not permitted, mkdir '/Users/ada/.pi/free.json.lock'`,
    stage: "start",
    confined: true,
    shown: denied(extensionText(`"pi-free/index.ts": operation not permitted, mkdir 'free.json.lock'`)),
  },
  {
    name: "a line that the app hides",
    line: "[pi-free] { code: 'EPERM', path: '/Users/ada/.pi/free.log' }",
    stage: "start",
    confined: true,
    shown: sourceText("error.provider.piWorkspaceOnlyBlocked"),
  },
  {
    name: "a very long line",
    line: `EPERM: operation not permitted, open '${"n".repeat(900)}'`,
    stage: "start",
    confined: true,
    shown: denied(`operation not permitted, open '${"n".repeat(200 - "operation not permitted, open '".length)}`),
  },
  {
    name: "a crash during a turn",
    line: lockFile,
    stage: "turn",
    confined: true,
    shown: denied("operation not permitted, mkdir 'free.json.lock'"),
  },
  { name: "a crash after the user stops the turn", line: lockFile, stage: "stop", confined: true, shown: null },
  {
    name: "a crash with Full access",
    line: lockFile,
    stage: "start",
    confined: false,
    shown: "Pi process closed (1).",
  },
];

const root = await mkdtemp(join(tmpdir(), "openbot-pi-denied-write-"));
const report: { passed: boolean; cases: object[]; error?: string } = { passed: false, cases: [] };

async function outcome(piCase: Case, index: number): Promise<Outcome> {
  const session = join(root, "agent", "sessions", `${index}.jsonl`);
  await writeFile(session, `${JSON.stringify({ type: "session", cwd: root })}\n`);
  Object.assign(process.env, { FAKE_SESSION: session, FAKE_LINE: piCase.line, FAKE_STAGE: piCase.stage });
  const cli = await runCauseEffect(resolvePiCli({ bundledExecutable: join(root, "pi") }));
  const client = new PiAgentClient(cli, {
    requestTimeoutMs: TURN_END_TIMEOUT_MS,
    keyProvider: { id: "deepseek", apiKey: () => "sk-openbot-e2e-not-valid" },
    mcpServers: () => [],
    ...(piCase.confined ? { confine: (target) => target } : {}),
  });
  let turnError: string | null = null;
  const started = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<Outcome>();
  client.on("notification", ({ method, params }) => {
    if (method === "turn/started") started.resolve();
    if (method === "error") turnError = getString(getRecord(params, "error"), "message") ?? null;
    if (method === "turn/completed")
      ended.resolve({ status: getString(getRecord(params, "turn"), "status") ?? "", error: turnError });
  });
  client.start();
  try {
    const threadId = await startThread(client, { cwd: root, model: "fake" });
    const input = [{ type: "text", text: "Say OK." }];
    const turn = runCauseEffect(client.request("turn/start", { threadId, input }, (value) => value)).catch(() => null);
    await started.promise;
    if (piCase.stage === "stop")
      await runCauseEffect(client.request("turn/interrupt", { threadId }, (value) => value)).catch(() => null);
    await turn;
    return await ended.promise;
  } catch (error) {
    return { status: "not started", error: error instanceof Error ? error.message : String(error) };
  } finally {
    await stopClients([client]);
  }
}

try {
  await mkdir(join(root, "agent", "sessions"), { recursive: true });
  await writeFile(join(root, "pi"), FAKE_PI, { mode: 0o755 });
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  for (const [index, piCase] of CASES.entries()) {
    const { status, error } = await outcome(piCase, index);
    const shown = error === null ? null : userErrorMessage(error, FALLBACK);
    const texts = error === null ? [] : TRANSLATED_LOCALES.map((locale) => userErrorMessage(error, FALLBACK, locale));
    const longest = Math.max(0, ...texts.map((text) => text.length));
    report.cases.push({ name: piCase.name, status, error, shown, longest });
    assert.equal(shown, piCase.shown, piCase.name);
    if (piCase.shown === sourceText("error.provider.piWorkspaceOnlyBlocked"))
      assert.deepEqual(
        texts,
        TRANSLATED_LOCALES.map((locale) => sourceTranslateFor(locale)("error.provider.piWorkspaceOnlyBlocked")),
        `${piCase.name}: the whole text is translated`,
      );
    assert.ok(longest <= DESKTOP_ERROR_LIMIT, `${piCase.name}: the desktop cuts the text in one language`);
    assert.equal(status, { start: "not started", turn: "failed", stop: "interrupted" }[piCase.stage], piCase.name);
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(await writeProviderReport(OUT, report));
