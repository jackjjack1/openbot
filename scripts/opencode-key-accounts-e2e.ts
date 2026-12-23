import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ProviderAccountStatus } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Cause, Effect, Exit } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { pickPoolAccount } from "../src/backend/agent/provider-account-pool";
import { ProviderAccountStore } from "../src/backend/agent/provider-account-store";
import { ProviderAccounts } from "../src/backend/agent/provider-accounts";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { BUILT_IN_PROVIDER_DRIVERS, NO_PROVIDER_CREDENTIALS } from "../src/backend/provider-drivers";
import { ProviderCredentialStore } from "../src/main/provider-credential-store";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-key-accounts-e2e");
const USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
const MODEL = "opencode-go/glm-5.3";
const GOOD_KEY = "sk-e2e-go-good-5d1c0a97";
const SECOND_KEY = "sk-e2e-go-second-77aa";
const BAD_KEY = "sk-e2e-go-refused-0b44";
const RESETS_AT = new Date(Date.now() + 3_600_000).toISOString();

interface Start {
  argv: string[];
  configKey: string | null;
  envKey: string | null;
  accountVariable: string | null;
}

const root = await mkdtemp(join(tmpdir(), "openbot-opencode-key-accounts-"));
const log = join(root, "starts.jsonl");
const executable = join(root, "opencode", "bin", "opencode");
const credentialPath = join(root, "profile", "provider-credentials.json");
process.env.XDG_DATA_HOME = join(root, "data");
process.env.XDG_CONFIG_HOME = join(root, "config");
process.env.OPENBOT_OPENCODE_PATH = executable;
for (const name of ["OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_AUTH_CONTENT", "OPENCODE_DB"])
  delete process.env[name];
for (const name of Object.keys(process.env)) if (name.endsWith("_API_KEY")) delete process.env[name];

const usedPercent = new Map([
  [GOOD_KEY, 97],
  [SECOND_KEY, 12],
]);
let serverError = false;
const usageRequests: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== USAGE_URL) return realFetch(input, init);
    const key = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /u, "") ?? "";
    usageRequests.push(key === GOOD_KEY ? "good" : key === SECOND_KEY ? "second" : key ? "other" : "none");
    if (serverError) return new Response(null, { status: 503 });
    const percent = usedPercent.get(key);
    if (percent === undefined) return Response.json({ error: "unauthorized" }, { status: 401 });
    const window = { percent, resetsAt: RESETS_AT };
    return Response.json({ usage: { rolling: window, weekly: window, monthly: window } });
  },
  { preconnect: realFetch.preconnect },
);

const cipher = {
  encrypt: (value: string) => Buffer.from([...Buffer.from(value, "utf8")].map((byte) => byte ^ 0x5a)),
  decrypt: (value: Buffer) => Buffer.from([...value].map((byte) => byte ^ 0x5a)).toString("utf8"),
};

const database = new OpenBotDatabase(join(root, "profile"));
const agents = new AgentStore(join(root, "profile"), join(root, "home"), database);
const errors: string[] = [];

function createRuntime(accounts: ProviderAccountStore, credentials: ProviderCredentialStore): ProviderRuntime {
  return new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "opencode"),
    conversation: new ConversationRuntime(
      agents,
      () => undefined,
      () => agents.list(),
    ),
    hooks: {
      bindClient: () => undefined,
      onProvidersReady: () => Effect.void,
      onProviderLost: () => undefined,
      onClientStopped: () => Effect.void,
      isStopping: () => false,
      isProviderBusy: () => false,
      isAgentBusy: () => false,
      isProviderAssigned: () => true,
      onAgentClientLost: () => Effect.void,
      sharedRoot: () => join(root, "shared"),
      onProviderResumed: () => undefined,
      onProviderActivated: () => Effect.void,
      captureConfigRevision: () => 0,
    },
    emit: () => undefined,
    emitError: (_code, error) => errors.push(error instanceof Error ? error.message : String(error)),
    requestTimeoutMs: 5_000,
    preferredProvider: "opencode",
    clientFactory: null,
    bundledExecutables: { opencode: executable },
    credentials: {
      ...NO_PROVIDER_CREDENTIALS,
      accountKeys: {
        get: (provider, accountId) => credentials.accountKey(provider, accountId),
        set: (provider, accountId, key) => credentials.setAccountKey(provider, accountId, key),
      },
    },
    accounts,
    redactMcp: (text) => text,
  });
}

const rows = (runtime: ProviderRuntime): ProviderAccountStatus[] | undefined =>
  runtime.status().providers?.find((row) => row.id === "opencode")?.accounts;

async function stop(runtime: ProviderRuntime): Promise<void> {
  for (const client of await runCauseEffect(runtime.dispose())) await runCauseEffect(client.stop());
}

async function failureOf(effect: Effect.Effect<unknown, { readonly cause: unknown }>): Promise<string | null> {
  const exit = await Effect.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) return null;
  const error = Cause.squash(exit.cause);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return cause instanceof Error ? cause.message : String(cause);
}

