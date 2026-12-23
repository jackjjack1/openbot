import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { TEAM_APP_VERSION_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol";
import { teamCapabilitiesForProtocol, teamCapabilityHeaders } from "@openbot/contracts/team-protocol/current";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { sourceText } from "@openbot/i18n/source";
import { teeLogLines } from "@openbot/logging";
import { userErrorMessage } from "@openbot/user-errors";
import { plugin } from "bun";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AGENT_DATABASE_LIMITS } from "../src/backend/agent-data/agent-database-protocol";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import type { TeamApiBrowser } from "../src/main/team-api/dependencies";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build/agent-delete-damaged-index-e2e");
const DATABASE_HOST = join(ROOT, "src/backend/agent-data/agent-database-host.ts");
const HOST_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const FILLER_ROWS = 400;
const MANY_ROWS = 300_000;
const LOST_ENTRY_ROWS = 200_000;
const PAGE_BYTES = 4_096;
const SHORT_CHECK_DEADLINE_MS = 700;
const DAMAGED_TEXT = sourceText("error.agent.deleteDataDamaged");
const LATER_TEXT = sourceText("error.agent.deleteRepairLater");
const LOCK_HOLD_MS = 6_500;

let hostEntry = DATABASE_HOST;
const databaseHosts: ChildProcess[] = [];

function forkDatabaseHost() {
  const child = spawn("node", [hostEntry], { stdio: ["pipe", "pipe", "ignore"] });
  databaseHosts.push(child);
  return {
    stderr: null,
    postMessage: (request: unknown) => child.stdin.write(`${JSON.stringify(request)}\n`),
    on: (_event: "message", listener: (message: unknown) => void) => {
      createInterface({ input: child.stdout }).on("line", (line) => listener(JSON.parse(line)));
    },
    once: (_event: "exit", listener: (code: number | null) => void) => {
      child.once("exit", (code) => listener(code));
    },
    kill: () => child.kill("SIGKILL"),
  };
}

