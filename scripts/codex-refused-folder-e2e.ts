import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { TRANSLATED_LOCALES } from "@openbot/i18n/locale";
import { sourceText } from "@openbot/i18n/source";
import { teeLogLines } from "@openbot/logging";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { getString, isRecord } from "../src/backend/protocol";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-refused-folder-e2e");
const SHOWN_TEXT_LIMIT = 300;
const root = await mkdtemp(join(tmpdir(), "openbot-refused-folder-"));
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
const { codexRefusedFolders } = await import("../src/backend/codex-sandbox-log");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.179.0\\n");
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
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-5.5", displayName: "GPT-5.5" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start":
    case "thread/resume": {
      const threadId = message.method === "thread/start" ? "thread-" + (++threads) : params.threadId;
      write({ id: message.id, result: { thread: { id: threadId, turns: [] } } });
      return;
    }
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const { log: lines, ageMinutes } = control();
      const turnId = "turn-" + (++turns);
      const threadId = params.threadId;
      const roots = params.sandboxPolicy.writableRoots || [];
      const failing = lines.filter((line) => !line.root || roots.includes(line.root));
      const failed = params.sandboxPolicy.type === "workspaceWrite" && failing.length > 0;
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId, turn: { id: turnId } } });
      setTimeout(() => {
        const now = new Date();
        const time = new Date(now.getTime() - ageMinutes * 60000).toISOString().replace("Z", "000000+00:00");
        const folder = require("node:path").join(process.env.CODEX_HOME, ".sandbox");
        fs.mkdirSync(folder, { recursive: true });
        const text = failing.filter((line) => line.text).map((line) => "[" + time + "] " + line.text + "\\n").join("");
        if (failed && text) fs.appendFileSync(folder + "/sandbox." + now.toISOString().slice(0, 10) + ".log", text);
        for (const index of [1, 2]) {
          const item = {
            type: "commandExecution",
            id: "command-" + turnId + "-" + index,
            command: "Get-ChildItem",
            cwd: params.cwd,
            status: failed ? "failed" : "completed",
            exitCode: failed ? null : 0,
            aggregatedOutput: failed
              ? "Failed to create unified exec process: helper_unknown_error: setup refresh had errors"
              : "report.txt",
          };
          write({ method: "item/started", params: { threadId, turnId, item: { ...item, status: "inProgress", aggregatedOutput: null } } });
          write({ method: "item/completed", params: { threadId, turnId, item } });
        }
        setTimeout(() => {
          const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
          write({ method: "item/completed", params: { threadId, turnId, item } });
          write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
        }, 100);
      }, 20);
      return;
    }
    case "turn/interrupt": {
      write({ id: message.id, result: {} });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted" } } });
    }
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
      log({ method: message.method ?? null, id: message.id ?? null, params: message.params ?? null });
      if (message.method && message.id !== undefined) answer(message);
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

const REFUSED = "SetSecurityInfo failed: 87";
const FOLDERS_FAILED = sourceText("error.agent.codexSandboxFoldersFailed");
const UNAVAILABLE = sourceText("error.agent.codexSandboxUnavailable");
const folderRefused = (folder: string) => sourceText("error.agent.codexSandboxFolderRefused", { folder });

interface LogLine {
  root?: string;
  text?: string;
}

interface FolderCase {
  name: string;
  folders: string[];
  access: "workspace" | "full";
  log: (folders: string[]) => LogLine[];
  ageMinutes?: number;
  warning: string | null;
  leftOut: boolean;
}

interface TurnReport {
  roots: string[];
  workspaceRoots: string[];
  warnings: string[];
}

const report: {
  cases: { name: string; turns: TurnReport[]; instructionsNameFolder: boolean; passed: boolean }[];
  windowsPaths: { name: string; refused: string[]; passed: boolean }[];
  texts: { locale: string; longest: number }[];
  passed: boolean;
  error?: string;
} = { cases: [], windowsPaths: [], texts: [], passed: false };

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

