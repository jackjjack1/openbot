import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import {
  idleAgentBrowser,
  installFakeAgent,
  readJsonl,
  waitForProvider,
  writeProviderReport,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/antigravity-refused-sign-in-routine-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-antigravity-refused-routine-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeAgy = join(root, "agy", "1.5.4", "bin", "antigravity");
const refused = join(root, "new-process-refused");
const log = join(root, "requests.jsonl");

const FASTER_WAITS_MS = new Map([
  [2_000, 50],
  [15_000, 250],
  [30_000, 3_000],
  [60_000, 1_000],
]);
const ROUTINE_WAITS_MS = new Set([5 * 60_000, 15 * 60_000, 30 * 60_000]);
const nativeSetTimeout = globalThis.setTimeout;
function fasterSetTimeout(...args: Parameters<typeof setTimeout>) {
  const [handler, delay, ...rest] = args;
  const routineWait = ROUTINE_WAITS_MS.has(delay ?? 0) && new Error().stack?.includes("routine-start-retry");
  return nativeSetTimeout(handler, routineWait ? 1_000 : (FASTER_WAITS_MS.get(delay ?? 0) ?? delay), ...rest);
}
Object.defineProperty(globalThis, "setTimeout", { value: fasterSetTimeout, configurable: true, writable: true });

process.env.HOME = home;
process.env.GEMINI_HOME = join(home, ".gemini");
process.env.OPENBOT_ANTIGRAVITY_PATH = fakeAgy;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const NETWORK_LINE = "W1223 00:31:59.260042 275 browser.go:405] token refresh failed due to network error: dial tcp";
const ENDED_LINE =
  'W1223 00:31:59.358258 245 browser.go:407] token refresh failed: oauth2: "invalid_grant" "Bad Request"';

interface LogEntry {
  method: string;
  refused?: boolean;
}

interface RunReport {
  refusals: number;
  status: string;
  error: string | null;
}

const report: {
  passed: boolean;
  networkReturns?: RunReport & { chatWhileRefused: string };
  networkStays?: RunReport;
  signInEnded?: RunReport & { providerWhileWaiting: string; statusWhileWaiting: string; refusalsBeforeSignIn: number };
  error?: string;
} = { passed: false };

await installFakeAgent(fakeAgy, "antigravity-expired-token", { FAKE_LOG: log, FAKE_NEW_PROCESS_REFUSED: refused });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser: idleAgentBrowser,
  preferredProvider: "antigravity",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "antigravity"),
});

const delivery = (id: string) => mailbox.getDelivery(id)?.delivery;
const ended = (id: string) => {
  const status = delivery(id)?.status;
  return status === "completed" || status === "failed" || status === "interrupted" ? status : null;
};
const refusals = async () => (await readJsonl<LogEntry>(log)).filter((entry) => entry.refused).length;
const geminiState = () =>
  agents.getStatus().providers?.find((provider) => provider.id === "antigravity")?.state ?? "missing";

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Webhook",
      description: "Runs a routine on Gemini.",
      avatarSeed: "webhook",
      avatarHue: null,
      provider: "antigravity",
      model: "gemini-3-flash",
      initialMessage: "Hello.",
    }),
  );
  await waitForProvider("the first chat turn", () =>
    agents.listQueue(agent.id).deliveries.every((item) => !["queued", "starting", "running"].includes(item.status)),
  );
  const startRun = async (name: string) => {
    const routine = agents.createRoutine({
      agentId: agent.id,
      name,
      instruction: "Report the event.",
      active: false,
      timezone: "UTC",
      schedule: { kind: "daily", time: "09:00" },
      runIn: "chat",
    });
    const run = await runCauseEffect(agents.testRoutine({ agentId: agent.id, routineId: routine.id }));
    assert.ok(run.deliveryId, "The routine run has a delivery.");
    return run.deliveryId;
  };
  const result = async (id: string, before: number): Promise<RunReport> => ({
    status: await waitForProvider("the routine run to end", () => ended(id), 90_000),
    refusals: (await refusals()) - before,
    error: delivery(id)?.error ?? null,
  });

  await writeFile(refused, NETWORK_LINE);
  const returning = await startRun("Network returns");
  await waitForProvider("more refusals than the quick tries", async () => (await refusals()) >= 10, 60_000);
  assert.equal(geminiState(), "available", "Gemini stays signed in while Google cannot be reached.");
  const chat = await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Are you there?" }));
  const chatId = chat.deliveries[0]?.id ?? "";
  const chatWhileRefused = await waitForProvider("the chat message to end", () => ended(chatId), 60_000);
  assert.equal(chatWhileRefused, "completed", "The open chat answers while new processes cannot reach Google.");
  await rm(refused);
  report.networkReturns = { ...(await result(returning, 0)), chatWhileRefused };
  assert.equal(report.networkReturns.status, "completed", "The run finishes when the network returns.");

  await writeFile(refused, NETWORK_LINE);
  const beforeStays = await refusals();
  report.networkStays = await result(await startRun("Network stays away"), beforeStays);
  assert.equal(report.networkStays.status, "failed", "The run ends when the network never returns.");
  assert.equal(report.networkStays.refusals, 32, "4 rounds of 4 processes, with 2 requests in each, and then no more.");
  assert.equal(report.networkStays.error, sourceText("error.provider.geminiSignInCheckUnreachable"));
  assert.equal(geminiState(), "available", "Gemini stays signed in after the last try.");

  await writeFile(refused, ENDED_LINE);
  const beforeEnded = await refusals();
  const waiting = await startRun("Sign-in ended");
  await waitForProvider("Gemini to need a sign-in", () => geminiState() === "sign-in-required", 60_000);
  await waitForProvider("the run to wait", () => delivery(waiting)?.status === "queued", 30_000);
  const whileWaiting = {
    providerWhileWaiting: geminiState(),
    statusWhileWaiting: delivery(waiting)?.status ?? "missing",
    refusalsBeforeSignIn: (await refusals()) - beforeEnded,
  };
  await rm(refused);
  await runCauseEffect(agents.refreshProvider("antigravity"));
  report.signInEnded = { ...whileWaiting, ...(await result(waiting, beforeEnded)) };
  assert.equal(report.signInEnded.status, "completed", "The waiting run starts after the sign-in.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  await writeProviderReport(OUT, report);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
