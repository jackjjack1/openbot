import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { logEntry, serveFakeAcpAgent } from "../acp-agent";

const scenario = process.env.FAKE_SCENARIO;
const log = process.env.FAKE_LOG ?? "";
const opens = () => (existsSync(log) ? readFileSync(log, "utf8").split('"open"').length - 1 : 0);
if (scenario?.startsWith("broken") && opens() > 0) process.exit(1);
if (scenario === "repaired" && opens() === 2 && !existsSync(`${log}.repaired`)) process.exit(1);

if (process.argv.includes("--version")) {
  process.stdout.write("2.4.5\n");
  process.exit(0);
}

const grok = scenario === "catalog" || scenario === "own-process";
const model = grok ? "grok-4.6" : "opencode/big-pickle";
const models = {
  currentModelId: model,
  availableModels: [{ modelId: model, name: grok ? "Grok 4.6" : "Big Pickle" }],
};
const ownProcess = process.env.GROK_HOME?.startsWith(process.env.FAKE_ACCOUNTS_ROOT ?? "-") === true;
let count = 0;

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } },
    }),
  "session/new": (request, peer) => {
    if (scenario === "catalog") {
      const finish = () => peer.reply(request, { sessionId: `grok_${++count}`, models });
      if (!existsSync(log) || readFileSync(log, "utf8").includes('"models"')) return finish();
      const deadline = Date.now() + 4_000;
      const waitForPrompt = () => {
        if (Date.now() > deadline) return finish();
        if (!readFileSync(log, "utf8").includes('"prompt"')) return setTimeout(waitForPrompt, 20);
        logEntry({ event: "models" });
        finish();
      };
      waitForPrompt();
      return;
    }
    if (request.params.cwd?.startsWith(process.env.FAKE_AGENTS_ROOT ?? "")) {
      const first = !existsSync(log);
      logEntry({ event: "open" });
      if (scenario === "own-process" && ownProcess && !readFileSync(log, "utf8").includes('"own-open"')) {
        logEntry({ event: "own-open" });
        spawn("sleep", ["4"], { stdio: ["ignore", "ignore", "inherit"] });
        process.exit(1);
      }
      if (scenario?.startsWith("held-") && first) {
        const stdout = scenario === "held-output" ? "inherit" : "ignore";
        spawn("sleep", ["4"], { stdio: ["ignore", stdout, "inherit"], detached: true }).unref();
        process.exit(1);
      }
      if (scenario?.startsWith("broken") || ((scenario === "limit" || scenario === "repaired") && opens() <= 3))
        process.exit(1);
      if (scenario === "denied") {
        process.stderr.write("Error: EPERM: operation not permitted, open 'state.json'\n", () => process.exit(1));
        return;
      }
      if (scenario === "always" || (scenario === "once" && first)) process.exit(1);
    }
    peer.reply(request, { sessionId: `ses_${process.pid}_${++count}`, models });
  },
  "session/resume": (request, peer) => {
    const first = !readFileSync(log, "utf8").includes('"resume"');
    logEntry({ event: "resume", session: request.params.sessionId });
    if (scenario === "resume" && first) process.exit(1);
    peer.reply(request, { models });
  },
  "session/prompt": (request, peer) => {
    logEntry({ event: "prompt", session: request.params.sessionId });
    if (scenario === "sent") process.exit(1);
    const answer = () => {
      peer.say(request.params.sessionId, "Done.");
      peer.reply(request, { stopReason: "end_turn" });
    };
    if (scenario === "once") setTimeout(answer, 850);
    else answer();
  },
});
