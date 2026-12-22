import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, DEFAULT_PROVIDER_ACCOUNT_ID, defaultProviderModel } from "@openbot/contracts/ipc";
import { CLAUDE_API_KEY_ACCOUNT_ID } from "@openbot/contracts/team-protocol/claude-api-key-v1";
import { sourceText } from "@openbot/i18n/source";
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
const plan = Boolean(readJson(credentialsPath).claudeAiOauth?.refreshToken);
if (command === "auth status --json") {
  process.stdout.write(JSON.stringify(key
    ? { loggedIn: true, authMethod: "api_key", apiProvider: "firstParty", apiKeySource: "ANTHROPIC_API_KEY" }
    : plan
      ? { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "owner@example.invalid", subscriptionType: "max" }
      : { loggedIn: false, authMethod: "none", apiProvider: "firstParty" }));
  process.exit(0);
}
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

async function openService(name: string, startKey: string | null) {
  const userData = join(root, name);
  let key = startKey;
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
    credentials: { ...NO_PROVIDER_CREDENTIALS, apiKey: (provider) => (provider === "claude" ? key : null) },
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
    create,
    saveKey: (value: string) =>
      runCauseEffect(
        agents.changeProviderCredential("claude", () =>
          Effect.sync(() => {
            key = value;
          }),
        ),
      ),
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

await writeFile(executable, FAKE_CLAUDE, { mode: 0o755 });
try {
  await endedPlan();
  await firstKeyAfterEndedPlan();
  await firstKeyAfterTerminalSignIn();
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
