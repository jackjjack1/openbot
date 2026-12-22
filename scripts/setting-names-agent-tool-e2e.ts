import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { z } from "zod";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/setting-names-agent-tool-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-setting-names-tool-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, "codex");
const fakeLog = join(root, "codex.jsonl");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const CALL_MARK = "SETTING-CALL";
const PERSON = { id: "local", name: "Alex" };

const FAKE_CODEX = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.160.1\\n");
  process.exit(0);
}
const LOG = ${JSON.stringify(fakeLog)};
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let threads = 0;
let turns = 0;
const waiting = new Map();
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const log = (entry) => appendFileSync(LOG, JSON.stringify(entry) + "\\n");
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const finish = (threadId, turnId) => {
  const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
  write({ method: "item/completed", params: { threadId, turnId, item } });
  write({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
};
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/read": return write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-6-luna", displayName: "GPT-6 Luna" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + (++threads), turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + (++turns);
      const text = (params.input || []).map((item) => item.text || "").join("\\n");
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      const calls = text.includes(${JSON.stringify(CALL_MARK)}) ? [...text.matchAll(/<<ARGS([\\s\\S]*?)ARGS>>/g)] : [];
      const match = calls.at(-1);
      if (!match) return setTimeout(() => finish(params.threadId, turnId), 20);
      const id = "tool-" + turnId;
      waiting.set(id, { threadId: params.threadId, turnId });
      const { __tool, ...args } = JSON.parse(match[1].replace(/\\\\"/g, '"'));
      return write({
        id,
        method: "item/tool/call",
        params: {
          threadId: params.threadId,
          turnId,
          callId: "call-" + turnId,
          namespace: "openbot",
          tool: "tool_call",
          arguments: { name: "openbot." + __tool, arguments: args },
        },
      });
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
      if (message.method && message.id !== undefined) answer(message);
      else if (!message.method && waiting.has(message.id)) {
        const turn = waiting.get(message.id);
        waiting.delete(message.id);
        log({ turnId: turn.turnId, result: message.result ?? null, error: message.error ?? null });
        finish(turn.threadId, turn.turnId);
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

interface ToolLog {
  turnId: string;
  result: { success: boolean; contentItems: { type: string; text: string }[] } | null;
  error: unknown;
}

const namesSchema = z.record(z.string(), z.record(z.string(), z.string()));
const placesSchema = z.array(z.object({ title: z.string(), place: z.string(), about: z.string() }));
const answerSchema = z.object({
  status: z.string(),
  serverPlaces: placesSchema.optional(),
  phonePlaces: placesSchema.optional(),
  appNames: z.object({ computer: namesSchema, phone: namesSchema }).optional(),
  next: z.string(),
});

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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function toolLogs(): ToolLog[] {
  let text = "";
  try {
    text = readFileSync(fakeLog, "utf8");
  } catch {
    return [];
  }
  return completeLines(text)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const report: {
  answers: Record<string, z.infer<typeof answerSchema>>;
  checks: string[];
  passed: boolean;
  error?: string;
} = {
  answers: {},
  checks: [],
  passed: false,
};
const check = (name: string, run: () => void) => {
  run();
  report.checks.push(name);
};

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const agents = new AgentService({
  store,
  mailbox: new MailboxStore(userData, store.sharedRoot, store.database),
  browser,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
  timezone: () => "UTC",
});

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgentProfile({ name: "Helper", description: "Helper", avatarSeed: "helper", avatarHue: null }),
  );
  const ask = async (setting: string) => {
    const before = toolLogs().length;
    const call = JSON.stringify({ __tool: "show_setting", setting });
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: `${CALL_MARK} <<ARGS${call}ARGS>>` }, PERSON));
    const entry = await waitFor(`the answer for ${setting}`, () => toolLogs()[before]);
    assert.equal(entry.result?.success, true, JSON.stringify(entry.error));
    await waitFor("the chat turn to end", () =>
      agents
        .listQueue(agent.id)
        .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status)),
    );
    const answer = answerSchema.parse(JSON.parse(entry.result?.contentItems.map((item) => item.text).join("") ?? ""));
    report.answers[setting] = answer;
    return answer;
  };

  const vault = await ask("vault");
  check("The Vault has the names that the desktop app shows, in each language that translates them", () => {
    assert.equal(vault.appNames?.computer["Server settings"]?.pl, "Ustawienia serwera");
    assert.equal(vault.appNames?.computer.Vault?.pl, "Sejf");
    assert.equal(vault.appNames?.computer.Vault?.nl, "Kluis");
  });
  check("A language that shows the English name is not listed", () => {
    assert.equal(vault.appNames?.computer.Vault?.de, undefined);
    assert.equal(vault.appNames?.computer.Vault?.en, undefined);
  });
  check("The phone has only the names that differ from the desktop app", () => {
    assert.equal(vault.appNames?.phone.Vault?.pl, "Vault");
    assert.equal(vault.appNames?.phone.Vault?.id, undefined);
    assert.equal(vault.appNames?.phone["Server settings"]?.pl, undefined);
    assert.notEqual(vault.appNames?.phone["Server settings"]?.zh, vault.appNames?.computer["Server settings"]?.zh);
  });
  check("The answer keeps the English steps, says who can open the Vault, and explains the names", () => {
    const place = vault.serverPlaces?.find(({ title }) => title === "Vault");
    assert.ok(place?.place.includes("> Vault"));
    assert.ok(place?.about.startsWith("Only the owner or an admin."));
    assert.ok(vault.next.includes("appNames"));
  });

  const skills = await ask("skill learning");
  check("A section with another name on the phone has both names", () => {
    assert.equal(skills.appNames?.computer.Memory?.pl, "Pamięć");
    assert.equal(skills.appNames?.phone.Agents?.pl, "Agenci");
  });

  for (const setting of ["email mailbox", "dark mode"]) {
    const answer = await ask(setting);
    check(`An answer with no place in Server settings has no names: ${setting}`, () => {
      assert.equal(answer.status, "matches");
      assert.equal(answer.appNames, undefined);
      assert.ok(!answer.next.includes("appNames"));
    });
  }

  const remoteDesktop = await ask("control computer");
  check("Remote desktop has its name on the desktop app and on the phone", () => {
    assert.equal(remoteDesktop.appNames?.computer["Remote desktop"]?.pl, "Zdalny pulpit");
    assert.equal(remoteDesktop.appNames?.phone["Control computer"]?.pl, "Steruj komputerem");
  });

  const serverSearches: Record<string, string[]> = {
    "remote desktop": ["Remote desktop"],
    "remote control sunshine server screen": ["Remote desktop", "Publish this server"],
    sunshine: ["Remote desktop"],
    "control computer": ["Remote desktop"],
    "see the screen of my server": ["Use my Claude Code setup", "Remote desktop"],
    "control my computer from my phone": ["Use my Claude Code setup", "Publish this server", "Remote desktop"],
    "control another computer": ["Add a server", "Publish this server", "Remote desktop"],
    "desktop notifications": [],
    "move agents to remote server": ["Publish this server", "Transfer"],
    "saved password on remote server": ["Publish this server", "Vault"],
    "mailbox on remote server": ["Publish this server", "Email"],
    "password screen on my server": ["Use my Claude Code setup", "Remote desktop", "Vault"],
  };
  for (const [setting, titles] of Object.entries(serverSearches)) {
    const answer = await ask(setting);
    check(`Server places for: ${setting}`, () => {
      assert.deepEqual(
        (answer.serverPlaces ?? []).map(({ title }) => title),
        titles,
      );
    });
  }

  const phoneSearches: Record<string, string[]> = {
    CarPlay: ["CarPlay"],
    "recognize only my voice speaker identification": ["Only my voice"],
    "car driving mode voice isolation my voice only": ["Only my voice", "CarPlay"],
    "only my voice": ["Only my voice"],
    "Android Auto": ["CarPlay"],
    Siri: ["Shortcuts"],
    voice: [],
    "change the voice": [],
    "other voices": [],
    "voice speed": [],
    "voice server": [],
    "profile picture": [],
    "auto update": [],
    "credit card": [],
  };
  for (const [setting, titles] of Object.entries(phoneSearches)) {
    const answer = await ask(setting);
    check(`Phone places for: ${setting}`, () => {
      assert.deepEqual(
        (answer.phonePlaces ?? []).map(({ title }) => title),
        titles,
      );
      assert.equal(answer.next.includes("A phone place is only in the OpenBot phone app"), titles.length > 0);
      if (titles.length > 0) assert.equal(answer.status, "matches");
    });
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => undefined);
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "passed" : "FAILED"}: ${report.checks.length} checks; ${OUT}/report.json\n`);
  if (report.error) process.stderr.write(`${report.error}\n`);
}
