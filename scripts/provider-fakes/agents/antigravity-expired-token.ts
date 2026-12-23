import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AcpHandler, logEntry, serveFakeAcpAgent } from "../acp-agent";

const MODELS = {
  availableModels: [{ modelId: "gemini-3-flash", name: "Gemini 3 Flash" }],
  currentModelId: "gemini-3-flash",
};
let sessions = 0;
const refusalFile = process.env.FAKE_NEW_PROCESS_REFUSED ?? "";
const signInUnread = existsSync(refusalFile);

function writeSignInLog(line: string): void {
  const flag = (name: string) => process.argv.find((arg) => arg.startsWith(name))?.slice(name.length) ?? "";
  const folder = join(flag("--gemini-dir="), flag("--app-data-dir="), "log");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `acp-server-20261223_000000-${process.pid}.log`);
  writeFileSync(file, `${line}\n`);
  const offsetFile = process.env.FAKE_CLOCK_OFFSET ?? "";
  if (!existsSync(offsetFile)) return;
  const writtenAt = new Date(Date.now() + Number(readFileSync(offsetFile, "utf8")));
  utimesSync(file, writtenAt, writtenAt);
}

if (process.argv.includes("--version")) {
  process.stdout.write("1.5.4\n");
  process.exit(0);
}

const refusalLine = signInUnread ? readFileSync(refusalFile, "utf8") : "";
if (refusalLine) writeSignInLog(refusalLine);

const openSession: AcpHandler = (request, peer) => {
  if (signInUnread || existsSync(process.env.FAKE_TOKEN_REFUSED ?? "")) {
    logEntry({ method: request.method, pid: process.pid, refused: true });
    peer.fail(request, { code: -32000, message: "Authentication required" });
    return;
  }
  sessions += 1;
  const sessionId = request.params.sessionId ?? `s-${process.pid}-${sessions}`;
  logEntry({ method: request.method, pid: process.pid, sessionId });
  peer.reply(request, { sessionId, models: MODELS });
};

serveFakeAcpAgent({
  initialize: (request, peer) => {
    peer.reply(request, { protocolVersion: 1, authMethods: [], agentCapabilities: { loadSession: true } });
  },
  "session/new": openSession,
  "session/load": openSession,
  "session/prompt": (request, peer) => {
    logEntry({ method: request.method, pid: process.pid });
    if (existsSync(process.env.FAKE_PROMPT_FAILS ?? "")) {
      peer.fail(request, { code: -32603, message: "UNAVAILABLE (code 503): The service is currently unavailable." });
      return;
    }
    peer.say(request.params.sessionId ?? "", "OK");
    peer.reply(request, { stopReason: "end_turn" });
  },
});