function requests(method: string) {
  return completeLines(readFileSync(logPath, "utf8"))
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) =>
      isRecord(entry) && getString(entry, "method") === method && isRecord(entry.params) ? [entry.params] : [],
    );
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const cases: FolderCase[] = [
  {
    name: "Codex names the added folder",
    folders: ["Reports", "Local"],
    access: "workspace",
    log: ([reports = ""]) => [{ root: reports, text: `write ACE grant failed on ${reports}: ${REFUSED}` }],
    warning: folderRefused("Reports"),
    leftOut: true,
  },
  {
    name: "Codex names a protected folder inside the added folder",
    folders: ["Project"],
    access: "workspace",
    log: ([project = ""]) => [{ root: project, text: `deny ACE failed on ${join(project, ".git")}: ${REFUSED}` }],
    warning: folderRefused("Project"),
    leftOut: true,
  },
  {
    name: "Codex names no added folder",
    folders: ["Kept"],
    access: "workspace",
    log: () => [{ text: `write ACE grant failed on ${join(root, "runtime")}: ${REFUSED}` }],
    warning: FOLDERS_FAILED,
    leftOut: false,
  },
  {
    name: "Codex writes no log",
    folders: ["Silent"],
    access: "workspace",
    log: () => [{}],
    warning: FOLDERS_FAILED,
    leftOut: false,
  },
  {
    name: "The log line is from before the turn",
    folders: ["Earlier"],
    access: "workspace",
    log: ([earlier = ""]) => [{ text: `write ACE grant failed on ${earlier}: ${REFUSED}` }],
    ageMinutes: 5,
    warning: FOLDERS_FAILED,
    leftOut: false,
  },
  {
    name: "The agent has no added folder",
    folders: [],
    access: "workspace",
    log: () => [{ text: `write ACE grant failed on ${join(root, "runtime")}: ${REFUSED}` }],
    warning: UNAVAILABLE,
    leftOut: false,
  },
  {
    name: "Full access",
    folders: ["Open"],
    access: "full",
    log: ([open = ""]) => [{ text: `write ACE grant failed on ${open}: ${REFUSED}` }],
    warning: null,
    leftOut: false,
  },
];

const WORKSPACE = "C:\\Users\\user\\OpenBot\\Agents\\Ada";
const SHARED = "C:\\Users\\user\\OpenBot\\Shared";
const windowsPaths = [
  {
    name: "Letter case and a long path prefix",
    added: ["G:\\My Drive\\Reports"],
    line: "write ACE grant failed on \\\\?\\g:\\my drive\\REPORTS",
    refused: ["G:\\My Drive\\Reports"],
  },
  { name: "Drive root", added: ["E:\\"], line: "write ACE grant failed on E:\\", refused: ["E:\\"] },
  {
    name: "Only the inner one of two nested folders",
    added: ["G:\\Team", "G:\\Team\\Plans"],
    line: "deny ACE failed on G:\\Team\\Plans\\.git",
    refused: ["G:\\Team\\Plans"],
  },
  {
    name: "A write line for a child does not name the parent",
    added: ["G:\\Team"],
    line: "write ACE grant failed on G:\\Team\\Plans",
    refused: [],
  },
  {
    name: "A folder with the same start of its name",
    added: ["G:\\Team"],
    line: "deny ACE failed on G:\\Team 2\\.git",
    refused: [],
  },
  {
    name: "The workspace inside an added folder",
    added: ["C:\\Users\\user\\OpenBot"],
    line: `deny ACE failed on ${WORKSPACE}\\.git`,
    refused: [],
  },
  {
    name: "The Shared folder that is also an added folder",
    added: [SHARED],
    line: `write ACE grant failed on ${SHARED}`,
    refused: [],
  },
];

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
await writeFile(controlPath, JSON.stringify({ log: [], ageMinutes: 0 }));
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
const warnings: { agentId: string | null; message: string }[] = [];
agents.on("event", (event) => {
  if (event.type === "error" && event.code === "agent_warning")
    warnings.push({ agentId: event.agentId ?? null, message: event.message });
});
const logLines: string[] = [];
const stopLog = teeLogLines(["codex-app-server"], (line) => logLines.push(line));

async function runTurn(agentId: string, text: string): Promise<TurnReport> {
  const firstTurn = requests("turn/start").length;
  const firstWarning = warnings.length;
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
  assert.ok(receipt);
  await waitFor(`the message "${text}" to end`, () => {
    const deliveries = agents.listQueue(agentId).deliveries;
    return deliveries.length > 0 && deliveries.every((item) => item.status === "completed" || item.status === "failed");
  });
  const [turn] = requests("turn/start").slice(firstTurn);
  const policy = isRecord(turn?.sandboxPolicy) ? turn.sandboxPolicy : {};
  return {
    roots: texts(policy.writableRoots),
    workspaceRoots: texts(turn?.runtimeWorkspaceRoots),
    warnings: warnings
      .slice(firstWarning)
      .filter((warning) => warning.agentId === agentId)
      .map((warning) => warning.message),
  };
}