async function rowState(runtime: ProviderRuntime, accountId: string, state: string): Promise<ProviderAccountStatus> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const row = rows(runtime)?.find((candidate) => candidate.id === accountId);
    if (row?.state === state) return row;
    assert.ok(Date.now() < deadline, `the account did not get the state ${state}: ${JSON.stringify(row)}`);
    await new Promise((later) => setImmediate(later));
  }
}

const starts = () => readJsonl<Start>(log);
const acpStarts = async (from = 0) => (await starts()).slice(from).filter((entry) => entry.argv[0] === "acp");

interface PoolMember {
  accountId: string;
  usedPercent: number | null;
}

interface Report {
  result?: "pass" | "fail";
  error?: string;
  refusedKey?: { error: string | null; accounts: number; processes: number };
  unreachable?: { error: string | null; accounts: number };
  accepted?: { state: string; accountStarts: Start[]; ownStarts: Start[] };
  storage?: { keyInCredentialFile: boolean; keyInAccountList: boolean; entry: string[] };
  pool?: { members: PoolMember[] };
  secondAccount?: { members: PoolMember[] };
  limitHit?: { from: string; to: string | null };
  refusalScope?: { opencode: boolean; cursor: boolean };
  browserSignIn?: { add: string | null; reconnect: string | null; opened: string[] };
  restart?: { state: string; members: string[] };
  revoked?: { state: string; members: string[] };
  removed?: { accounts: number; key: string | null; rows: string[] | undefined };
  usageRequests?: string[];
  errors?: string[];
}

function members(runtime: ProviderRuntime): PoolMember[] {
  return runtime.poolMembers("opencode", MODEL).map((member) => ({
    accountId: member.accountId,
    usedPercent: member.reading?.primary?.usedPercent ?? null,
  }));
}

