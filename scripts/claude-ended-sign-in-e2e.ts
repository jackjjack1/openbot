import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chmod, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  DEFAULT_PROVIDER_ACCOUNT_ID,
  defaultProviderModel,
  TURN_FAILURE_NOTICE_ITEM_TYPE,
} from "@openbot/contracts/ipc";
import { CLAUDE_API_KEY_ACCOUNT_ID } from "@openbot/contracts/team-protocol/claude-api-key-v1";
import { sourceText } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-ended-sign-in-e2e");
const KEY = "sk-ant-e2e-ended-sign-in-6b20";
const MODEL = defaultProviderModel("claude");
const EXPIRED = sourceText("error.provider.signInExpired", { provider: "Claude" });
const root = await mkdtemp(join(tmpdir(), "openbot-claude-ended-sign-in-"));
const home = join(root, "home");
const claudeHome = join(root, "own-sign-in");
const startLog = join(root, "claude-starts.jsonl");
const executable = join(root, "claude");
const refusalFile = join(root, "refusal");
const sessionLog = join(root, "claude-sessions.log");
for (const name of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name];
process.env.HOME = home;
process.env.CLAUDE_CONFIG_DIR = claudeHome;
process.env.OPENBOT_CLAUDE_PATH = executable;
mkdirSync(home, { recursive: true });
mkdirSync(claudeHome, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ProviderAccountStore } = await import("../src/backend/agent/provider-account-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { NO_PROVIDER_CREDENTIALS } = await import("../src/backend/provider-drivers");

const FAKE_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
const NL = String.fromCharCode(10);
if (args.includes("--version")) { process.stdout.write("2.1.354 (Claude Code)" + NL); process.exit(0); }
const folder = process.env.CLAUDE_CONFIG_DIR;
const key = process.env.ANTHROPIC_API_KEY;
const settingsPath = join(folder, ".claude.json");
const credentialsPath = join(folder, ".credentials.json");
const readJson = (path) => { try { return JSON.parse(fs.readFileSync(path, "utf8")); } catch { return {}; } };
const command = args.join(" ");
if (command === "auth logout") {
  const { oauthAccount, ...settings } = readJson(settingsPath);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(settings));
  fs.rmSync(credentialsPath, { force: true });
  process.exit(0);
}
if (command.startsWith("auth login")) {
  const credentials = readJson(credentialsPath);
  credentials.claudeAiOauth = { ...credentials.claudeAiOauth, accessToken: "rt-login", refreshToken: "rt-login" };
  fs.writeFileSync(credentialsPath, JSON.stringify(credentials));
  process.exit(0);
}
const plan = Boolean(readJson(credentialsPath).claudeAiOauth?.refreshToken);
if (command === "auth status --json") {
  process.stdout.write(JSON.stringify(key
    ? { loggedIn: true, authMethod: "api_key", apiProvider: "firstParty", apiKeySource: "ANTHROPIC_API_KEY" }
    : [process.env, readJson(join(folder, "settings.json")).env ?? {}].some((env) => env.CLAUDE_CODE_OAUTH_TOKEN || env.ANTHROPIC_AUTH_TOKEN)
      ? { loggedIn: true, authMethod: "oauth_token", apiProvider: "firstParty" }
    : plan
      ? { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "owner@example.invalid", subscriptionType: "max" }
      : { loggedIn: false, authMethod: "none", apiProvider: "firstParty" }));
  process.exit(0);
}
fs.appendFileSync(${JSON.stringify(sessionLog)}, "session" + NL);
const write = (message) => process.stdout.write(JSON.stringify(message) + NL);
const option = (name) => { const index = args.indexOf(name); return index < 0 ? null : args[index + 1]; };
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const models = [{ value: ${JSON.stringify(MODEL)}, resolvedModel: ${JSON.stringify(MODEL)}, displayName: "Claude", description: "" }];
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf(NL);
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf(NL);
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request")
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: { models, commands: [], agents: [] } } });
    else if (message.type === "user") {
      fs.appendFileSync(${JSON.stringify(startLog)}, JSON.stringify({ text: JSON.stringify(message.message), key: key === undefined ? "absent" : key === ${JSON.stringify(KEY)} ? "saved" : "other" }) + NL);
      const local = JSON.stringify(message.message).includes("LOCAL-COMMAND");
      const refusal = local ? null : (() => { try { return fs.readFileSync(${JSON.stringify(refusalFile)}, "utf8"); } catch { return null; } })();
      if (refusal !== null) {
        write({ type: "assistant", error: "authentication_failed", parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID(),
          message: { id: randomUUID(), type: "message", role: "assistant", model: "<synthetic>", content: [{ type: "text", text: refusal }],
            stop_reason: "stop_sequence", stop_sequence: "", usage: { input_tokens: 0, output_tokens: 0 } } });
        write({ type: "result", subtype: "success", is_error: true, result: refusal, session_id: sessionId, uuid: randomUUID(),
          duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
        continue;
      }
      if (!local) write({ type: "assistant", parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID(),
        message: { id: randomUUID(), type: "message", role: "assistant", model: ${JSON.stringify(MODEL)}, content: [{ type: "text", text: "Done." }],
          stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      write({ type: "result", subtype: "success", is_error: false, result: "Done.", session_id: sessionId, uuid: randomUUID(),
        duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
    }
  }
});
process.stdin.on("end", () => process.exit(0));
`;

interface TurnLog {
  readonly text: string;
  readonly key: "absent" | "saved" | "other";
}

const report: { checks: { name: string; passed: boolean; detail?: unknown }[]; passed: boolean; error?: string } = {
  checks: [],
  passed: false,
};

function pass(name: string, condition: boolean, detail?: unknown) {
  report.checks.push({ name, passed: condition, detail });
  assert.ok(condition, `${name}: ${JSON.stringify(detail)}`);
}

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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function turnsWith(text: string): TurnLog[] {
  let log = "";
  try {
    log = readFileSync(startLog, "utf8");
  } catch {
    return [];
  }
  return completeLines(log)
    .filter(Boolean)
    .map((line): TurnLog => JSON.parse(line))
    .filter((turn) => turn.text.includes(text));
}

function writeSignIn(refreshToken: string) {
  writeFileSync(
    join(claudeHome, ".claude.json"),
    JSON.stringify({ oauthAccount: { emailAddress: "owner@example.invalid", organizationUuid: "org-owner" } }),
  );
  writeFileSync(
    join(claudeHome, ".credentials.json"),
    JSON.stringify({
      claudeAiOauth: { accessToken: refreshToken, refreshToken, expiresAt: 0, subscriptionType: "max" },
    }),
  );
}

async function openService(name: string, startKey: string | null, startVariables: Record<string, string> = {}) {
  const userData = join(root, name);
  let key = startKey;
  let variables = startVariables;
  const accounts = new ProviderAccountStore(
    join(userData, "openbot-provider-accounts-v1.json"),
    join(userData, "provider-accounts"),
  );
  await runCauseEffect(accounts.load());
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const agents = new AgentService({
    store,
    mailbox,
    browser,
    providerAccounts: accounts,
    credentials: {
      ...NO_PROVIDER_CREDENTIALS,
      apiKey: (provider) => (provider === "claude" ? key : null),
      providerEnvironment: (provider) => (provider === "claude" ? variables : {}),
    },
    preferredProvider: "claude",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
  });
  const claude = () => agents.getStatus().providers?.find((row) => row.id === "claude");
  const account = (id: string) => claude()?.accounts?.find((row) => row.id === id);
  const send = async (agentId: string, text: string) => {
    const receipt = await runCauseEffect(agents.sendMessage({ agentId, text }));
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, `No delivery for "${text}".`);
    const delivery = await waitFor(`"${text}" to end`, () => {
      const current = mailbox.getDelivery(deliveryId)?.delivery;
      return current && (current.status === "completed" || current.status === "failed") ? current : null;
    });
    return { status: delivery.status, error: delivery.error ?? null, turns: turnsWith(text) };
  };
  const lastNotice = async (agentId: string) =>
    (await runCauseEffect(agents.readConversation(agentId))).messages.findLast(
      (message) => message.itemType === TURN_FAILURE_NOTICE_ITEM_TYPE,
    )?.text;
  const create = async (agentName: string, firstMessage: string) => {
    const agent = await runCauseEffect(
      agents.createAgent({
        name: agentName,
        description: agentName,
        avatarSeed: agentName.toLowerCase(),
        avatarHue: null,
        initialMessage: firstMessage,
        provider: "claude",
        model: MODEL,
      }),
    );
    await waitFor(`the first turn of ${agentName}`, () => turnsWith(firstMessage).length > 0);
    await waitFor(`${agentName} to be idle`, () =>
      agents
        .listQueue(agent.id)
        .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status)),
    );
    return agent.id;
  };
  return {
    agents,
    store,
    claude,
    account,
    send,
    lastNotice,
    create,
    saveKey: (value: string) =>
      runCauseEffect(
        agents.changeProviderCredential("claude", () =>
          Effect.sync(() => {
            key = value;
          }),
        ),
      ),
    starts: () => completeLines(readFileSync(sessionLog, "utf8")).filter(Boolean).length,
    saveVariables: (value: Record<string, string>) => {
      variables = value;
      return runCauseEffect(agents.providerSpawnSettingsChanged("claude"));
    },
    close: async () => {
      await runCauseEffect(agents.stop()).catch(() => {});
      database.close();
    },
  };
}

async function endedPlan() {
  writeSignIn("rt-plan");
  const service = await openService("ended-plan", KEY);
  try {
    await runCauseEffect(service.agents.initialize());
    const own = await service.create("Own", "OWN-FIRST");
    const onKey = await service.create("Keyed", "KEYED-FIRST");
    await waitFor(
      "the API key account to connect",
      () => service.account(CLAUDE_API_KEY_ACCOUNT_ID)?.state === "connected",
    );
    await runCauseEffect(
      service.agents.updateAgent({
        agentId: onKey,
        providerAccountId: CLAUDE_API_KEY_ACCOUNT_ID,
        provider: "claude",
        model: MODEL,
      }),
    );
    const planTurn = await service.send(own, "OWN-ON-PLAN");
    pass(
      "With a plan sign-in, the default account runs without the saved key",
      planTurn.status === "completed" &&
        planTurn.turns.length > 0 &&
        planTurn.turns.every((turn) => turn.key === "absent"),
      planTurn,
    );

    writeSignIn("");
    await runCauseEffect(service.agents.restartProvider("claude"));
    await waitFor(
      "the default account to be signed out and the API key account to stay connected",
      () =>
        service.claude()?.state === "available" &&
        service.account(DEFAULT_PROVIDER_ACCOUNT_ID)?.state === "signed-out" &&
        service.account(CLAUDE_API_KEY_ACCOUNT_ID)?.state === "connected",
    );
    pass(
      "After the plan sign-in ended, the default account is signed out and does not use the key",
      service.account(DEFAULT_PROVIDER_ACCOUNT_ID)?.usesApiKey === undefined,
      service.claude()?.accounts?.map(({ id, state, usesApiKey }) => ({ id, state, usesApiKey })),
    );
    const stopped = await service.send(own, "OWN-AFTER-END");
    pass(
      "The agent on the default account stops and names the expired sign-in",
      stopped.status === "failed" && stopped.turns.length === 0 && stopped.error === EXPIRED,
      stopped,
    );
    const keyed = await service.send(onKey, "KEYED-AFTER-END");
    pass(
      "The agent on the API key account keeps working on the key",
      keyed.status === "completed" && keyed.turns.length > 0 && keyed.turns.every((turn) => turn.key === "saved"),
      keyed,
    );

    await runCauseEffect(service.agents.signOutProvider("claude"));
    await waitFor(
      "the default account to use the key after Disconnect",
      () => service.account(DEFAULT_PROVIDER_ACCOUNT_ID)?.usesApiKey === true,
    );
    const back = await service.send(own, "OWN-AFTER-DISCONNECT");
    pass(
      "After Disconnect, the agent on the default account uses the key",
      back.status === "completed" && back.turns.length > 0 && back.turns.every((turn) => turn.key === "saved"),
      back,
    );
  } finally {
    await service.close();
  }
}

async function firstKeyAfterEndedPlan() {
  writeSignIn("");
  const service = await openService("first-key", null);
  try {
    await runCauseEffect(service.agents.initialize());
    pass("With an ended plan and no key, Claude asks for a sign-in", service.claude()?.state === "sign-in-required", {
      state: service.claude()?.state,
    });
    await service.saveKey(KEY);
    await waitFor("Claude to be available on the first saved key", () => service.claude()?.state === "available");
    await service.create("Fresh", "FRESH-FIRST");
    const turns = turnsWith("FRESH-FIRST");
    pass(
      "The first key that a user saves after an ended plan works for a new agent",
      turns.length > 0 && turns.every((turn) => turn.key === "saved"),
      turns,
    );
  } finally {
    await service.close();
  }
}

async function firstKeyAfterTerminalSignIn() {
  writeSignIn("");
  const service = await openService("terminal-sign-in", null);
  try {
    await runCauseEffect(service.agents.initialize());
    writeSignIn("rt-terminal");
    pass(
      "OpenBot still shows the old signed-out state after a sign-in in a terminal",
      service.claude()?.state === "sign-in-required",
      { state: service.claude()?.state },
    );
    await service.saveKey(KEY);
    await waitFor("Claude to be available after the key save", () => service.claude()?.state === "available");
    pass(
      "A first key keeps a plan sign-in that was made in a terminal",
      readFileSync(join(claudeHome, ".credentials.json"), "utf8").includes("rt-terminal") &&
        service.account(DEFAULT_PROVIDER_ACCOUNT_ID)?.state === "connected" &&
        service.account(DEFAULT_PROVIDER_ACCOUNT_ID)?.usesApiKey === undefined,
      service.claude()?.accounts?.map(({ id, state, usesApiKey }) => ({ id, state, usesApiKey })),
    );
    await service.create("Terminal", "TERMINAL-FIRST");
    const turns = turnsWith("TERMINAL-FIRST");
    pass(
      "The default account then runs on the plan, not on the key",
      turns.length > 0 && turns.every((turn) => turn.key === "absent"),
      turns,
    );
  } finally {
    await service.close();
  }
}

const TOKEN_REFUSED = "Failed to authenticate. API Error: 401 OAuth access token is invalid.";
const KEY_REFUSED = "Invalid API key · Fix external API key";

type Service = Awaited<ReturnType<typeof openService>>;

const ownRow = (service: Service) => {
  const row = service.account(DEFAULT_PROVIDER_ACCOUNT_ID);
  return { state: row?.state, message: row?.message };
};

const showsRefusal = (service: Service, reason: string) => {
  const row = ownRow(service);
  return service.claude()?.state === "available" && row.state === "error" && row.message === reason;
};

async function restart(service: Service) {
  const starts = service.starts();
  await runCauseEffect(service.agents.restartProvider("claude"));
  await waitFor("Claude to start again", () => service.starts() > starts && service.claude()?.state === "available");
}

async function refusedPlan() {
  writeSignIn("rt-refused");
  const service = await openService("refused-plan", null);
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create("Refused", "REFUSED-FIRST");
    pass("Before a refusal, the default account is connected", ownRow(service).state === "connected", ownRow(service));

    writeFileSync(refusalFile, TOKEN_REFUSED);
    const refused = await service.send(agent, "REFUSED-PLAN");
    pass(
      "A refused plan sign-in marks the default account and gives the reason",
      refused.status === "failed" && showsRefusal(service, EXPIRED),
      { refused, row: ownRow(service) },
    );
    await restart(service);
    pass(
      "A restart with the same sign-in keeps the mark, also when Claude Code says that it is signed in",
      showsRefusal(service, EXPIRED),
      ownRow(service),
    );
    const again = await service.send(agent, "REFUSED-AGAIN");
    pass("The agent still tries the next message", again.turns.length > 0 && again.error === EXPIRED, again);

    const local = await service.send(agent, "LOCAL-COMMAND");
    pass(
      "A command that Claude Code answers itself keeps the mark",
      local.status === "completed" && showsRefusal(service, EXPIRED),
      { local, row: ownRow(service) },
    );
    await rm(refusalFile);
    const works = await service.send(agent, "REFUSED-WORKS");
    pass(
      "A turn that works makes the default account connected again",
      works.status === "completed" && ownRow(service).state === "connected",
      { works, row: ownRow(service) },
    );

    writeFileSync(refusalFile, TOKEN_REFUSED);
    await service.send(agent, "REFUSED-LOGIN");
    assert.ok(showsRefusal(service, EXPIRED));
    await runCauseEffect(service.agents.connectProvider("claude", async () => {}));
    await waitFor("the new sign-in to end the mark", () => ownRow(service).state === "connected");
    pass(
      "Sign in again ends the mark, also for the same account",
      readFileSync(join(claudeHome, ".credentials.json"), "utf8").includes("rt-login"),
      ownRow(service),
    );

    await service.send(agent, "REFUSED-LOGOUT");
    assert.ok(showsRefusal(service, EXPIRED));
    writeSignIn("");
    await runCauseEffect(service.agents.restartProvider("claude"));
    await waitFor("Claude to ask for a sign-in", () => service.claude()?.state === "sign-in-required");
    writeSignIn("rt-new");
    await runCauseEffect(service.agents.restartProvider("claude")).catch(() => {});
    await waitFor("Claude to be available after a new sign-in", () => service.claude()?.state === "available");
    pass(
      "After a sign-out and a new sign-in, the default account has no old mark",
      ownRow(service).state === "connected",
      ownRow(service),
    );

    await service.send(agent, "REFUSED-KEY");
    assert.ok(showsRefusal(service, EXPIRED));
    const starts = service.starts();
    await service.saveKey(KEY);
    await waitFor(
      "Claude to start with the key",
      () => service.starts() > starts && service.claude()?.state === "available",
    );
    pass("A saved key for another account keeps the mark", showsRefusal(service, EXPIRED), ownRow(service));
  } finally {
    await rm(refusalFile, { force: true });
    await service.close();
  }
}

function claudeFolderPathsInTheChat() {
  for (const path of ["~/.claude", "/home/ana/claude", "/Volumes/Work/claude", "C:\\Users\\ana\\.claude"])
    for (const key of ["error.provider.claudeFolderUnavailable", "error.provider.claudeFolderReadOnly"] as const) {
      const shown = userErrorMessage(sourceText(key, { path }), "no reason");
      pass(`The chat shows the full text of ${key} for ${path}`, shown === sourceText(key, { path }), shown);
    }
  const raw = userErrorMessage("Claude failed at C:\\Users\\ana\\.claude", "no reason");
  pass("The chat still hides other text with a path", raw === "no reason", raw);
}

async function brokenClaudeFolder() {
  writeSignIn("rt-folder");
  const service = await openService("broken-folder", null);
  const away = `${claudeHome}-away`;
  const path = { path: claudeHome };
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create("Folder", "FOLDER-FIRST");
    for (const [variant, refusal] of [
      ["TOKEN", TOKEN_REFUSED],
      ["NOT-LOGGED-IN", "Not logged in · Please run /login"],
    ] as const) {
      await rename(claudeHome, away);
      await symlink(join(root, "drive-not-connected"), claudeHome);
      writeFileSync(refusalFile, refusal);
      const unavailable = await service.send(agent, `FOLDER-UNAVAILABLE-${variant}`);
      const reason = sourceText("error.provider.claudeFolderUnavailable", path);
      pass(
        `A Claude folder on a drive that is not connected is named in the chat and in the account (${variant})`,
        unavailable.status === "failed" &&
          unavailable.error === reason &&
          (await service.lastNotice(agent)) === reason &&
          showsRefusal(service, reason),
        { unavailable, notice: await service.lastNotice(agent), row: ownRow(service) },
      );
      await rm(claudeHome);
      await rename(away, claudeHome);
    }

    writeFileSync(refusalFile, TOKEN_REFUSED);
    await chmod(claudeHome, 0o555);
    const readOnly = await service.send(agent, "FOLDER-READ-ONLY");
    await chmod(claudeHome, 0o755);
    const readOnlyReason = sourceText("error.provider.claudeFolderReadOnly", path);
    pass(
      "A read-only Claude folder is named in the chat and in the account",
      readOnly.error === readOnlyReason &&
        (await service.lastNotice(agent)) === readOnlyReason &&
        showsRefusal(service, readOnlyReason),
      { readOnly, notice: await service.lastNotice(agent), row: ownRow(service) },
    );

    const refused = await service.send(agent, "FOLDER-WORKS-REFUSED");
    pass(
      "With a folder that works, a refused sign-in gives the sign-in reason again",
      refused.error === EXPIRED && showsRefusal(service, EXPIRED),
      { refused, row: ownRow(service) },
    );
    await rm(refusalFile);
    const works = await service.send(agent, "FOLDER-WORKS");
    pass(
      "A turn that works ends the mark of the folder",
      works.status === "completed" && ownRow(service).state === "connected",
      { works, row: ownRow(service) },
    );
  } finally {
    await rm(refusalFile, { force: true });
    await service.close();
  }
}

async function refusedSavedKey() {
  await rm(claudeHome, { recursive: true, force: true });
  mkdirSync(claudeHome, { recursive: true });
  const service = await openService("refused-saved-key", KEY);
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create("Saved", "SAVED-KEY-FIRST");
    writeFileSync(refusalFile, KEY_REFUSED);
    await service.send(agent, "SAVED-KEY-REFUSED");
    pass(
      "A refused saved key marks the default account that runs on it",
      showsRefusal(service, sourceText("error.provider.accountKeySignedOut", { provider: "Claude" })),
      ownRow(service),
    );
    await service.saveKey(`${KEY}-new`);
    await waitFor("Claude to be available on the new key", () => service.claude()?.state === "available");
    pass("A new key ends the mark", ownRow(service).state === "connected", ownRow(service));
  } finally {
    await rm(refusalFile, { force: true });
    await service.close();
  }
}

async function refusedCredential(
  name: string,
  variable: string,
  refusal: string,
  reason: "error.provider.claudeEnvTokenRefused" | "error.provider.claudeExternalApiKeyRefused",
) {
  process.env[variable] = "e2e-host-credential";
  const service = await openService(name, null);
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create(name, `${name}-FIRST`);
    writeFileSync(refusalFile, refusal);
    await service.send(agent, `${name}-REFUSED`);
    pass(`A refused ${variable} of the host is named`, showsRefusal(service, sourceText(reason)), ownRow(service));
    await rm(refusalFile);
    await service.send(agent, `${name}-WORKS`);
    pass(`A turn that works ends the mark of ${variable}`, ownRow(service).state === "connected", ownRow(service));
  } finally {
    delete process.env[variable];
    await rm(refusalFile, { force: true });
    await service.close();
  }
}

async function refusedTokenSetting() {
  writeSignIn("rt-setting");
  const service = await openService("token-setting", null, { CLAUDE_CODE_OAUTH_TOKEN: "e2e-setting-token" });
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create("Setting", "SETTING-FIRST");
    writeFileSync(refusalFile, TOKEN_REFUSED);
    await service.send(agent, "SETTING-REFUSED");
    const reason = sourceText("error.provider.claudeEnvTokenRefusedSetting");
    pass("A refused token of the Environment section is named", showsRefusal(service, reason), ownRow(service));
    const starts = service.starts();
    await runCauseEffect(service.agents.connectProvider("claude", async () => {}));
    await waitFor(
      "the sign-in to end",
      () => service.starts() > starts && service.claude()?.connectionState !== "connecting",
    );
    pass(
      "A new sign-in does not hide a refused token, because the token still runs",
      readFileSync(join(claudeHome, ".credentials.json"), "utf8").includes("rt-login") && showsRefusal(service, reason),
      ownRow(service),
    );
    await service.saveVariables({ CLAUDE_CODE_OAUTH_TOKEN: "e2e-setting-token", OTHER: "1" });
    pass("A change of another variable keeps the mark", showsRefusal(service, reason), ownRow(service));
    await service.saveVariables({});
    pass("Removal of the token ends the mark", ownRow(service).state === "connected", ownRow(service));
  } finally {
    await rm(refusalFile, { force: true });
    await service.close();
  }
}

async function refusedSettingsFile() {
  for (const [variable, named] of [
    ["CLAUDE_CODE_OAUTH_TOKEN", true],
    ["ANTHROPIC_AUTH_TOKEN", false],
  ] as const) {
    writeFileSync(join(claudeHome, "settings.json"), JSON.stringify({ env: { [variable]: "e2e-file-token" } }));
    const service = await openService(`settings-file-${variable}`, null);
    try {
      await runCauseEffect(service.agents.initialize());
      const agent = await service.create("File", `${variable}-FILE-FIRST`);
      writeFileSync(refusalFile, TOKEN_REFUSED);
      await service.send(agent, `${variable}-FILE-REFUSED`);
      pass(
        named
          ? "A refused token of the Claude Code settings is named"
          : "A refused ANTHROPIC_AUTH_TOKEN is not named as another token",
        named
          ? showsRefusal(service, sourceText("error.provider.claudeEnvTokenRefused"))
          : ownRow(service).state === "connected",
        ownRow(service),
      );
    } finally {
      await rm(join(claudeHome, "settings.json"), { force: true });
      await rm(refusalFile, { force: true });
      await service.close();
    }
  }
}

async function otherRefusals() {
  writeSignIn("rt-other");
  const service = await openService("other-refusals", null);
  try {
    await runCauseEffect(service.agents.initialize());
    const agent = await service.create("Other", "OTHER-FIRST");
    writeFileSync(refusalFile, "Failed to authenticate. API Error: 403 Request not allowed");
    const denied = await service.send(agent, "OTHER-DENIED");
    pass(
      "A 403 access refusal does not mark the default account",
      denied.status === "failed" && ownRow(service).state === "connected",
      { denied, row: ownRow(service) },
    );
  } finally {
    await rm(refusalFile, { force: true });
    await service.close();
  }
  process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
  const custom = await openService("custom-address", null);
  try {
    await runCauseEffect(custom.agents.initialize());
    const agent = await custom.create("Custom", "CUSTOM-FIRST");
    writeFileSync(refusalFile, TOKEN_REFUSED);
    const refused = await custom.send(agent, "CUSTOM-REFUSED");
    pass(
      "A refusal of a custom API address does not mark the default account",
      refused.status === "failed" && ownRow(custom).state === "connected",
      { refused, row: ownRow(custom) },
    );
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    await rm(refusalFile, { force: true });
    await custom.close();
  }
}

await writeFile(executable, FAKE_CLAUDE, { mode: 0o755 });
try {
  await endedPlan();
  await firstKeyAfterEndedPlan();
  await firstKeyAfterTerminalSignIn();
  await refusedPlan();
  claudeFolderPathsInTheChat();
  await brokenClaudeFolder();
  await refusedSavedKey();
  await refusedCredential(
    "host-token",
    "CLAUDE_CODE_OAUTH_TOKEN",
    TOKEN_REFUSED,
    "error.provider.claudeEnvTokenRefused",
  );
  await refusedCredential("host-key", "ANTHROPIC_API_KEY", KEY_REFUSED, "error.provider.claudeExternalApiKeyRefused");
  await refusedTokenSetting();
  await refusedSettingsFile();
  await otherRefusals();
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  for (const check of report.checks) process.stdout.write(`${check.passed ? "PASS" : "FAIL"} ${check.name}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
}