try {
  for (const locale of TRANSLATED_LOCALES) {
    const shown = [folderRefused("x".repeat(32)), FOLDERS_FAILED].map((text) => userErrorMessage(text, "", locale));
    const longest = Math.max(...shown.map((text) => text.length));
    report.texts.push({ locale, longest });
    assert.ok(
      shown.every((text) => text.length > 0),
      `${locale}: a text is hidden`,
    );
    assert.ok(longest <= SHOWN_TEXT_LIMIT, `${locale}: a text of ${longest} characters is cut off`);
    if (locale !== "en") assert.notEqual(shown[0], folderRefused("x".repeat(32)), `${locale}: the text is English`);
  }

  for (const [index, entry] of windowsPaths.entries()) {
    const codexHome = join(root, `windows-${index}`);
    mkdirSync(join(codexHome, ".sandbox"), { recursive: true });
    const now = new Date();
    writeFileSync(
      join(codexHome, ".sandbox", `sandbox.${now.toISOString().slice(0, 10)}.log`),
      `[${now.toISOString().replace("Z", "997400+00:00")}] ${entry.line}: ${REFUSED}\r\n`,
    );
    const refused = await runCauseEffect(
      codexRefusedFolders(codexHome, {
        startedAt: now.getTime() - 1_000,
        kept: [WORKSPACE, SHARED],
        added: entry.added,
      }),
    );
    const result = { name: entry.name, refused, passed: false };
    report.windowsPaths.push(result);
    assert.deepEqual(refused, entry.refused, entry.name);
    result.passed = true;
  }

  await runCauseEffect(agents.initialize());
  for (const [index, entry] of cases.entries()) {
    const folders = entry.folders.map((name) => join(root, "added", name));
    for (const folder of folders) mkdirSync(folder, { recursive: true });
    await writeFile(controlPath, JSON.stringify({ log: [], ageMinutes: 0 }));
    const agent = await runCauseEffect(
      agents.createAgent({
        name: `Folder ${index + 1}`,
        description: "Checks the folders of the Codex sandbox.",
        avatarSeed: `folder-${index}`,
        avatarHue: null,
        initialMessage: "First message.",
      }),
    );
    await waitFor("the first message to end", () =>
      agents.listQueue(agent.id).deliveries.some((item) => item.status === "completed"),
    );
    await runCauseEffect(store.updateAgent({ agentId: agent.id, access: entry.access, additionalFolders: folders }));
    await writeFile(controlPath, JSON.stringify({ log: entry.log(folders), ageMinutes: entry.ageMinutes ?? 0 }));
    const turns = [await runTurn(agent.id, "List the files."), await runTurn(agent.id, "List the files again.")];
    const [first, second] = turns;
    assert.ok(first && second);
    const named = [...requests("thread/start"), ...requests("thread/resume")].some((params) =>
      (getString(params, "developerInstructions") ?? "").includes(
        `Windows does not let the sandbox cover them: ${folders[0]}.`,
      ),
    );
    const result = { name: entry.name, turns, instructionsNameFolder: named, passed: false };
    report.cases.push(result);
    assert.deepEqual(first.warnings, entry.warning ? [entry.warning] : [], `${entry.name}: first turn`);
    if (entry.access === "workspace")
      for (const folder of folders) assert.ok(first.roots.includes(folder), `${entry.name}: ${folder} is not a root`);
    if (entry.leftOut) {
      const [refused = "", ...others] = folders;
      assert.ok(!second.roots.includes(refused), `${entry.name}: the folder is still a writable root`);
      assert.ok(!second.workspaceRoots.includes(refused), `${entry.name}: the folder is still a workspace root`);
      for (const folder of others) assert.ok(second.roots.includes(folder), `${entry.name}: ${folder} was left out`);
      assert.deepEqual(second.warnings, [], `${entry.name}: the next turn still warns`);
      await runCauseEffect(store.updateAgent({ agentId: agent.id, access: "full" }));
      const firstSession = requests("thread/start").length;
      const open = await runTurn(agent.id, "List the files with full access.");
      turns.push(open);
      assert.ok(open.workspaceRoots.includes(refused), `${entry.name}: full access does not give the folder back`);
      assert.deepEqual(open.warnings, [], `${entry.name}: full access warns`);
      const [session] = requests("thread/start").slice(firstSession);
      const instructions = getString(session, "developerInstructions") ?? "";
      assert.ok(
        instructions.includes(`folders to work in: ${folders.join(", ")}.`),
        `${entry.name}: the instructions for full access do not name the folder`,
      );
      assert.ok(!instructions.includes("does not let the sandbox cover"), `${entry.name}: full access has a limit`);
    } else {
      assert.deepEqual(second.roots, first.roots, `${entry.name}: the roots changed`);
      assert.deepEqual(second.warnings, first.warnings, `${entry.name}: the next turn has another warning`);
    }
    assert.equal(named, entry.leftOut, `${entry.name}: the agent instructions`);
    result.passed = true;
  }
  assert.ok(
    logLines.every((line) => !line.includes(join(root, "added"))),
    "A log line has a folder path",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  stopLog();
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