plugin({
  name: "agent-delete-damaged-index-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: { getPath: () => tmpdir(), getVersion: () => HOST_VERSION, isPackaged: false, on: () => undefined },
        BrowserWindow: Object.assign(class extends Inert {}, { getAllWindows: () => [] }),
        MessageChannelMain: class extends Inert {},
        Notification: Object.assign(class extends Inert {}, { isSupported: () => false }),
        clipboard: {},
        dialog: {},
        ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
        nativeImage: {},
        net: {},
        powerMonitor: { on: () => undefined },
        safeStorage: { isEncryptionAvailable: () => false },
        screen: {},
        session: {},
        shell: { openExternal: async () => undefined },
        systemPreferences: {},
        utilityProcess: { fork: forkDatabaseHost },
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");
const { findDamagedIndexesInHost } = await import("../src/main/agent-database-host-process");

const unused = () => Effect.die(new Error("Not used by this check."));
const agentBrowser: AgentBrowserHost = {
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
const teamBrowser: TeamApiBrowser = {
  listTabs: () => [],
  getControlState: () => ({ sessions: [] }),
  open: unused,
  activate: unused,
  navigate: unused,
  reload: unused,
  stop: unused,
  answerPermission: unused,
  takeUserControl: unused,
  startTeach: unused,
  stopTeach: () => [],
  releaseUserControl: () => {},
  releaseUserControlHeldBy: () => {},
  releaseUserControlRefused: () => {},
  close: unused,
  capturePreview: unused,
  setVisible: unused,
  getDisplayState: () => ({ tabs: [], activeTabId: null }),
  loadUrl: unused,
  isPrivate: () => false,
  startView: unused,
  dispatchViewInput: unused,
  copyViewSelection: unused,
  answerViewDialog: unused,
  importSignIn: unused,
  answerHttpSignIn: unused,
  changeElementNotes: unused,
  takeElementNotes: unused,
};

const SQLITE_WORKER = `
const { DatabaseSync } = require("node:sqlite");
const { path, steps } = JSON.parse(process.argv[1]);
let db;
const open = () => { db = new DatabaseSync(path, { defensive: false }); };
const define = (index, sql) => {
  db.exec("PRAGMA writable_schema = ON");
  db.prepare("UPDATE sqlite_schema SET sql = ? WHERE name = ?").run(sql, index);
  db.close();
  open();
};
const result = {};
open();
for (const step of steps) {
  if (step.exec) db.exec(step.exec);
  if (step.damage) {
    const { sql } = db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get(step.damage);
    define(step.damage, step.wrongSql);
    db.exec("REINDEX " + step.damage);
    if (step.whileWrong) db.exec(step.whileWrong);
    define(step.damage, sql);
  }
  if (step.check) result.problems = [...new Set(db.prepare("PRAGMA integrity_check(1000000)").all().map((row) => row.integrity_check.replace(/^row \\d+ /, "")))];
  if (step.quickCheck) result.quickCheck = db.prepare("PRAGMA quick_check").all().map((row) => row.quick_check);
  if (step.rows) {
    result.rows = [];
    for (const { name } of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_search%' AND sql NOT LIKE 'CREATE VIRTUAL%'").all())
      for (const row of db.prepare('SELECT * FROM "' + name + '" NOT INDEXED').iterate()) result.rows.push(name + " " + JSON.stringify(row));
  }
}
db.close();
process.stdout.write(JSON.stringify(result));
`;

type SqliteStep = {
  exec?: string;
  damage?: string;
  wrongSql?: string;
  whileWrong?: string;
  check?: boolean;
  quickCheck?: boolean;
  rows?: boolean;
};

function sqlite(path: string, steps: SqliteStep[]): { problems: string[]; quickCheck: string[]; rows: string[] } {
  const run = spawnSync("node", ["-e", SQLITE_WORKER, JSON.stringify({ path, steps })], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  assert.equal(run.status, 0, run.stderr);
  return { problems: [], quickCheck: [], rows: [], ...JSON.parse(run.stdout) };
}

const DAMAGE_RECORD_INDEX: SqliteStep = {
  damage: "agent_usage_skill_loads_occurred",
  wrongSql: "CREATE INDEX agent_usage_skill_loads_occurred ON agent_usage_skill_loads(skill)",
};
const DAMAGE_EVENT_INDEX: SqliteStep = {
  damage: "orchestration_events_command",
  wrongSql: "CREATE INDEX orchestration_events_command ON orchestration_events(event_type)",
};
const DUPLICATE_UNIQUE_ROWS: SqliteStep = {
  exec: "CREATE UNIQUE INDEX e2e_unique_load ON agent_usage_skill_loads(load_id) WHERE agent_id LIKE 'filler%'",
  damage: "e2e_unique_load",
  wrongSql: "CREATE INDEX e2e_unique_load ON agent_usage_skill_loads(load_id) WHERE agent_id LIKE 'filler%'",
  whileWrong:
    "INSERT INTO agent_usage_skill_loads SELECT 'filler-other', load_id, session_id, turn_id, provider, model, skill, tokens, estimated_cost_usd, occurred_at FROM agent_usage_skill_loads WHERE agent_id = 'filler' LIMIT 1",
};
const ROW_THAT_BREAKS_A_RULE =
  "PRAGMA ignore_check_constraints = ON; INSERT INTO agent_usage_skill_loads VALUES ('filler', 'no-skill', 's', 't', 'codex', 'm', '', 1, 0, '2026-01-01T00:00:00.000Z'); PRAGMA ignore_check_constraints = OFF";

const root = mkdtempSync(join(tmpdir(), "openbot-delete-damaged-index-"));
const stoppedCodex = join(root, "codex");
writeFileSync(stoppedCodex, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
process.env.OPENBOT_CODEX_PATH = stoppedCodex;
const logLines: string[] = [];
teeLogLines(["agent-removal"], (line) => logLines.push(line));

async function startHost(name: string) {
  const userData = join(root, name, "user-data");
  const database = new OpenBotDatabase(userData, undefined, findDamagedIndexesInHost);
  const store = new AgentStore(userData, join(root, name, "home"), database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, database);
  const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
  const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
  await runCauseEffect(sidebar.initialize());
  const agents = new AgentService({
    store,
    mailbox,
    browser: agentBrowser,
    sidebarLayout: sidebar,
    preferredProvider: "codex",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
    timezone: () => "UTC",
  });
  await runCauseEffect(agents.initialize());
  await runCauseEffect(team.initialize());
  if (!team.getIdentity()) await runCauseEffect(team.configure("E2E Host", OWNER.username, OWNER.password));
  const server = new TeamApiServer({
    store: team,
    agents,
    mailbox,
    channels: agents.channels,
    browser: teamBrowser,
    sidebarLayout: sidebar,
    appVersion: HOST_VERSION,
  });
  const port = await Effect.runPromise(server.start());
  return {
    agents,
    databasePath: database.path,
    async call(method: string, path: string, input: { token?: string; body?: unknown } = {}) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
          [TEAM_APP_VERSION_HEADER]: HOST_VERSION,
          ...teamCapabilityHeaders(TEAM_PROTOCOL_V10, teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10)),
          ...(input.token ? { Authorization: `Bearer ${input.token}` } : {}),
        },
        body: input.body === undefined ? null : JSON.stringify(input.body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    async stop() {
      await Effect.runPromise(server.stop());
      await runCauseEffect(agents.stop());
      database.close();
    },
  };
}

type Host = Awaited<ReturnType<typeof startHost>>;
const listed = (host: Host, id: string) => host.agents.listAgents().some((agent) => agent.id === id);
const deleteAgent = (host: Host, id: string) =>
  runCauseEffect(host.agents.deleteAgent(id)).then(
    () => "deleted",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

async function damagedWorkspace(name: string, damage: SqliteStep[]) {
  const first = await startHost(name);
  const agents: { id: string; folder: string }[] = [];
  for (const label of ["one", "two", "keeper"]) {
    const { id } = await runCauseEffect(
      first.agents.createAgentProfile({ name: label, description: label, avatarSeed: label, avatarHue: null }),
    );
    const folder = first.agents.listAgents().find((agent) => agent.id === id)?.workspacePath ?? "";
    writeFileSync(join(folder, "notes.md"), label);
    agents.push({ id, folder });
  }
  const { databasePath } = first;
  await first.stop();
  const owners = [...agents.map(({ id }) => id), "filler"].map((id) => `('${id}')`).join(", ");
  const { rows, quickCheck } = sqlite(databasePath, [
    {
      exec: `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ${FILLER_ROWS}), owner(id) AS (VALUES ${owners})
        INSERT INTO agent_usage_skill_loads SELECT id, 'load-' || n, 's', 't', 'codex', 'm', 'skill', 1, 0, '2026-01-01T00:00:00.000Z' FROM owner, seq`,
    },
    {
      exec: `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ${FILLER_ROWS})
        INSERT INTO orchestration_events(event_id, command_id, aggregate_type, aggregate_id, event_type, occurred_at, payload_json)
        SELECT 'filler-' || n, 'filler-' || n, 'e2e-filler', 'filler', 'filler', '2026-01-01T00:00:00.000Z', '{}' FROM seq`,
    },
    ...damage,
    { quickCheck: true, rows: true },
  ]);
  const [one, two, keeper] = agents;
  assert.ok(one && two && keeper);
  return { host: await startHost(name), databasePath, rowsBefore: rows, quickCheck, one, two, keeper };
}

const REWRITTEN_HISTORY =
  /^orchestration_command_receipts |^orchestration_events .*"aggregate_type":"(?:agents|mailbox|sidebar-layout)"/u;

function lostRows(before: readonly string[], after: readonly string[], deletedIds: readonly string[]): string[] {
  const left = new Set(after);
  return before.filter(
    (row) => !left.has(row) && !REWRITTEN_HISTORY.test(row) && !deletedIds.some((id) => row.includes(id)),
  );
}

const checks: { name: string; passed: boolean; detail?: unknown; error?: string }[] = [];
async function check(name: string, run: () => Promise<unknown>): Promise<void> {
  const firstLine = logLines.length;
  try {
    checks.push({ name, passed: true, detail: { result: await run(), log: logLines.slice(firstLine) } });
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    checks.push({ name, passed: false, detail: { log: logLines.slice(firstLine) }, error: message });
  }
  process.stdout.write(`${checks.at(-1)?.passed ? "ok  " : "FAIL"} ${name}\n`);
}

const repairLines = (from: number) => logLines.slice(from).filter((line) => line.includes("Built the damaged"));

await check("One damaged index: the Team API delete repairs it and the agent goes", async () => {
  const work = await damagedWorkspace("one-index", [DAMAGE_RECORD_INDEX]);
  const { host, one, two, keeper } = work;
  assert.deepEqual(work.quickCheck, ["ok"], "The start check does not see this damage.");
  const from = logLines.length;
  const login = await host.call("POST", TEAM_API_ROUTES.auth.login, { body: OWNER });
  assert.ok(isDynamicRecord(login.body) && typeof login.body.sessionToken === "string");
  const response = await host.call("DELETE", TEAM_API_ROUTES.agent.one(one.id), { token: login.body.sessionToken });
  assert.equal(response.status, 204, JSON.stringify(response.body));
  assert.ok(
    logLines.slice(from).some((line) => line.includes('"stage":"agent-files-and-record"') && line.includes("779")),
  );
  assert.equal(repairLines(from).length, 1);
  assert.equal(listed(host, one.id) || existsSync(one.folder), false);
  assert.equal(await deleteAgent(host, two.id), "deleted");
  assert.ok(listed(host, keeper.id) && existsSync(join(keeper.folder, "notes.md")));
  await host.stop();
  const after = sqlite(work.databasePath, [{ check: true, rows: true }]);
  assert.deepEqual(after.problems, ["ok"]);
  assert.deepEqual(lostRows(work.rowsBefore, after.rows, [one.id, two.id]), []);
  return { rowsCompared: work.rowsBefore.length };
});

await check("Two damaged indexes in two tables: two deletes at the same time share one repair", async () => {
  const work = await damagedWorkspace("two-indexes", [DAMAGE_RECORD_INDEX, DAMAGE_EVENT_INDEX]);
  const { host, one, two, keeper } = work;
  const from = logLines.length;
  const hostsBefore = databaseHosts.length;
  assert.deepEqual(await Promise.all([deleteAgent(host, one.id), deleteAgent(host, two.id)]), ["deleted", "deleted"]);
  assert.equal(databaseHosts.length - hostsBefore, 1, "One check process");
  assert.equal(repairLines(from).length, 1, "One repair line");
  assert.ok(repairLines(from)[0]?.includes("agent_usage_skill_loads_occurred"));
  assert.ok(repairLines(from)[0]?.includes("orchestration_events_command"));
  assert.ok(listed(host, keeper.id));
  await host.stop();
  const after = sqlite(work.databasePath, [{ check: true, rows: true }]);
  assert.deepEqual(after.problems, ["ok"]);
  assert.deepEqual(lostRows(work.rowsBefore, after.rows, [one.id, two.id]), []);
});

async function refusedRepair(name: string, damage: SqliteStep[], stillDamaged: string, whileRunning?: SqliteStep) {
  const work = await damagedWorkspace(name, damage);
  if (whileRunning) sqlite(work.databasePath, [whileRunning]);
  const { host, one, two, keeper } = work;
  const from = logLines.length;
  const login = await host.call("POST", TEAM_API_ROUTES.auth.login, { body: OWNER });
  assert.ok(isDynamicRecord(login.body) && typeof login.body.sessionToken === "string");
  const response = await host.call("DELETE", TEAM_API_ROUTES.agent.one(one.id), { token: login.body.sessionToken });
  assert.deepEqual(response.body, { error: DAMAGED_TEXT });
  assert.equal(await deleteAgent(host, two.id), DAMAGED_TEXT);
  assert.equal(repairLines(from).length, 0);
  for (const { id } of [one, two, keeper]) assert.ok(listed(host, id));
  await host.stop();
  const after = sqlite(work.databasePath, [{ check: true, rows: true }]);
  assert.ok(after.problems.includes(stillDamaged), JSON.stringify(after.problems));
  assert.deepEqual(lostRows(work.rowsBefore, after.rows, [one.id, two.id]), []);
  return { status: response.status, problems: after.problems };
}

await check("A fault in the rows of the same table: the repair rolls back, a clear text, and no row changes", () =>
  refusedRepair("other-damage", [DAMAGE_RECORD_INDEX], "missing from index agent_usage_skill_loads_occurred", {
    exec: ROW_THAT_BREAKS_A_RULE,
  }),
);

await check("An index that cannot be built again: the whole repair rolls back", () =>
  refusedRepair(
    "duplicate-rows",
    [DAMAGE_RECORD_INDEX, DUPLICATE_UNIQUE_ROWS],
    "missing from index agent_usage_skill_loads_occurred",
  ),
);

await check("Damaged pages outside the indexes: the check process names no index", async () => {
  const path = join(root, "damaged-pages.db");
  const damaged: SqliteStep = { damage: "rows_body", wrongSql: "CREATE INDEX rows_body ON rows(id)" };
  sqlite(path, [
    {
      exec: `CREATE TABLE rows(id INTEGER PRIMARY KEY, body TEXT); CREATE INDEX rows_body ON rows(body);
        CREATE TABLE pages(id INTEGER PRIMARY KEY, body TEXT);
        INSERT INTO rows VALUES (1, 'a'), (2, 'b');
        WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < 2000) INSERT INTO pages SELECT n, hex(randomblob(900)) FROM seq`,
    },
    damaged,
  ]);
  assert.deepEqual((await Effect.runPromise(findDamagedIndexesInHost(path)))?.names, ["rows_body"]);
  const file = openSync(path, "r+");
  const middle = Math.floor(statSync(path).size / PAGE_BYTES / 2);
  writeSync(file, Buffer.alloc(PAGE_BYTES * 4, 0x5a), 0, PAGE_BYTES * 4, middle * PAGE_BYTES);
  closeSync(file);
  assert.deepEqual((await Effect.runPromise(findDamagedIndexesInHost(path)))?.names, []);
});

await check(
  "A check that does not end: the process is stopped at the deadline, and a later delete repairs",
  async () => {
    const work = await damagedWorkspace("slow-check", [DAMAGE_RECORD_INDEX]);
    const silentHost = join(root, "silent-host.cjs");
    writeFileSync(
      silentHost,
      'process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n"); process.stdin.once("data", () => { for (;;); });',
    );
    const { indexCheckDeadlineMs } = AGENT_DATABASE_LIMITS;
    hostEntry = silentHost;
    Object.assign(AGENT_DATABASE_LIMITS, { indexCheckDeadlineMs: SHORT_CHECK_DEADLINE_MS });
    try {
      assert.equal(await deleteAgent(work.host, work.one.id), LATER_TEXT);
      const child = databaseHosts.at(-1);
      assert.ok(child);
      if (child.signalCode === null) await new Promise((done) => child.once("exit", done));
      assert.equal(child.signalCode, "SIGKILL");
      assert.ok(listed(work.host, work.one.id));
    } finally {
      hostEntry = DATABASE_HOST;
      Object.assign(AGENT_DATABASE_LIMITS, { indexCheckDeadlineMs });
    }
    assert.equal(await deleteAgent(work.host, work.one.id), "deleted", "The same app run can repair the database.");
    await work.host.stop();
  },
);

await check("A damaged table that takes too long to check: no repair, and a text that says so", async () => {
  const work = await damagedWorkspace("large-table", [DAMAGE_RECORD_INDEX]);
  const from = logLines.length;
  const { longestRepairMs } = AGENT_DATABASE_LIMITS;
  Object.assign(AGENT_DATABASE_LIMITS, { longestRepairMs: -1 });
  try {
    assert.equal(await deleteAgent(work.host, work.one.id), DAMAGED_TEXT);
  } finally {
    Object.assign(AGENT_DATABASE_LIMITS, { longestRepairMs });
  }
  assert.equal(repairLines(from).length, 0);
  assert.ok(listed(work.host, work.one.id));
  await work.host.stop();
});

await check("An index that lost its entries: the expected time counts the rows of the table", async () => {
  const estimate = async (name: string, wrongSql: string) => {
    const path = join(root, name);
    sqlite(path, [
      {
        exec: `CREATE TABLE rows(id INTEGER PRIMARY KEY, flag INTEGER, body TEXT);
          CREATE INDEX rows_flag ON rows(flag);
          ${[1, 2, 3, 4].map((n) => `CREATE INDEX rows_body_${n} ON rows(body, id);`).join(" ")}
          WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ${LOST_ENTRY_ROWS}) INSERT INTO rows SELECT n, n % 2, hex(randomblob(12)) FROM seq`,
      },
      { damage: "rows_flag", wrongSql },
    ]);
    const damage = await Effect.runPromise(findDamagedIndexesInHost(path));
    assert.deepEqual(damage?.names, ["rows_flag"]);
    return damage.estimatedMs;
  };
  const allEntries = await estimate("wrong-entries.db", "CREATE INDEX rows_flag ON rows(id)");
  const noEntries = await estimate("lost-entries.db", "CREATE INDEX rows_flag ON rows(flag) WHERE id < 0");
  assert.ok(noEntries * 3 > allEntries, `Expected ${allEntries} ms with entries, ${noEntries} ms with none`);
  return { allEntries, noEntries };
});

await check("Many small rows: the expected time of the repair agrees with the real time", async () => {
  const manySmallRows: SqliteStep = {
    exec: `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ${MANY_ROWS})
      INSERT INTO agent_usage_skill_loads SELECT 'many', hex(randomblob(16)), 's', 't', 'codex', 'm', 'skill', 1, 0, hex(randomblob(12)) FROM seq`,
  };
  const work = await damagedWorkspace("many-small-rows", [manySmallRows, DAMAGE_RECORD_INDEX]);
  const from = logLines.length;
  assert.equal(await deleteAgent(work.host, work.one.id), "deleted");
  await work.host.stop();
  const details = JSON.parse(/\{.*\}$/u.exec(repairLines(from)[0] ?? "")?.[0] ?? "null");
  assert.ok(isDynamicRecord(details));
  const estimatedMs = Number(details.estimatedMs);
  const durationMs = Number(details.durationMs);
  assert.ok(durationMs <= estimatedMs * 2, `Expected ${estimatedMs} ms, real ${durationMs} ms`);
  assert.ok(estimatedMs <= durationMs * 6, `Expected ${estimatedMs} ms, real ${durationMs} ms`);
  return { rows: MANY_ROWS, estimatedMs, durationMs };
});

await check("The time limit of the check grows with the size of the database", async () => {
  const work = await damagedWorkspace("large-file", [DAMAGE_RECORD_INDEX]);
  const { indexCheckDeadlineMs, indexCheckDeadlinePerGigabyteMs } = AGENT_DATABASE_LIMITS;
  const gigabytes = statSync(work.databasePath).size / 1024 ** 3;
  Object.assign(AGENT_DATABASE_LIMITS, {
    indexCheckDeadlineMs: 0,
    indexCheckDeadlinePerGigabyteMs: indexCheckDeadlineMs / gigabytes,
  });
  try {
    assert.equal(await deleteAgent(work.host, work.one.id), "deleted");
  } finally {
    Object.assign(AGENT_DATABASE_LIMITS, { indexCheckDeadlineMs, indexCheckDeadlinePerGigabyteMs });
  }
  await work.host.stop();
});

await check("Another process locks the database during the repair: a later delete repairs", async () => {
  const work = await damagedWorkspace("locked-database", [DAMAGE_RECORD_INDEX]);
  const from = logLines.length;
  const lockingHost = join(root, "locking-host.cjs");
  const released = join(root, "lock-released");
  const holdLock = `const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { timeout: 5000 });
    db.exec("BEGIN IMMEDIATE");
    console.log("locked");
    setTimeout(() => { db.exec("ROLLBACK"); db.close(); require("node:fs").writeFileSync(process.argv[2], ""); }, ${LOCK_HOLD_MS});`;
  writeFileSync(
    lockingHost,
    `const { spawn } = require("node:child_process");
    console.log(JSON.stringify({ kind: "ready" }));
    process.stdin.once("data", (line) => {
      const { id, databasePath } = JSON.parse(line);
      const lock = spawn(process.execPath, ["-e", ${JSON.stringify(holdLock)}, databasePath, ${JSON.stringify(released)}], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
      lock.stdout.once("data", () => console.log(JSON.stringify({ id, ok: true, result: { rows: [["${DAMAGE_RECORD_INDEX.damage}", 1]] } })));
    });`,
  );
  hostEntry = lockingHost;
  try {
    assert.equal(await deleteAgent(work.host, work.one.id), LATER_TEXT);
  } finally {
    hostEntry = DATABASE_HOST;
  }
  assert.ok(logLines.slice(from).some((line) => line.includes("Could not repair") && line.includes('"errcode":5')));
  assert.ok(listed(work.host, work.one.id));
  while (!existsSync(released)) await new Promise((done) => setTimeout(done, 50));
  assert.equal(await deleteAgent(work.host, work.one.id), "deleted");
  await work.host.stop();
  assert.deepEqual(sqlite(work.databasePath, [{ check: true }]).problems, ["ok"]);
});

await check("The new texts show in each language", async () => {
  const { TRANSLATED_LOCALES } = await import("@openbot/i18n/locale");
  const shown = [DAMAGED_TEXT, LATER_TEXT].flatMap((text) =>
    TRANSLATED_LOCALES.map((locale) => userErrorMessage(new Error(text), "fallback", locale)),
  );
  assert.equal(shown.includes("fallback"), false);
  assert.equal(new Set(shown).size, TRANSLATED_LOCALES.length * 2);
  return shown;
});

for (const child of databaseHosts) child.kill("SIGKILL");
rmSync(root, { recursive: true, force: true });
const passed = checks.every((entry) => entry.passed);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
process.stdout.write(`${passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
for (const { name, error } of checks) if (error) process.stdout.write(`${name}\n${error}\n`);
process.exit(passed ? 0 : 1);
