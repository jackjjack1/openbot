import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("1.5.18\n");
  process.exit(0);
}

const MODELS = ["gemini-4-carbon", "gemini-4-argon"];
const emptySessions = Number(process.env.FAKE_ANTIGRAVITY_EMPTY_SESSIONS ?? "0");
const sessionLog = process.env.FAKE_ANTIGRAVITY_SESSION_LOG ?? "";

const signInLog = process.env.FAKE_ANTIGRAVITY_SIGN_IN_LOG;
const failureFile = process.env.FAKE_ANTIGRAVITY_FAILURE_FILE;
const modelLoadFailures = failureFile ? readFileSync(failureFile, "utf8").split("\n") : [];
const logPid = process.env.FAKE_ANTIGRAVITY_LOG_PID ?? String(process.pid);
const flagValue = (flag: string) => process.argv.find((arg) => arg.startsWith(flag))?.slice(flag.length) ?? "";

function logModelLoadFailures(): void {
  const folder = join(flagValue("--gemini-dir="), flagValue("--app-data-dir="), "log");
  mkdirSync(folder, { recursive: true });
  for (const failure of modelLoadFailures)
    appendFileSync(
      join(folder, `acp-server-20261223_033014-${logPid}.log`),
      `E1223 03:30:15.117811      86 server.go:963] failed to get model config: ${failure}\n`,
    );
}

function logSignInStep(step: string): void {
  if (signInLog) appendFileSync(signInLog, `${step}\n`);
}

let count = 0;
serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentInfo: { name: "Antigravity ACP Server", version: "1.5.18" },
      agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, auth: { logout: {} } },
      authMethods: [{ id: "oauth-personal", name: "Continue with Google" }],
    }),
  logout: (request, peer) => {
    logSignInStep("logout");
    peer.reply(request, {});
  },
  authenticate: (request, peer) => {
    logSignInStep("authenticate");
    peer.reply(request, {});
  },
  "session/new": (request, peer) => {
    count += 1;
    if (sessionLog) appendFileSync(sessionLog, "session/new\n");
    if (modelLoadFailures.length > 0) logModelLoadFailures();
    const ids = count <= emptySessions ? [] : MODELS;
    peer.reply(request, {
      sessionId: `agy-${process.pid}-${count}`,
      models: { availableModels: ids.map((modelId) => ({ modelId, name: modelId })), currentModelId: ids[0] ?? "" },
    });
  },
  "session/prompt": (request, peer) => peer.reply(request, { stopReason: "end_turn" }),
});
