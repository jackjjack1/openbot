import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";
import { withStartModels } from "../src/backend/acp-client";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import type { AgentClient } from "../src/backend/agent-client";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { decodeModelListResponse } from "../src/backend/protocol";
import {
  BUILT_IN_PROVIDER_DRIVERS,
  NO_PROVIDER_CREDENTIALS,
  requireProviderDriver,
} from "../src/backend/provider-drivers";
import { installFakeAgent, stopClients, waitForProvider } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/antigravity-empty-models-e2e");

const LOAD_CODE_ASSIST = "failed to get load code assist response: ";
const POST = `${LOAD_CODE_ASSIST}Post "https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist": `;
const VERIFY = `${LOAD_CODE_ASSIST}PERMISSION_DENIED (code 403): Verify your account to continue.`;
const REFUSED = `${LOAD_CODE_ASSIST}PERMISSION_DENIED (code 403): The caller does not have permission`;
const PROXY_REFUSED = `${POST}proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused`;
const SIGN_IN_REFUSED = `${LOAD_CODE_ASSIST}UNAUTHENTICATED (code 401): Request had invalid authentication credentials.`;
const NO_MODELS = sourceText("error.provider.geminiNoModels");
const VERIFY_ACCOUNT = sourceText("error.provider.geminiModelsVerifyAccount");
const ACCOUNT_REFUSED = sourceText("error.provider.geminiModelsAccountRefused");
const UNREACHABLE = sourceText("error.provider.serviceUnreachableRefresh", { provider: "Gemini" });

const REASONS = [
  { name: "verify", failures: [VERIFY], text: VERIFY_ACCOUNT },
  { name: "refused", failures: [REFUSED], text: ACCOUNT_REFUSED },
  {
    name: "terms-of-service",
    failures: [
      `${LOAD_CODE_ASSIST}PERMISSION_DENIED (code 403): This service has been disabled in this account for violation of Terms of Service.`,
    ],
    text: ACCOUNT_REFUSED,
  },
  { name: "refusal-after-network", failures: [PROXY_REFUSED, REFUSED], text: ACCOUNT_REFUSED },
  { name: "proxy-refused", failures: [PROXY_REFUSED, PROXY_REFUSED], text: UNREACHABLE },
  { name: "tls-timeout", failures: [`${POST}net/http: TLS handshake timeout`], text: UNREACHABLE },
  { name: "closed-connection", failures: [`${POST}EOF`], text: UNREACHABLE },
  { name: "sign-in-refused", failures: [SIGN_IN_REFUSED], text: NO_MODELS },
  { name: "sign-in-refused-and-network", failures: [SIGN_IN_REFUSED, PROXY_REFUSED], text: NO_MODELS },
  {
    name: "service-busy",
    failures: [`${LOAD_CODE_ASSIST}UNAVAILABLE (code 503): The service is currently unavailable.`],
    text: NO_MODELS,
  },
  { name: "other-process", failures: [VERIFY], logPid: "1", text: NO_MODELS },
] as const;

interface StartResult {
  sessions: number;
  models: string[];
  error: string | null;
}

interface ConnectResult {
  before: string | null | undefined;
  steps: string[];
}

interface Report {
  passed: boolean;
  emptyOnce?: StartResult;
  alwaysEmpty?: StartResult;
  reasons?: Record<string, StartResult>;
  connectRefused?: ConnectResult;
  connectRefusedAfterStartLimit?: ConnectResult;
  connectUnverified?: ConnectResult;
}

const root = await mkdtemp(join(tmpdir(), "openbot-antigravity-empty-models-e2e-"));
process.env.GEMINI_HOME = join(root, "gemini");
const report: Report = { passed: false };
const clients: AgentClient[] = [];

