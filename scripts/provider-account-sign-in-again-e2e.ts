import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentEvent } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { TEAM_APP_VERSION_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol";
import { teamCapabilitiesForProtocol, teamCapabilityHeaders } from "@openbot/contracts/team-protocol/current";
import { PROVIDER_ACCOUNT_CODE_ROUTES } from "@openbot/contracts/team-protocol/provider-account-code-v1";
import { PROVIDER_ACCOUNTS_ROUTES } from "@openbot/contracts/team-protocol/provider-accounts-v1";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { TRANSLATED_LOCALES } from "@openbot/i18n";
import { localizeSourceText, sourceText } from "@openbot/i18n/source";
import { plugin } from "bun";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { TeamApiBrowser } from "../src/main/team-api/dependencies";

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-account-sign-in-again-e2e");
const HOST_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const OWN_LOGIN = "own@example.com";
const EXPIRED_LOGIN = "work@example.com";
const OTHER_LOGIN = "other@example.com";
const root = await mkdtemp(join(tmpdir(), "openbot-account-sign-in-again-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const codexHome = join(home, ".codex");
const accountsRoot = join(root, "provider-accounts");
const fakeCodex = join(root, "codex");
const nextLogin = join(root, "next-login");
const approved = join(root, "code-approved");

process.env.HOME = home;
process.env.CODEX_HOME = codexHome;
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(codexHome, { recursive: true });

plugin({
  name: "provider-account-sign-in-again-electron-boundary",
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
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ProviderAccountStore } = await import("../src/backend/agent/provider-account-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { SidebarLayoutStore } = await import("../src/backend/sidebar-layout-store");
const { ProviderAccountsHost } = await import("../src/main/provider-accounts-host");

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
const { join } = require("node:path");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.179.0\\n");
  process.exit(0);
}
const home = process.env.CODEX_HOME;
const signInFile = join(home, "auth.json");
const expiredFile = join(home, "expired");
if (process.argv.includes("logout")) {
  fs.rmSync(signInFile, { force: true });
  process.exit(0);
}
const signIn = () => {
  fs.writeFileSync(signInFile, JSON.stringify({ email: fs.readFileSync(${JSON.stringify(nextLogin)}, "utf8") }));
  fs.rmSync(expiredFile, { force: true });
  process.exit(0);
};
const account = () => {
  if (!fs.existsSync(signInFile) || fs.existsSync(expiredFile)) return null;
  return { type: "chatgpt", email: JSON.parse(fs.readFileSync(signInFile, "utf8")).email };
};
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let turns = 0;
process.stdout.on("error", () => process.exit(0));
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (message) => {
  const params = message.params || {};
  const result = (value) => write({ id: message.id, result: value });
  switch (message.method) {
    case "initialize": return result({});
    case "account/read": return result({ account: account(), requiresOpenaiAuth: true });
    case "account/rateLimits/read": return result({ rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null });
    case "model/list": return result({ data: [{ model: "gpt-6-luna", displayName: "GPT-6 Luna" }] });
    case "plugin/list": return result({ marketplaces: [] });
    case "config/read": return result(config);
    case "config/batchWrite": return result({});
    case "thread/start": return result({ thread: { id: "thread-" + process.pid, turns: [] } });
    case "thread/resume":
    case "thread/read": return result({ thread: { id: params.threadId, turns: [] } });
    case "thread/unsubscribe": return result({ status: "Unsubscribed" });
    case "thread/turns/list":
    case "thread/items/list": return result({ data: [], nextCursor: null });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      result({ turn: { id: turnId, status: "inProgress", items: [] } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      const item = { type: "agentMessage", id: "message-" + turnId, text: "Done as " + account()?.email + ".", phase: "final_answer" };
      write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
      return write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
    }
    default: return write({ id: message.id, error: { code: -32601, message: "Method not found: " + message.method } });
  }
};
if (process.argv.includes("--device-auth")) {
  process.stdout.write("Open this link:\\nhttps://auth.openai.com/codex/device\\nEnter this one-time code\\nABCD-12345\\n\\n");
  setInterval(() => {
    if (fs.existsSync(${JSON.stringify(approved)})) signIn();
  }, 20);
} else if (process.argv.includes("login")) {
  signIn();
} else {
  process.stdin.setEncoding("utf8");
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\\n");
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const message = JSON.parse(line);
      if (message.method && message.id !== undefined) answer(message);
    }
  });
}
`;

const report: {
  passed: boolean;
  unverified: string[];
  checks: { name: string; atMs: number; detail: unknown }[];
  error?: string;
} = {
  passed: false,
  unverified: [
    "A real provider sign-in page. A fake Codex CLI makes the sign-in.",
    "The Gemini text for a sign-in in the user's own browser. Only an account add on a Windows computer uses it, so this check reads its translations only.",
  ],
  checks: [],
};

function pass(name: string, detail: unknown): void {
  process.stdout.write(`- ${name}\n`);
  report.checks.push({ name, atMs: Math.round(performance.now()), detail });
}

const unused = () => Effect.die(new Error("Not used by this check."));
const notUsed = (): never => {
  throw new Error("Not used by this check.");
};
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false | Promise<T | null>): Promise<T> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
writeFileSync(join(codexHome, "auth.json"), JSON.stringify({ email: OWN_LOGIN }));
const accountStore = new ProviderAccountStore(join(userData, "provider-accounts.json"), accountsRoot);
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
await runCauseEffect(accountStore.load());
await runCauseEffect(sidebar.initialize());
await runCauseEffect(team.initialize());
await runCauseEffect(team.configure("E2E Host", OWNER.username, OWNER.password));
const agents = new AgentService({
  store,
  mailbox,
  browser: agentBrowser,
  sidebarLayout: sidebar,
  providerAccounts: accountStore,
  preferredProvider: "codex",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
});
const localErrors: string[] = [];
agents.on("event", (event: AgentEvent) => {
  if (event.type === "error" && event.code === "codex_account_sign_in_failed") localErrors.push(event.message);
});
const accountsHost = new ProviderAccountsHost({
  service: agents,
  browser: { openPrivate: unused, privateTab: notUsed, close: unused },
});
const server = new TeamApiServer({
  store: team,
  agents,
  mailbox,
  browser: teamBrowser,
  sidebarLayout: sidebar,
  appVersion: HOST_VERSION,
  providerAccounts: accountsHost,
});
let port = 0;
let token = "";

async function call(path: string, body: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
      [TEAM_APP_VERSION_HEADER]: HOST_VERSION,
      ...teamCapabilityHeaders(TEAM_PROTOCOL_V10, teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10)),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const value = JSON.parse(await response.text());
  assert.ok(response.ok && isDynamicRecord(value), `${path} returned ${response.status}: ${JSON.stringify(value)}`);
  return value;
}

const rows = () => agents.getStatus().providers?.find((row) => row.id === "codex")?.accounts ?? [];
const row = (id: string) => rows().find((account) => account.id === id);

async function endedSignIn(path: string, body: unknown): Promise<string | null> {
  const result = await waitFor("the sign-in to end", async () => {
    const status = await call(path, body);
    return isDynamicRecord(status.result) ? status.result : null;
  });
  return typeof result.error === "string" ? result.error : null;
}

async function signInOnHostPage(login: string, accountId: string | null = null): Promise<string | null> {
  await writeFile(nextLogin, login);
  await call(PROVIDER_ACCOUNTS_ROUTES.signInStart, { provider: "codex", accountId });
  return endedSignIn(PROVIDER_ACCOUNTS_ROUTES.signInStatus, { provider: "codex" });
}

async function startCode(login: string): Promise<string> {
  await writeFile(nextLogin, login);
  const started = await call(PROVIDER_ACCOUNT_CODE_ROUTES.start, { provider: "codex", accountId: null });
  assert.ok(typeof started.accountId === "string");
  assert.ok(isDynamicRecord(started.start) && started.start.kind === "code", JSON.stringify(started));
  return started.accountId;
}

async function signInWithCode(login: string): Promise<string | null> {
  const accountId = await startCode(login);
  await writeFile(approved, "");
  const error = await endedSignIn(PROVIDER_ACCOUNT_CODE_ROUTES.status, { provider: "codex", accountId });
  await rm(approved);
  return error;
}

async function signInOnThisComputer(login: string): Promise<string | null> {
  await writeFile(nextLogin, login);
  const before = localErrors.length;
  await runCauseEffect(agents.connectProviderAccount("codex", null, async () => undefined));
  return waitFor("the local sign-in error", () => localErrors[before]);
}

async function send(agentId: string, text: string) {
  const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId);
  return deliveryId;
}

const clockNow = Date.now;
let clockSkewMs = 0;
Date.now = () => clockNow() + clockSkewMs;

async function checkAccountsLater(): Promise<void> {
  clockSkewMs += 6 * 60_000;
  await runCauseEffect(agents.restartProvider("codex"));
}

const needsSignIn = (account: string) =>
  sourceText("error.provider.accountNeedsSignIn", { provider: "ChatGPT", account });
const alreadyConnected = sourceText("error.provider.accountAlreadyAdded", { provider: "ChatGPT" });

try {
  await runCauseEffect(agents.initialize());
  port = await Effect.runPromise(server.start());
  const session = await call(TEAM_API_ROUTES.auth.login, OWNER);
  assert.ok(typeof session.sessionToken === "string");
  token = session.sessionToken;

  assert.equal(await signInOnHostPage(EXPIRED_LOGIN), null);
  const expired = accountStore.list("codex")[0];
  assert.ok(expired);
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Work",
      description: "Work",
      avatarSeed: "work",
      avatarHue: null,
      initialMessage: "Hi.",
    }),
  );
  await runCauseEffect(store.updateAgent({ agentId: agent.id, providerAccountId: expired.id }));
  await waitFor("the first turn", () =>
    agents.listQueue(agent.id).deliveries.every(({ status }) => !["queued", "starting", "running"].includes(status)),
  );

  const unchanged = async (label: string) => {
    assert.deepEqual(
      rows().map((account) => account.id),
      ["default", expired.id],
      `${label}: the list changed`,
    );
    assert.deepEqual(
      await readdir(dirname(accountStore.home(expired))),
      [expired.id],
      `${label}: a sign-in folder stays`,
    );
    assert.equal(store.get(agent.id)?.providerAccountId, expired.id, `${label}: the agent lost its account`);
  };

  assert.equal(await signInOnHostPage(EXPIRED_LOGIN), alreadyConnected);
  await unchanged("connected");
  pass("An add with the login of a connected account keeps its text", alreadyConnected);

  assert.equal(await signInOnHostPage(OWN_LOGIN), alreadyConnected);
  await unchanged("own");
  pass("An add with the login of the first account keeps its text", alreadyConnected);

  await writeFile(join(accountStore.home(expired), "expired"), "");
  await runCauseEffect(agents.restartProvider("codex"));
  await send(agent.id, "Work with an ended sign-in.");
  await waitFor("the account to need a sign-in", () => row(expired.id)?.state === "signed-out");
  pass("A turn finds that the sign-in ended, and the row keeps its email", row(expired.id));
  assert.equal(row(expired.id)?.email, EXPIRED_LOGIN);

  for (const [surface, add] of [
    ["a page on the server (joined desktop, web client)", signInOnHostPage],
    ["a code (web client, phone)", signInWithCode],
    ["this computer", signInOnThisComputer],
  ] as const) {
    const error = await add(EXPIRED_LOGIN);
    assert.equal(error, needsSignIn("#2"), surface);
    await unchanged(surface);
    assert.equal(row(expired.id)?.state, "signed-out");
    pass(`An add from ${surface} names the row that needs a sign-in`, error);
  }

  await runCauseEffect(agents.renameProviderAccount("codex", expired.id, "Work"));
  assert.equal(await signInOnHostPage(EXPIRED_LOGIN), needsSignIn("Work"));
  await runCauseEffect(agents.renameProviderAccount("codex", expired.id, EXPIRED_LOGIN));
  assert.equal(await signInOnHostPage(EXPIRED_LOGIN), needsSignIn("#2"));
  await runCauseEffect(agents.renameProviderAccount("codex", expired.id, "Work"));
  pass("The text uses the account name, but not a name that is an email address", needsSignIn("Work"));

  const canceled = await startCode(EXPIRED_LOGIN);
  await call(PROVIDER_ACCOUNT_CODE_ROUTES.cancel, { provider: "codex", accountId: canceled });
  await waitFor("the canceled account to go", () => !row(canceled));
  await unchanged("cancel");
  pass("A canceled add leaves the list as it was", rows().length);

  assert.equal(await signInOnHostPage(OTHER_LOGIN), null);
  assert.equal(rows().length, 3);
  pass("An add with a different login works", rows());

  const other = rows().at(-1);
  const otherAccount = accountStore.list("codex").find((account) => account.id === other?.id);
  assert.ok(other && otherAccount);
  assert.equal(await signInOnHostPage(EXPIRED_LOGIN, other.id), needsSignIn("Work"));
  assert.equal(row(other.id)?.email, OTHER_LOGIN);
  pass("Sign in again on one row does not take the login of another row", row(other.id));

  await writeFile(join(accountStore.home(otherAccount), "auth.json"), JSON.stringify({ email: EXPIRED_LOGIN }));
  await checkAccountsLater();
  await waitFor("the second row with the same login", () => row(other.id)?.email === EXPIRED_LOGIN);
  await writeFile(join(accountStore.home(otherAccount), "expired"), "");
  await checkAccountsLater();
  await waitFor("both rows to need a sign-in", () =>
    [expired.id, other.id].every((id) => row(id)?.state === "signed-out" && row(id)?.email === EXPIRED_LOGIN),
  );
  const twins = rows();

  assert.equal(await signInOnHostPage(EXPIRED_LOGIN, expired.id), null);
  pass("Sign in again works when a second row with the same login also needs a sign-in", twins);
  assert.equal(await signInOnHostPage(EXPIRED_LOGIN, other.id), alreadyConnected);
  assert.deepEqual(
    { ...row(expired.id) },
    { ...row(expired.id), id: expired.id, label: "Work", email: EXPIRED_LOGIN, state: "connected" },
  );
  assert.equal(store.get(agent.id)?.providerAccountId, expired.id);
  const delivery = await send(agent.id, "Work again.");
  await waitFor("a turn on the renewed account", () => mailbox.getDelivery(delivery)?.delivery.status === "completed");
  pass("Sign in again connects the same row, and its agent works on it", row(expired.id));

  const languages: Record<string, string> = {};
  for (const locale of TRANSLATED_LOCALES) {
    const { messages: desktop } = await import(`../packages/i18n/src/messages/${locale}/provider.ts`);
    const { messages: phone } = await import(`../packages/i18n/src/messages/${locale}/mobile/server.ts`);
    const action = desktop["provider.account.signInAgain"];
    assert.equal(
      phone["mobile.server.providers.accountSignInAgain"],
      action,
      `${locale}: the phone shows another label`,
    );
    for (const key of ["error.provider.accountNeedsSignIn", "error.provider.accountNeedsSignInFromBrowser"] as const) {
      const source = sourceText(key, { provider: "Gemini", account: "#2" });
      const text = localizeSourceText(source, locale);
      assert.ok(text.includes(action) && text.includes("#2") && text.includes("Gemini"), `${locale}: ${text}`);
      assert.ok(locale === "en" || text !== source, `${locale}: ${key} is not translated`);
      languages[`${locale} ${key}`] = text;
    }
  }
  pass("Each language names the button that the desktop, the web client and the phone show", languages);
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await Effect.runPromise(server.stop()).catch(() => undefined);
  await runCauseEffect(accountsHost.close()).catch(() => undefined);
  await runCauseEffect(agents.stop()).catch(() => undefined);
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