const report: Report = {};
let runtime: ProviderRuntime | undefined;
try {
  await mkdir(join(root, "profile"), { recursive: true });
  await mkdir(join(root, "data", "opencode"), { recursive: true });
  await installFakeAgent(executable, "opencode-key-accounts", { FAKE_LOG: log });
  const store = new ProviderAccountStore(join(root, "profile", "accounts.json"), join(root, "profile", "accounts"));
  await runCauseEffect(store.load());
  const credentials = new ProviderCredentialStore(credentialPath, cipher);
  assert.equal(await Effect.runPromise(credentials.load()), null);
  runtime = createRuntime(store, credentials);
  await runCauseEffect(runtime.ensureProvider("opencode"));
  assert.ok((await starts()).length > 0, "the fake OpenCode CLI did not run: stop before a real CLI gets a key");
  assert.equal(runtime.status().providers?.find((row) => row.id === "opencode")?.state, "available");
  assert.deepEqual(
    rows(runtime)?.map((row) => row.id),
    ["default"],
    "the own sign-in is the first account",
  );

  let seen = (await starts()).length;
  const refused = await failureOf(runtime.connectProviderAccountKey("opencode", null, BAD_KEY));
  report.refusedKey = {
    error: refused,
    accounts: store.list("opencode").length,
    processes: (await acpStarts(seen)).length,
  };
  assert.equal(refused, sourceText("error.provider.accountKeyRefused", { provider: "OpenCode" }));
  assert.equal(store.list("opencode").length, 0, "a refused key leaves no account");
  assert.equal(report.refusedKey.processes, 0, "a refused key starts no OpenCode process");

  serverError = true;
  const unreachable = await failureOf(runtime.connectProviderAccountKey("opencode", null, GOOD_KEY));
  serverError = false;
  report.unreachable = { error: unreachable, accounts: store.list("opencode").length };
  assert.equal(unreachable, sourceText("error.provider.accountKeyUnreachable", { provider: "OpenCode" }));
  assert.equal(store.list("opencode").length, 0);

  seen = (await starts()).length;
  await runCauseEffect(runtime.connectProviderAccountKey("opencode", null, GOOD_KEY));
  const [account] = store.list("opencode");
  assert.ok(account, "the account is saved");
  const added = await rowState(runtime, account.id, "connected");
  const accountStarts = (await acpStarts(seen)).filter((entry) => entry.configKey === GOOD_KEY);
  const ownStarts = (await acpStarts()).filter((entry) => entry.configKey !== GOOD_KEY);
  report.accepted = { state: added.state, accountStarts, ownStarts };
  assert.ok(accountStarts.length > 0, "the account check started an OpenCode process with the account key");
  for (const entry of accountStarts) {
    assert.equal(entry.envKey, null, "the account key does not go into OPENCODE_API_KEY");
    assert.equal(entry.accountVariable, null, "the account variable does not reach the OpenCode process");
  }
  assert.ok(ownStarts.length > 0);
  for (const entry of ownStarts) assert.equal(entry.configKey, null, "the own sign-in does not get the account key");

  const credentialFile = await readFile(credentialPath, "utf8");
  const accountFile = await readFile(join(root, "profile", "accounts.json"), "utf8");
  report.storage = {
    keyInCredentialFile: credentialFile.includes(GOOD_KEY),
    keyInAccountList: accountFile.includes(GOOD_KEY),
    entry: Object.keys(JSON.parse(credentialFile).credentials),
  };
  assert.deepEqual(report.storage, {
    keyInCredentialFile: false,
    keyInAccountList: false,
    entry: [`opencode:${account.id}`],
  });

  await runCauseEffect(runtime.setProviderAccountPool("opencode", true, []));
  const pool = members(runtime);
  report.pool = { members: pool };
  assert.deepEqual(
    pool.map((member) => member.accountId),
    ["default", account.id],
    "the key account joins the pool next to the own sign-in",
  );
  assert.equal(
    pool.find((member) => member.accountId === account.id)?.usedPercent,
    97,
    "the pool reads the Go usage of the account key",
  );

  await runCauseEffect(runtime.connectProviderAccountKey("opencode", null, SECOND_KEY));
  const second = store.list("opencode").find((candidate) => candidate.id !== account.id);
  assert.ok(second, "the second account is saved");
  await rowState(runtime, second.id, "connected");
  report.secondAccount = { members: members(runtime) };
  assert.deepEqual(
    report.secondAccount.members.filter((member) => member.accountId !== "default"),
    [
      { accountId: account.id, usedPercent: 97 },
      { accountId: second.id, usedPercent: 12 },
    ],
    "each key account has its own Go usage",
  );
  await runCauseEffect(runtime.setProviderAccountPool("opencode", true, ["default"]));
  report.limitHit = {
    from: account.id,
    to: pickPoolAccount(runtime.poolMembers("opencode", MODEL), account.id, Date.now() / 1000, true),
  };
  assert.equal(report.limitHit.to, second.id, "the pool moves off the key account at its Go limit");
  report.refusalScope = {
    opencode: ProviderAccounts.signInCoversAccount("opencode"),
    cursor: ProviderAccounts.signInCoversAccount("cursor"),
  };
  assert.deepEqual(
    report.refusalScope,
    { opencode: false, cursor: true },
    "a refused OpenCode model holds only that model, because an OpenCode key covers only its Go models",
  );
  await runCauseEffect(runtime.setProviderAccountPool("opencode", true, []));

  const needsKey = sourceText("error.provider.accountNeedsKey", { provider: "OpenCode" });
  const opened: string[] = [];
  const open = async (url: string) => void opened.push(url);
  report.browserSignIn = {
    add: await failureOf(runtime.connectProviderAccount("opencode", null, open)),
    reconnect: await failureOf(runtime.connectProviderAccount("opencode", account.id, open)),
    opened,
  };
  assert.deepEqual(report.browserSignIn, { add: needsKey, reconnect: needsKey, opened: [] });
  await stop(runtime);
  runtime = undefined;

  const restartedStore = new ProviderAccountStore(
    join(root, "profile", "accounts.json"),
    join(root, "profile", "accounts"),
  );
  await runCauseEffect(restartedStore.load());
  const restartedCredentials = new ProviderCredentialStore(credentialPath, cipher);
  assert.equal(await Effect.runPromise(restartedCredentials.load()), null);
  runtime = createRuntime(restartedStore, restartedCredentials);
  await runCauseEffect(runtime.ensureProvider("opencode"));
  const restarted = await rowState(runtime, account.id, "connected");
  await rowState(runtime, second.id, "connected");
  report.restart = { state: restarted.state, members: members(runtime).map((member) => member.accountId) };
  assert.deepEqual(report.restart.members, ["default", account.id, second.id], "the pool stays after a restart");

  usedPercent.delete(GOOD_KEY);
  await stop(runtime);
  runtime = createRuntime(restartedStore, restartedCredentials);
  await runCauseEffect(runtime.ensureProvider("opencode"));
  const signedOut = await rowState(runtime, account.id, "signed-out");
  await rowState(runtime, second.id, "connected");
  report.revoked = { state: signedOut.state, members: members(runtime).map((member) => member.accountId) };
  assert.deepEqual(report.revoked.members, ["default", second.id], "a refused key leaves the pool");

  await runCauseEffect(runtime.removeProviderAccount("opencode", account.id));
  report.removed = {
    accounts: restartedStore.list("opencode").length,
    key: restartedCredentials.accountKey("opencode", account.id),
    rows: rows(runtime)?.map((row) => row.id),
  };
  assert.deepEqual(report.removed, { accounts: 1, key: null, rows: ["default", second.id] });

  report.usageRequests = usageRequests;
  report.errors = errors;
  assert.ok(!usageRequests.includes("none"), "an account check never reads usage without its key");
  report.result = "pass";
} catch (error) {
  report.result = "fail";
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  report.usageRequests = usageRequests;
  report.errors = errors;
  process.exitCode = 1;
} finally {
  if (runtime) await stop(runtime).catch(() => undefined);
  database.close();
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${report.result === "pass" ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