async function startAntigravity(
  name: string,
  emptySessions: number,
  env: Readonly<Record<string, string>> = {},
): Promise<StartResult> {
  const executable = join(root, name, "bin", "antigravity");
  const sessionLog = join(root, name, "sessions.log");
  await installFakeAgent(executable, "antigravity-empty-models", {
    FAKE_ANTIGRAVITY_EMPTY_SESSIONS: String(emptySessions),
    FAKE_ANTIGRAVITY_SESSION_LOG: sessionLog,
    ...env,
  });
  const client = requireProviderDriver("antigravity").createClient(
    { executable, version: "1.5.18", source: "managed" },
    10_000,
    NO_PROVIDER_CREDENTIALS,
  );
  clients.push(client);
  client.start();
  const listed = await Effect.runPromise(
    Effect.result(client.request("model/list", withStartModels({}), decodeModelListResponse)),
  );
  const sessions = (await readFile(sessionLog, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
  if (Result.isSuccess(listed))
    return { sessions, models: listed.success.data.map((model) => model.model ?? ""), error: null };
  const cause = listed.failure.cause;
  return { sessions, models: [], error: cause instanceof Error ? cause.message : String(cause) };
}

async function connectAfter(name: string, failure: string, failedStarts = 1): Promise<ConnectResult> {
  const folder = join(root, name);
  const executable = join(folder, "bin", "antigravity");
  const failureFile = join(root, `${name}.failures`);
  const signInLog = join(root, `${name}.sign-in`);
  await writeFile(failureFile, failure);
  await installFakeAgent(executable, "antigravity-empty-models", {
    FAKE_ANTIGRAVITY_EMPTY_SESSIONS: String(Number.MAX_SAFE_INTEGER),
    FAKE_ANTIGRAVITY_FAILURE_FILE: failureFile,
    FAKE_ANTIGRAVITY_SIGN_IN_LOG: signInLog,
  });
  const database = new OpenBotDatabase(join(folder, "profile"));
  const store = new AgentStore(join(folder, "profile"), join(folder, "home"), database);
  const runtime = new ProviderRuntime({
    offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "antigravity"),
    conversation: new ConversationRuntime(
      store,
      () => undefined,
      () => store.list(),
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
      sharedRoot: () => join(folder, "shared"),
      onProviderResumed: () => undefined,
      onProviderActivated: () => Effect.void,
      captureConfigRevision: () => 0,
    },
    emit: () => undefined,
    emitError: () => undefined,
    requestTimeoutMs: 10_000,
    preferredProvider: "antigravity",
    clientFactory: null,
    bundledExecutables: { antigravity: executable },
    credentials: NO_PROVIDER_CREDENTIALS,
    redactMcp: (text) => text,
  });
  const steps = async () => (await readFile(signInLog, "utf8").catch(() => "")).split("\n").filter(Boolean);
  try {
    await runCauseEffect(runtime.start());
    for (let start = 1; start < failedStarts; start += 1)
      await runCauseEffect(runtime.ensureProvider("antigravity").pipe(Effect.ignore));
    const before = runtime.status().providers?.find((row) => row.id === "antigravity")?.message;
    await runCauseEffect(runtime.connectProvider("antigravity", () => Promise.resolve()));
    await waitForProvider("the Google sign-in to start", async () => (await steps()).includes("authenticate"));
    return { before, steps: await steps() };
  } finally {
    for (const client of await runCauseEffect(runtime.dispose())) await runCauseEffect(client.stop());
    database.close();
  }
}

try {
  report.emptyOnce = await startAntigravity("empty-once", 1);
  assert.equal(report.emptyOnce.error, null, "Gemini starts when its second model list has models.");
  assert.deepEqual(report.emptyOnce.models, ["gemini-4-carbon", "gemini-4-argon"], "The second model list is used.");
  assert.equal(report.emptyOnce.sessions, 2, "OpenBot asks Gemini for its models one more time.");

  report.alwaysEmpty = await startAntigravity("always-empty", Number.MAX_SAFE_INTEGER);
  assert.equal(report.alwaysEmpty.sessions, 2, "OpenBot asks Gemini again only once.");
  assert.ok(
    report.alwaysEmpty.error?.startsWith(sourceText("error.provider.geminiNoModels")),
    "The error tells the user what to do in plain words.",
  );
  assert.ok(
    !report.alwaysEmpty.error?.includes(sourceText("error.provider.acpNoModels")),
    "The error has no protocol words.",
  );

  report.reasons = Object.fromEntries(
    await Promise.all(
      REASONS.map(async (reason) => {
        const failureFile = join(root, `${reason.name}.failures`);
        await writeFile(failureFile, reason.failures.join("\n"));
        const result = await startAntigravity(reason.name, Number.MAX_SAFE_INTEGER, {
          FAKE_ANTIGRAVITY_FAILURE_FILE: failureFile,
          ...("logPid" in reason ? { FAKE_ANTIGRAVITY_LOG_PID: reason.logPid } : {}),
        });
        return [reason.name, result] as const;
      }),
    ),
  );
  for (const { name, text } of REASONS)
    assert.equal(report.reasons[name]?.error, text, `The text matches the reason in the Gemini log: ${name}`);

  report.connectRefused = await connectAfter("connect-refused", REFUSED);
  assert.equal(report.connectRefused.before, ACCOUNT_REFUSED);
  assert.deepEqual(
    report.connectRefused.steps,
    ["logout", "authenticate"],
    "Connect ends the refused sign-in, so the user can choose a different Google account.",
  );

  report.connectRefusedAfterStartLimit = await connectAfter("connect-refused-start-limit", REFUSED, 4);
  assert.deepEqual(
    report.connectRefusedAfterStartLimit,
    report.connectRefused,
    "The reason and the new sign-in stay after the start limit.",
  );

  report.connectUnverified = await connectAfter("connect-unverified", VERIFY);
  assert.equal(report.connectUnverified.before, VERIFY_ACCOUNT);
  assert.deepEqual(
    report.connectUnverified.steps,
    ["authenticate"],
    "Connect keeps the sign-in of an account that the user verified.",
  );

  report.passed = true;
} finally {
  await stopClients(clients);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
