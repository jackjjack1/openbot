import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_PROVIDERS,
  type AgentBackupModels,
  type AgentEvent,
  type AgentModelId,
  DEFAULT_PROVIDER_ACCOUNT_ID,
  defaultProviderModel,
  MODEL_SWITCH_ITEM_TYPE_PREFIX,
  MODEL_SWITCH_ITEM_TYPES,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { sourceText } from "@openbot/i18n/source";
import { redactPostText } from "@openbot/logging";
import { Effect, Result } from "effect";
import { THREAD_TITLE_MARKER } from "../src/backend/agent/thread-title";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { AgentClient, DiagnosticOrigin } from "../src/backend/agent-client";
import type { ClaudeCliInfo } from "../src/backend/cli";
import type { AppServerNotification, AppServerRequest, RequestId, ResponseDecoder } from "../src/backend/protocol";
import { providerSync } from "../src/backend/provider-client-effects";
import type { ReadProviderHistory } from "../src/backend/provider-history";
import { completeLines } from "./complete-lines";

const OUT = resolve(import.meta.dirname, "../.openbot-build/backup-model-failover-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-backup-model-failover-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const turnLog = join(root, "claude-turns.jsonl");
const failingFile = join(root, "failing.json");
const refusedModelsFile = join(root, "refused-models.json");
const usageWindowFile = join(root, "usage-window-end");
const usageReadLog = join(root, "usage-reads.jsonl");
const usageReadModeFile = join(root, "usage-read-mode");
const clockOffsetFile = join(root, "clock-offset");
const heldTurnFile = join(root, "held-turn-release");
const claudeExecutable = join(root, "claude");
const codexExecutable = join(root, "codex");
const codexLog = join(root, "codex-turns.jsonl");
const workLog = join(root, "work.jsonl");
const CODEX_MODEL = defaultProviderModel("codex");
const GROK_MODEL = "grok-4.6";
const GROK_REQUEST_TIMEOUT_MS = 4_000;
const PRIMARY: AgentModelId = defaultProviderModel("claude");
const BACKUP: AgentModelId = PRIMARY === "claude-sonnet-5-5" ? "claude-opus-5-5" : "claude-sonnet-5-5";
const PROVIDER_ERROR =
  'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"},"request_id":"req_e2e"}';
const CONNECTION_ERROR = "API Error: Connection error.";
const REFUSED_MODEL_SWITCH =
  "API error: 429 This request would exceed your account's rate limit. Please try again later \u00b7 model not changed";
const RATE_LIMITED =
  'API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account\'s rate limit. Please try again later."}}';
const CREDITS_REFUSED_MODEL_SWITCH =
  "API error: 429 Your credit balance is too low to use this model \u00b7 model not changed";
const REFUSED_REQUEST =
  'API Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"This model requires Responses for tool calls; this account only supports Chat Completions"}}';
const SPENDING_LIMIT_ERROR = "API error (status 402 Payment Required): personal-team-blocked:spending-limit";
const SPEND_CAP_AT_PLAN_LIMIT =
  "You've hit your individual spend limit \u00b7 run /usage-credits to raise it, or visit https://claude.ai/admin-settings/usage \u00b7 your Fable limit resets 9am (UTC) \u00b7 Switch to another model to continue.";
const SPEND_CAP_WITH_RESET_FRAME = "You've hit your individual spend limit \u00b7 run /usage-credits to raise it";
const CREDITS_OUT = "You're out of usage credits. Run /usage-credits to keep using Claude Code.";
const defaultClaudeConfig = join(home, ".claude");
const MODEL_NOT_OFFERED = `There's an issue with the selected model (${PRIMARY}). It may not exist or you may not have access to it.`;

process.env.HOME = home;
process.env.OPENBOT_CLAUDE_PATH = claudeExecutable;
process.env.CLAUDE_CONFIG_DIR = defaultClaudeConfig;
process.env.OPENBOT_CODEX_PATH = codexExecutable;
process.env.CODEX_HOME = join(home, ".codex");
const grokExecutable = join(root, "bin", "grok");
const grokControl = join(root, "grok-control");
const grokLog = join(root, "grok.jsonl");
process.env.OPENBOT_GROK_PATH = grokExecutable;
const geminiExecutable = join(root, "agy", "1.5.4", "bin", "antigravity");
const geminiLog = join(root, "gemini.jsonl");
const geminiRefused = join(root, "gemini-refused");
const geminiFails = join(root, "gemini-fails");
const GEMINI_MODEL = "gemini-3-flash";
process.env.OPENBOT_ANTIGRAVITY_PATH = geminiExecutable;
process.env.GEMINI_HOME = join(home, ".gemini");
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { CodexAppServerClient } = await import("../src/backend/app-server-client");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { ProviderAccountStore } = await import("../src/backend/agent/provider-account-store");
const { importProviderHistory } = await import("../src/backend/provider-history-import");
const { NO_PROVIDER_CREDENTIALS, requireProviderDriver } = await import("../src/backend/provider-drivers");
const { installFakeAgent } = await import("./provider-fakes/host");

const STAND_IN_CLAUDE = `#!/usr/bin/env node
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("2.1.302 (Claude Code)\\n");
  process.exit(0);
}
const option = (name) => {
  const index = args.findIndex((arg) => arg === name || arg.startsWith(name + "="));
  if (index < 0) return null;
  return args[index] === name ? (args[index + 1] ?? null) : args[index].slice(name.length + 1);
};
const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
let model = option("--model");
const clock = () => Date.now() + (Number(fs.existsSync(${JSON.stringify(clockOffsetFile)}) ? fs.readFileSync(${JSON.stringify(clockOffsetFile)}, "utf8") : "0") || 0);
function rows(path) {
  if (!fs.existsSync(path)) return [];
  const entries = [];
  for (const text of fs.readFileSync(path, "utf8").split("\\n")) {
    if (text.trim()) entries.push(JSON.parse(text));
  }
  return entries;
}
const { join } = require("node:path");
const projectName = process.cwd().replace(/[^a-z0-9]/gi, "-");
const folder = join(process.env.CLAUDE_CONFIG_DIR, "projects", projectName);
fs.mkdirSync(folder, { recursive: true });
const file = join(folder, sessionId + ".jsonl");
const saved = new Set(rows(file).map(({ uuid }) => uuid));
const transcript = {
  ids: new Set(saved),
  last: Array.from(saved).at(-1) ?? null,
  append(message) {
    const { uuid } = message;
    if (this.ids.has(uuid)) return;
    const timestamp = new Date().toISOString();
    const entry = { ...message, sessionId, isSidechain: false, timestamp, parentUuid: this.last };
    fs.appendFileSync(file, JSON.stringify(entry) + "\\n");
    this.last = uuid;
    this.ids.add(uuid);
  }
};
function write(event) {
  if (event.type === "assistant") transcript.append(event);
  console.log(JSON.stringify(event));
}
const result = (fields) =>
  write({ type: "result", subtype: "success", session_id: sessionId, uuid: randomUUID(), duration_ms: 1,
    duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 },
    permission_denials: [], modelUsage: {}, ...fields });
const assistant = (text) =>
  write({ type: "assistant", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
    content: [{ type: "text", text }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
    parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
const turn = (message) => {
  transcript.append(message);
  const input = JSON.stringify(message);
  if (input.includes(${JSON.stringify(THREAD_TITLE_MARKER)})) {
    assistant('{"title":"Work"}');
    result({ is_error: false, result: '{"title":"Work"}' });
    return;
  }
  const failing = JSON.parse(fs.readFileSync(${JSON.stringify(failingFile)}, "utf8"));
  const fails = failing.includes(model);
  const drops = input.includes("drop-then-fail");
  const acts = drops || input.includes("act-then-fail");
  fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: fails, input, pid: process.pid, config: process.env.CLAUDE_CONFIG_DIR }) + "\\n");
  if (input.includes("usage-command") && model === ${JSON.stringify(PRIMARY)} && process.env.CLAUDE_CONFIG_DIR === ${JSON.stringify(defaultClaudeConfig)}) {
    const commands = ["build", "lint"].map((name) => {
      const callId = "toolu_" + randomUUID().replaceAll("-", "");
      return { name, callId, task: { task_id: "bash-" + callId, task_type: "local_bash", description: "npm run " + name } };
    });
    write({ type: "assistant", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
      content: commands.map(({ name, callId }) => ({ type: "tool_use", id: callId, name: "Bash", input: { command: "npm run " + name, run_in_background: true } })),
      stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } }, parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    for (const { callId, task } of commands)
      write({ type: "system", subtype: "task_started", tool_use_id: callId, ...task, session_id: sessionId, uuid: randomUUID() });
    write({ type: "system", subtype: "background_tasks_changed", tasks: commands.map(({ task }) => task), session_id: sessionId, uuid: randomUUID() });
    write({ type: "user", message: { role: "user", content: commands.map(({ callId, task }) => ({ type: "tool_result", tool_use_id: callId, content: "Command running in background with ID: " + task.task_id })) },
      parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    assistant("The build and the lint run in the background.");
    result({ is_error: false, result: "The build and the lint run in the background." });
    setTimeout(() => {
      write({ type: "system", subtype: "background_tasks_changed", tasks: [], session_id: sessionId, uuid: randomUUID() });
      for (const { name, callId, task } of commands)
        write({ type: "system", subtype: "task_notification", task_id: task.task_id, tool_use_id: callId, status: "completed",
          summary: 'Background command "npm run ' + name + '" completed (exit code 0)', output_file: "/tmp/" + name + "-output.txt", session_id: sessionId, uuid: randomUUID() });
      fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: true, input: "command result", pid: process.pid, config: process.env.CLAUDE_CONFIG_DIR }) + "\\n");
      assistant("The build passed. Now I deploy the result.");
      const limit = "You've hit your limit. Try again later.";
      write({ type: "assistant", error: "rate_limit", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
        content: [{ type: "text", text: limit }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
        parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
      result({ is_error: true, result: limit });
    }, 200);
    return;
  }
  if (input.includes("usage-relay") && model === ${JSON.stringify(PRIMARY)}) {
    const startHelper = (description) => {
      const callId = "toolu_" + randomUUID().replaceAll("-", "");
      write({ type: "assistant", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
        content: [{ type: "tool_use", id: callId, name: "Agent", input: { description, prompt: "Research.", run_in_background: true } }],
        stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } }, parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
      write({ type: "system", subtype: "task_started", task_id: "task-" + callId, tool_use_id: callId, description,
        session_id: sessionId, uuid: randomUUID() });
      return callId;
    };
    const finishHelper = (callId, summary) =>
      write({ type: "system", subtype: "task_notification", task_id: "task-" + callId, tool_use_id: callId,
        status: "completed", summary, session_id: sessionId, uuid: randomUUID() });
    const first = startHelper("Background research");
    assistant("A helper works in the background.");
    result({ is_error: false, result: "A helper works in the background." });
    setTimeout(() => {
      finishHelper(first, "Found three sources.");
      fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: false, input: "first report", pid: process.pid }) + "\\n");
      const second = startHelper("Source check");
      assistant("A second helper checks the sources.");
      result({ is_error: false, result: "A second helper checks the sources." });
      setTimeout(() => {
        finishHelper(second, "Two sources hold.");
        fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: true, input: "second report", pid: process.pid }) + "\\n");
        const limit = "You've hit your limit. Try again later.";
        write({ type: "assistant", error: "rate_limit", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
          content: [{ type: "text", text: limit }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
          parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
        result({ is_error: true, result: limit });
      }, 200);
    }, 200);
    return;
  }
  if ((input.includes("usage-background") || input.includes("usage-report-read") || input.includes("usage-subagent")) && model === ${JSON.stringify(PRIMARY)}) {
    const callId = "toolu_" + randomUUID().replaceAll("-", "");
    write({ type: "assistant", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
      content: [{ type: "tool_use", id: callId, name: "Agent", input: { description: "Background research", prompt: "Research.", run_in_background: true } }],
      stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } }, parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    assistant("A helper works in the background.");
    result({ is_error: false, result: "A helper works in the background." });
    setTimeout(() => {
      const limit = "You've hit your limit. Try again later.";
      if (input.includes("usage-subagent")) {
        process.stdout.write(JSON.stringify({ type: "assistant", error: "rate_limit", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
          content: [{ type: "text", text: "You've hit your 5-hour limit · resets 7:50pm" }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
          parent_tool_use_id: callId, session_id: sessionId, uuid: randomUUID() }) + "\\n");
        process.stdout.write(JSON.stringify({ type: "system", subtype: "task_notification", task_id: "task-" + callId, tool_use_id: callId,
          status: "failed", summary: "You've hit your 5-hour limit · resets 7:50pm", session_id: sessionId, uuid: randomUUID() }) + "\\n");
        fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: true, input: "background report", pid: process.pid }) + "\\n");
        assistant("");
        write({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: Math.floor(Date.now() / 1000) + 3600 },
          session_id: sessionId, uuid: randomUUID() });
        result({ is_error: false, result: "" });
        return;
      }
      process.stdout.write(JSON.stringify({ type: "system", subtype: "task_notification", task_id: "task-" + callId, tool_use_id: callId,
        status: "completed", summary: "Found three sources.", session_id: sessionId, uuid: randomUUID() }) + "\\n");
      fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ model, failed: true, input: "background report", pid: process.pid }) + "\\n");
      const refuse = () => {
        write({ type: "assistant", error: "rate_limit", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
          content: [{ type: "text", text: limit }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
          parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
        result({ is_error: true, result: limit });
      };
      if (!input.includes("usage-report-read")) return refuse();
      assistant("Read the report.");
      result({ is_error: false, result: "Read the report." });
      setTimeout(refuse, 200);
    }, 200);
    return;
  }
  const atLimit = input.includes("usage-exhausted") ||
    (model === ${JSON.stringify(PRIMARY)} && /usage-(work|chain)/.test(input));
  if (atLimit) {
    if (!input.includes("usage-chain-empty")) {
      assistant("Checkpoint saved. Only the final step remains.");
    }
    return result({ result: "You've hit your limit. Try again later.", is_error: true });
  }
  if (input.includes("capped-") && process.env.CLAUDE_CONFIG_DIR === ${JSON.stringify(defaultClaudeConfig)}) {
    const event = input.includes("capped-event");
    const said = input.includes("capped-credits-out") ? ${JSON.stringify(CREDITS_OUT)}
      : input.includes("capped-frame") || event ? ${JSON.stringify(SPEND_CAP_WITH_RESET_FRAME)} : ${JSON.stringify(SPEND_CAP_AT_PLAN_LIMIT)};
    const rejected = { status: "rejected", rateLimitType: "seven_day", resetsAt: Math.floor(clock() / 1000) + 3600 };
    const refusal = input.includes("capped-text") || event ? {} : { api_error: "usage_limit_reached", api_error_params: { rate_limit_info: rejected } };
    const announce = () => write({ type: "rate_limit_event", rate_limit_info: rejected, session_id: sessionId, uuid: randomUUID() });
    if (input.includes("capped-event-first")) announce();
    write({ type: "assistant", error: "rate_limit", ...refusal, message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
      content: [{ type: "text", text: said }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
      parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    if (input.includes("capped-event-after")) announce();
    result({ is_error: true, result: said });
    return;
  }
  if (input.includes("refused-key") && process.env.CLAUDE_CONFIG_DIR === ${JSON.stringify(defaultClaudeConfig)}) {
    const refused = "Invalid API key · Please run /login";
    write({ type: "assistant", error: "authentication_failed", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
      content: [{ type: "text", text: refused }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
      parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    result({ is_error: true, result: refused });
    return;
  }
  if (input.includes("model-not-offered") && model === ${JSON.stringify(PRIMARY)}) {
    write({ type: "assistant", error: "model_not_found", message: { id: "msg_" + randomUUID(), type: "message", role: "assistant", model,
      content: [{ type: "text", text: ${JSON.stringify(MODEL_NOT_OFFERED)} }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
      parent_tool_use_id: null, session_id: sessionId, uuid: randomUUID() });
    result({ is_error: true, result: ${JSON.stringify(MODEL_NOT_OFFERED)} });
    return;
  }
  if (input.includes("held-answer")) {
    const release = () => {
      if (!fs.existsSync(${JSON.stringify(heldTurnFile)})) return setTimeout(release, 25);
      assistant("Done.");
      result({ is_error: false, result: "Done." });
    };
    return release();
  }
  if (input.includes("no-answer-at-all") && model === ${JSON.stringify(PRIMARY)}) {
    result({ is_error: false, result: "" });
    return;
  }
  if (input.includes("overload-first-account") && process.env.CLAUDE_CONFIG_DIR === ${JSON.stringify(defaultClaudeConfig)}) {
    result({ is_error: true, result: ${JSON.stringify(PROVIDER_ERROR)} });
    return;
  }
  if (input.includes("spend-cap-after-work") && model === ${JSON.stringify(PRIMARY)}) {
    assistant("Partial answer.");
    result({ is_error: true, result: ${JSON.stringify(SPENDING_LIMIT_ERROR)} });
    return;
  }
  if ((input.includes("rate-limit-hold") && model === ${JSON.stringify(PRIMARY)}) || (input.includes("rate-limit-backup") && model === ${JSON.stringify(BACKUP)})) {
    const refuse = () => {
      const started = fs.readFileSync(${JSON.stringify(turnLog)}, "utf8").split("\\n").filter((line) => line.includes("rate-limit-pair")).length;
      if (input.includes("rate-limit-pair") && started < 2) return setTimeout(refuse, 25);
      result({ is_error: true, result: ${JSON.stringify(RATE_LIMITED)} });
    };
    refuse();
    return;
  }
  if (input.includes("refused-request") && model === ${JSON.stringify(PRIMARY)}) {
    if (input.includes("refused-request-after-work")) assistant("Partial answer.");
    result({ is_error: true, result: ${JSON.stringify(REFUSED_REQUEST)} });
    return;
  }
  if (fails) {
    if (acts) assistant("Partial answer.");
    result({ is_error: true, result: drops ? ${JSON.stringify(CONNECTION_ERROR)} : ${JSON.stringify(PROVIDER_ERROR)} });
    return;
  }
  const checkpoint = input.match(/case:([a-z-]+)/);
  if (checkpoint) {
    const [, caseId] = checkpoint;
    const file = ${JSON.stringify(workLog)};
    const observed = input.includes("Full tool results are unavailable") &&
      input.includes("save-checkpoint " + caseId) &&
      rows(file).some(action => action.step === "checkpoint" && action.caseId === caseId);
    const ready = observed || input.includes("checkpoint-result=" + caseId);
    const step = ready && input.includes("Continue the unfinished task") ? "final" : "repeated-checkpoint";
    fs.appendFileSync(file, JSON.stringify({ step, caseId }) + "\\n");
  }
  assistant("Done.");
  result({ is_error: false, result: "Done." });
};
const taken = new Set();
let heldOnce = false;
const lifecycle = (uuid, state) =>
  process.stdout.write(JSON.stringify({ type: "command_lifecycle", command_uuid: uuid, state, uuid: randomUUID(), session_id: sessionId }) + "\\n");
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\\n");
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const refusedModels = fs.existsSync(${JSON.stringify(refusedModelsFile)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(refusedModelsFile)}, "utf8")) : [];
      if (message.request?.subtype === "set_model" && refusedModels.includes(message.request.model)) {
        write({ type: "control_response", response: { subtype: "error", request_id: message.request_id, error: refusedModels.includes("no-credits") ? ${JSON.stringify(CREDITS_REFUSED_MODEL_SWITCH)} : ${JSON.stringify(REFUSED_MODEL_SWITCH)} } });
        continue;
      }
      if (message.request?.subtype === "set_model") model = message.request.model ?? model;
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: {} } });
    } else if (message.type === "user" && !taken.has(message.uuid)) {
      taken.add(message.uuid);
      const held = !heldOnce && line.includes("session-holds");
      if (held) heldOnce = true;
      if (held || saved.has(message.uuid) || line.includes("session-skips")) {
        lifecycle(message.uuid, "completed");
        continue;
      }
      lifecycle(message.uuid, "started");
      turn(message);
      lifecycle(message.uuid, "completed");
    }
  }
});
process.stdin.on("end", () => process.exit(0));
`;

const STAND_IN_CODEX = `#!/usr/bin/env node
if (process.argv.slice(2).includes("--version")) {
  console.log("codex-cli 0.160.1");
  process.exit(0);
}
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const active = new Map();
const threads = new Map();
let reset = false;
let balanceOnly = false;
const write = payload => console.log(JSON.stringify(payload));
const clock = () => Date.now() + (Number(fs.existsSync(${JSON.stringify(clockOffsetFile)}) ? fs.readFileSync(${JSON.stringify(clockOffsetFile)}, "utf8") : "0") || 0);
function execute(thread, params, reply) {
  const input = JSON.stringify(params.input);
  const separator = "--- current message ---";
  const start = input.lastIndexOf(separator);
  const current = start < 0 ? input : input.slice(start + separator.length);
  const titleRequest = input.includes(${JSON.stringify(THREAD_TITLE_MARKER)});
  const limited = !titleRequest && !reset && current.includes("usage-");
  if (limited) balanceOnly = current.includes("usage-spent");
  const caseId = current.match(/case:([a-z-]+)/)?.at(1) || "no-case";
  const threadId = thread.id;
  const turnId = randomUUID();
  const turn = { id: turnId, input: current, items: [], status: "inProgress" };
  const log = (path, entry) => fs.appendFileSync(path, JSON.stringify(entry) + "\\n");
  log(${JSON.stringify(codexLog)}, { input, limited, threadId, turnId, model: params.model });
  thread.turns.push(turn);
  const notify = (method, fields) => write({ method, params: { threadId, ...fields } });
  function item(value) {
    turn.items.push(value);
    notify("item/completed", { item: value, turnId });
  }
  function finish(status) {
    if (!active.delete(turnId)) return;
    turn.status = status;
    notify("turn/completed", { turn });
  }
  active.set(turnId, finish);
  reply({ turn });
  notify("turn/started", { turn: { id: turnId } });

  setImmediate(() => {
    if (!active.has(turnId)) return;
    if (titleRequest) {
      item({ type: "agentMessage", id: randomUUID(), phase: "final_answer", text: '{"title":"Finish the task"}' });
      return finish("completed");
    }
    if (limited && !current.includes("usage-empty")) {
      log(${JSON.stringify(workLog)}, { step: "checkpoint", caseId });
      item({
        command: "save-checkpoint " + caseId, exitCode: 0, cwd: params.cwd,
        aggregatedOutput: "checkpoint-result=" + caseId, status: "completed",
        id: randomUUID(), type: "commandExecution"
      });
      if (!current.includes("usage-tool-only")) {
        const text = ["Checkpoint saved for ", caseId, ". Only the final step remains."].join("");
        item({ text, type: "agentMessage", phase: "commentary", id: randomUUID() });
      }
    }
    if (current.includes("usage-wait")) return;
    if (current.includes("held-turn")) {
      const release = () => {
        if (!fs.existsSync(${JSON.stringify(heldTurnFile)})) return setTimeout(release, 25);
        item({ type: "agentMessage", id: randomUUID(), phase: "final_answer", text: "Done." });
        finish("completed");
      };
      return release();
    }
    if (current.includes("capacity-")) {
      const error = { message: "Reconnecting... 2/5", codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } }, additionalDetails: "Selected model is at capacity. Please try a different model." };
      write({ method: "error", params: { threadId: thread.id, turnId: turn.id, error, willRetry: true } });
      if (current.includes("capacity-wait")) return;
    }
    if (current.includes("codex-rate-limit")) {
      const error = { message: "exceeded retry limit, last status: 429 Too Many Requests" };
      turn.error = error;
      notify("error", { turnId, willRetry: false, error });
      return finish("failed");
    }
    if (limited) {
      const error = current.includes("usage-spent")
        ? { message: "Your credit balance is too low to continue.", codexErrorInfo: "usageLimitExceeded" }
        : current.includes("usage-window-balance")
          ? { message: "API error (status 402 Payment Required): Grok Build usage balance exhausted" }
          : { message: "You've hit your usage limit. Try again later.", codexErrorInfo: "usageLimitExceeded" };
      turn.error = error;
      notify("error", { turnId, willRetry: false, error });
      return finish("failed");
    }
    if (caseId !== "no-case") {
      const continued = input.includes("Continue the unfinished task") && input.includes("checkpoint-result=" + caseId);
      fs.appendFileSync(${JSON.stringify(workLog)}, JSON.stringify({ caseId, step: continued ? "final" : "repeated-checkpoint" }) + "\\n");
    }
    item({ id: randomUUID(), text: "Done.", type: "agentMessage", phase: "final_answer" });
    finish("completed");
  });
}

const settings = { mcp_servers: {} };
const userFile = { type: "user", file: "/fake/.codex/config.toml", profile: null };
const responses = new Map([
  ["initialize", {}],
  ["account/read", { account: { email: "codex@example.com", type: "chatgpt" } }],
  ["config/read", { config: settings, layers: [{ version: "1", name: userFile, config: settings }] }],
  ["config/batchWrite", {}],
  ["thread/unsubscribe", { status: "Unsubscribed" }],
  ["plugin/list", { marketplaces: [] }],
  ["model/list", { data: [{ displayName: "Codex", model: ${JSON.stringify(CODEX_MODEL)} }] }]
]);

function receive(request) {
  const { id, method, params = {} } = request;
  if (id === undefined || !method) return;
  const reply = result => write({ result, id });
  if (responses.has(method)) return reply(responses.get(method));
  const fail = (code, message) => write({ error: { code, message }, id });
  const thread = threads.get(params.threadId) || { id: params.threadId, turns: [] };
  switch (method) {
    case "account/rateLimits/read": {
      const now = Math.floor(clock() / 1000);
      const windowEnd = Number(fs.readFileSync(${JSON.stringify(usageWindowFile)}, "utf8")) || null;
      const full = windowEnd === null ? !reset && !balanceOnly : now < windowEnd;
      const mode = fs.existsSync(${JSON.stringify(usageReadModeFile)}) ? fs.readFileSync(${JSON.stringify(usageReadModeFile)}, "utf8") : "";
      fs.appendFileSync(${JSON.stringify(usageReadLog)}, JSON.stringify({ at: clock(), full, mode }) + "\\n");
      const answer = () => reply({ rateLimits: { limitId: "codex", primary: { usedPercent: full ? 100 : 0, windowDurationMins: 300, resetsAt: windowEnd ?? now + 3600 }, secondary: null }, rateLimitsByLimitId: null });
      if (mode === "fail") return write({ id: request.id, error: { code: -32603, message: "Usage is not available now." } });
      if (mode === "slow") return setTimeout(() => {
        fs.appendFileSync(${JSON.stringify(usageReadLog)}, JSON.stringify({ at: clock(), full, mode: "slow-answer" }) + "\\n");
        answer();
      }, 15000);
      return answer();
    }
    case "account/rateLimitResetCredit/consume": reset = true; return reply({ outcome: "reset" });

    case "thread/start":
      thread.id = randomUUID();
      threads.set(thread.id, thread);
      return reply({ thread });
    case "thread/turns/list": {
      const inputs = thread.turns.map(entry => entry.input).join("\\n");
      if (inputs.includes("usage-slow-history")) return;
      if (inputs.includes("usage-unreadable")) return fail(-32002, "History could not be read.");
      return reply({ nextCursor: null, data: thread.turns.toReversed() });
    }
    case "thread/items/list": {
      const { turnId } = params;
      const data = [];
      for (const entry of thread.turns) {
        if (entry.id === turnId) for (const item of entry.items) data.push({ item, turnId });
      }
      return reply({ nextCursor: null, data });
    }
    case "turn/start":
      return execute(thread, params, reply);
    case "turn/interrupt":
      reply({});
      return active.get(params.turnId)?.("interrupted");
    default:
      if (method === "thread/read" || method === "thread/resume") return reply({ thread });
      return fail(-32601, "Method not found: " + method);
  }
}

process.stdout.on("error", failure => {
  if (failure.code !== "EPIPE") throw failure;
  process.exit(0);
});
const lines = require("node:readline").createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", line => {
  if (line.trim()) receive(JSON.parse(line));
});
`;

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string, origin?: DiagnosticOrigin];
}

const TWO_EFFORTS = {
  defaultReasoningEffort: "medium",
  supportedReasoningEfforts: [{ reasoningEffort: "medium" }, { reasoningEffort: "low" }],
};

class ClaudeStandIn extends EventEmitter<ClientEvents> implements AgentClient {
  readonly provider = "claude";
  readonly contextCompaction = "native";
  readonly #real: InstanceType<typeof ClaudeAgentClient>;
  readonly readHistory: ReadProviderHistory;
  lastThread: string | null = null;
  readonly toolAnswers = new Map<RequestId, unknown>();
  readonly #started = new Set<string>();

  constructor(cli: ClaudeCliInfo, accountEnvironment?: Readonly<Record<string, string>>) {
    super();
    this.#real = accountEnvironment
      ? new ClaudeAgentClient(
          cli,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          () => accountEnvironment,
        )
      : new ClaudeAgentClient(cli);
    this.readHistory = this.#real.readHistory;
    this.#real.on("notification", (notification) => {
      if (notification.method === "turn/started" && isDynamicRecord(notification.params)) {
        const threadId = notification.params.threadId;
        if (typeof threadId === "string") this.lastThread = threadId;
      }
      this.emit("notification", notification);
    });
    this.#real.on("request", (request) => this.emit("request", request));
    this.#real.on("diagnostic", (message) => this.emit("diagnostic", message));
    this.#real.on("exit", (error) => this.emit("exit", error));
  }

  get running(): boolean {
    return this.#real.running;
  }

  start(): void {
    this.#real.start();
  }

  stop() {
    return this.#real.stop();
  }

  holdsBackgroundWork(threadId: string) {
    return this.#real.holdsBackgroundWork(threadId);
  }

  wakesAfterBackgroundWork(threadId: string) {
    return this.#real.wakesAfterBackgroundWork(threadId);
  }

  wakeAfterLostWork(threadId: string) {
    return this.#real.wakeAfterLostWork(threadId);
  }

  canReleaseProcess = () => this.#real.canReleaseProcess();

  releaseThread(externalThreadId: string) {
    return this.#real.releaseThread(externalThreadId);
  }

  releaseIdleThreads() {
    return this.#real.releaseIdleThreads();
  }

  request<T>(method: string, params: unknown, decoder: ResponseDecoder<T>, timeoutMs?: number) {
    if (!this.#real.running) return this.#real.request(method, params, decoder, timeoutMs);
    switch (method) {
      case "account/read":
        return providerSync(() => decoder({ account: { type: "claude", email: "claude@example.com" } }));
      case "account/rateLimits/read":
        return providerSync(() => decoder({ rateLimits: null, rateLimitsByLimitId: null }));
      case "model/list":
        return providerSync(() =>
          decoder({
            data: [
              { model: PRIMARY, displayName: "Primary", ...TWO_EFFORTS },
              { model: BACKUP, displayName: "Backup", ...TWO_EFFORTS },
            ],
          }),
        );
      case "turn/start": {
        const messageId = isDynamicRecord(params) ? params.clientUserMessageId : undefined;
        const again = typeof messageId === "string" && this.#started.has(messageId);
        if (typeof messageId === "string") this.#started.add(messageId);
        if (!again || !closeBeforeRunAgain) return this.#real.request(method, params, decoder, timeoutMs);
        return this.#real
          .releaseIdleThreads()
          .pipe(Effect.andThen(this.#real.request(method, params, decoder, timeoutMs)));
      }
      default:
        return this.#real.request(method, params, decoder, timeoutMs);
    }
  }

  notify(): void {
    this.#real.notify();
  }

  respond(id: RequestId, result: unknown): void {
    if (typeof id === "string" && id.startsWith("e2e-tool-")) this.toolAnswers.set(id, result);
    else this.#real.respond(id, result);
  }

  respondError(id: RequestId, error: Parameters<AgentClient["respondError"]>[1]): void {
    if (typeof id === "string" && id.startsWith("e2e-tool-")) this.toolAnswers.set(id, { error });
    else this.#real.respondError(id, error);
  }
}

interface Check {
  name: string;
  passed: boolean;
  detail?: unknown;
}

const report: {
  primary: string;
  backup: string;
  checks: Check[];
  passed: boolean;
  checkedAt?: string;
  error?: string;
} = {
  primary: PRIMARY,
  backup: BACKUP,
  checks: [],
  passed: false,
};

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

function turns(): { model: string; failed: boolean; input: string; pid: number; config: string }[] {
  try {
    return completeLines(readFileSync(turnLog, "utf8"))
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

const failing = (models: string[]) => writeFileSync(failingFile, JSON.stringify(models));
const refuseModelSwitch = (models: string[]) => writeFileSync(refusedModelsFile, JSON.stringify(models));

let closeBeforeRunAgain = false;

function readLog<T>(path: string): T[] {
  const entries: T[] = [];
  try {
    for (const line of completeLines(readFileSync(path, "utf8"))) {
      if (line.trim()) entries.push(JSON.parse(line));
    }
  } catch {
    return [];
  }
  return entries;
}

const PARKED_TIMER_MS = 60_000;
const QUICK_TRY_MS = 15_000;
const CLOCK_STEP_MS = 30_000;
const realNow = Date.now.bind(Date);
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
type Timer = ReturnType<typeof setTimeout>;
const parkedTimers = new Map<Timer, { due: number; run: () => void }>();
const rearmedTimers = new Map<Timer, Timer>();
let clockOffset = 0;
let clockParks = false;
let parkedFromMs = PARKED_TIMER_MS;

Object.assign(globalThis, {
  setTimeout: (handler: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const timer = realSetTimeout(handler, delay, ...args);
    if (clockParks && delay >= parkedFromMs)
      parkedTimers.set(timer, { due: Date.now() + delay, run: () => handler(...args) });
    return timer;
  },
  clearTimeout: (timer: Timer | undefined) => {
    if (timer === undefined) return;
    parkedTimers.delete(timer);
    realClearTimeout(rearmedTimers.get(timer) ?? timer);
    rearmedTimers.delete(timer);
  },
});
Date.now = () => realNow() + clockOffset;

function moveClock(byMs: number) {
  clockOffset += byMs;
  writeFileSync(clockOffsetFile, String(clockOffset));
}

function startClockControl() {
  clockParks = true;
}

function stopClockControl() {
  clockParks = false;
  for (const [handle, timer] of parkedTimers) {
    realClearTimeout(handle);
    rearmedTimers.set(handle, realSetTimeout(timer.run, Math.max(0, timer.due - Date.now())));
  }
  parkedTimers.clear();
}

async function settle() {
  for (let pass = 0; pass < 4; pass += 1) await new Promise((done) => realSetTimeout(done, 25));
}

async function advanceClockUntil<T>(label: string, read: () => T | null | undefined | false, limitMs: number) {
  const end = Date.now() + limitMs;
  for (;;) {
    await settle();
    const value = read();
    if (value) return value;
    if (Date.now() >= end) throw new Error(`Timed out waiting for ${label} after ${limitMs / 60_000} clock minutes.`);
    const nextDue = Math.min(...[...parkedTimers.values()].map((timer) => timer.due));
    moveClock(Math.max(0, Math.min(Date.now() + CLOCK_STEP_MS, nextDue) - Date.now()));
    const due = [...parkedTimers].filter(([, timer]) => timer.due <= Date.now()).sort(([, a], [, b]) => a.due - b.due);
    for (const [handle, timer] of due) {
      parkedTimers.delete(handle);
      realClearTimeout(handle);
      timer.run();
    }
  }
}

interface CodexTurn {
  model: string;
  threadId: string;
  turnId: string;
  input: string;
  limited: boolean;
}

for (const [file, contents] of [
  [claudeExecutable, STAND_IN_CLAUDE],
  [codexExecutable, STAND_IN_CODEX],
] as const) {
  await writeFile(file, contents, { mode: 0o755 });
}
await installFakeAgent(grokExecutable, "grok-settings-hang", { FAKE_LOG: grokLog, FAKE_CONTROL: grokControl });
await installFakeAgent(geminiExecutable, "antigravity-expired-token", {
  FAKE_LOG: geminiLog,
  FAKE_NEW_PROCESS_REFUSED: geminiRefused,
  FAKE_PROMPT_FAILS: geminiFails,
  FAKE_CLOCK_OFFSET: clockOffsetFile,
});
failing([]);
writeFileSync(usageWindowFile, "");
const database = new OpenBotDatabase(userData);
const clients: ClaudeStandIn[] = [];
const events: AgentEvent[] = [];

function startService(providerAccounts?: InstanceType<typeof ProviderAccountStore>) {
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const service = new AgentService({
    store,
    mailbox,
    browser,
    ...(providerAccounts ? { providerAccounts } : {}),
    preferredProvider: "claude",
    offProviders: AGENT_PROVIDERS.filter((provider) => !["claude", "codex", "grok", "antigravity"].includes(provider)),
    clientFactory: (provider, cli, _confinement, accountEnvironment) => {
      if (provider === "codex") return new CodexAppServerClient(cli.executable, 30000);
      if (provider === "grok")
        return requireProviderDriver("grok").createClient(cli, GROK_REQUEST_TIMEOUT_MS, NO_PROVIDER_CREDENTIALS);
      if (provider === "antigravity")
        return requireProviderDriver("antigravity").createClient(cli, 30_000, NO_PROVIDER_CREDENTIALS);
      const client = new ClaudeStandIn(cli, accountEnvironment);
      clients.push(client);
      return client;
    },
  });
  service.on("event", (event) => events.push(event));
  return { store, mailbox, service };
}

let { store, mailbox, service } = startService();

function agentOf(agentId: string) {
  const agent = store.list().find((candidate) => candidate.id === agentId);
  assert.ok(agent, `Agent ${agentId} exists.`);
  return agent;
}

function errorsFor(agentId: string, since: number) {
  return events.slice(since).filter((event) => event.type === "error" && event.agentId === agentId);
}

function usageLimitNotices(agentId: string, since: number) {
  return events.slice(since).filter((event) => event.type === "usage-limit-reached" && event.agentId === agentId);
}

async function submit(agentId: string, text: string, paths: string[] = []) {
  const drafts = await runCauseEffect(mailbox.prepareAttachments(paths));
  const attachmentDraftIds = drafts.map(({ id }) => id);
  const { deliveries } = await runCauseEffect(service.sendMessage({ text, attachmentDraftIds, agentId }));
  const [delivery] = deliveries;
  assert.ok(delivery?.id, "The service accepted a delivery.");
  return delivery.id;
}

async function send(agentId: string, text: string, sourcePaths?: string[]) {
  const deliveryId = await submit(agentId, text, sourcePaths);
  const status = await waitFor(`"${text}" to end`, () => {
    const value = mailbox.getDelivery(deliveryId)?.delivery.status;
    return value === "completed" || value === "failed" ? value : null;
  });
  const { error = null } = mailbox.getDelivery(deliveryId)?.delivery ?? {};
  return { deliveryId, status, error };
}

function modelName(model: string): string {
  return service.listModels().find((option) => option.provider === "claude" && option.id === model)?.name ?? model;
}

async function markers(agentId: string, itemType: string) {
  const snapshot = await runCauseEffect(service.readConversation(agentId));
  return snapshot.messages.filter((message) => message.itemType === itemType).map((message) => message.text);
}

function taskMarkers(agentId: string, taskId: string, itemType: string) {
  return service
    .readTask(agentId, taskId)
    .messages.filter((message) => message.itemType === itemType)
    .map((message) => message.text);
}

let toolCalls = 0;
async function callTool(tool: string, args: unknown) {
  const client = clients.at(-1);
  assert.ok(client, "The service made a Claude client.");
  const thread = client.lastThread;
  assert.ok(thread, "A turn ran.");
  const id = `e2e-tool-${++toolCalls}`;
  client.emit("request", {
    id,
    method: "item/tool/call",
    params: { threadId: thread, turnId: "e2e-turn", callId: id, namespace: "openbot", tool, arguments: args },
  });
  const answer = await waitFor(`${tool} to answer`, () => client.toolAnswers.get(id));
  assert.ok(isDynamicRecord(answer) && Array.isArray(answer.contentItems), `${tool} answers with content.`);
  const item = answer.contentItems[0];
  assert.ok(isDynamicRecord(item) && typeof item.text === "string", `${tool} answers with text.`);
  return { success: answer.success === true, text: item.text };
}

async function check(name: string, run: () => Promise<unknown>) {
  const detail = await run();
  report.checks.push({ name, passed: true, detail });
}

async function restart(providerAccounts?: InstanceType<typeof ProviderAccountStore>) {
  await runCauseEffect(service.stop());
  ({ store, mailbox, service } = startService(providerAccounts));
  await runCauseEffect(service.initialize());
}

async function createCodex(name: string, backupModels?: AgentBackupModels) {
  const profile = {
    name,
    avatarSeed: randomUUID(),
    avatarHue: null,
    description: "Checks usage-limit continuation.",
  };
  const { id } = await runCauseEffect(
    service.createAgent({
      ...profile,
      model: CODEX_MODEL,
      provider: "codex",
      initialMessage: "Hello.",
    }),
  );
  await waitFor(`${name} to finish its greeting`, () => {
    const { deliveries } = service.listQueue(id);
    return !deliveries.some(({ status }) => status !== "completed");
  });
  if (backupModels !== undefined) {
    await runCauseEffect(service.updateAgent({ backupModels, agentId: id }));
  }
  return agentOf(id);
}

const automaticBackups: AgentBackupModels = {
  order: [PRIMARY, BACKUP].map((model) => ({ provider: "claude" as const, model })),
  automatic: true,
};

function observeAttempts() {
  const work = () => readLog<{ caseId: string; step: string }>(workLog);
  const codex = () => readLog<CodexTurn>(codexLog);
  const after = <T>(read: () => T[]) => {
    const count = read().length;
    return () => read().slice(count);
  };
  const attempts = after(turns);
  const actions = after(work);
  return {
    since: events.length,
    codex: after(codex),
    attempts,
    models: () => attempts().map(({ model }) => model),
    actions,
    expectFinished(caseId: string) {
      const expected = ["checkpoint", "final"].map((step) => ({ caseId, step }));
      assert.deepEqual(actions(), expected, "The backup finishes the work without repeating the checkpoint.");
    },
  };
}

async function failoverScenario(name: string) {
  await restart();
  const agent = await createCodex(name, automaticBackups);
  return { agent, trace: observeAttempts() };
}

async function assignChannelWork(agentId: string, name: string, text: string) {
  const author = { id: "local", name: "Alex" };
  const draft = {
    name,
    title: "",
    instructions: "Complete the requested steps.",
    leadAgentId: agentId,
    members: [{ agentId }],
  };
  const channelId = randomUUID();
  const operation = () => ({ channelId, operationId: randomUUID() });
  await runCauseEffect(service.channels.command({ ...operation(), type: "save", draft }, author));
  const recipient = { recipientAgentId: agentId, replyToMessageId: null, attachmentDraftIds: [] };
  await runCauseEffect(service.channels.command({ ...operation(), type: "send", text, ...recipient }, author));
  return channelId;
}

async function completedChannelTask(channel: string) {
  const tasks = () => service.channels.store.tasks(channel);
  const endStates = new Set(["completed", "failed", "paused", "cancelled"]);
  const task = await waitFor("the assigned channel work to finish", () =>
    tasks().find((item) => endStates.has(item.state)),
  );
  if (task.state !== "completed") {
    const attempts = service.channels.store
      .assignments(channel)
      .map(({ deliveryId }) => (deliveryId ? mailbox.getDelivery(deliveryId)?.delivery.status : "unassigned"));
    assert.fail(`The task ended in state ${task.state}. Delivery states were ${attempts.join(", ")}.`);
  }
  assert.equal(tasks().length, 1, "The original channel task must survive the model switch.");
  return task;
}

function requireContinuation(input: string | undefined, ...parts: string[]) {
  assert.ok(input, "The backup received the request.");
  for (const part of ["Continue the unfinished task", ...parts]) {
    assert.ok(input.includes(part), `Missing continuation detail: ${part}`);
  }
}

async function verifyHistoryKeepsRequests(agentId: string) {
  const { threadId } = await runCauseEffect(service.readConversation(agentId));
  assert.ok(threadId, "The public conversation has a thread.");
  const readTranscript = () => {
    const requests: { id: string; text: string }[] = [];
    const replies: string[] = [];
    for (const { id, author, text, itemType } of database.readConversation(agentId, threadId).messages) {
      if (author === "user") requests.push({ id, text });
      if (author === "assistant" && itemType === "agentMessage") replies.push(text);
    }
    requests.sort((a, b) => a.id.localeCompare(b.id));
    return { requests, replies };
  };
  const before = readTranscript();
  const client = clients.at(-1);
  const sessions = database.listProviderSessions(threadId);
  const session = sessions.find(({ state }) => state === "active");
  assert.ok(client, "Claude must still be connected.");
  assert.ok(session, "The current provider session is available.");
  const context = {
    publicThreadId: threadId,
    agentId,
    database,
    cwd: agentOf(agentId).workspacePath,
    sessionId: session.id,
    externalSessionId: session.externalSessionId,
  };
  const imported = await runCauseEffect(
    importProviderHistory({
      ...context,
      provider: "claude",
      readHistory: client.readHistory.bind(client),
      findDelivery: mailbox.deliveryForProviderMessage.bind(mailbox, context.agentId),
      findMessageDelivery(messageId) {
        return mailbox.deliveryForMessage(messageId, context.agentId);
      },
      redactModelText: redactPostText,
      quietRoutineDelivery: () => false,
    }),
  );
  assert.ok(
    imported.turns > 0 || database.providerHistoryImport(session.id)?.state === "complete",
    "The provider's saved transcript was read and imported.",
  );
  const after = readTranscript();
  assert.deepEqual(after, before, "Import preserves user requests and all assistant replies.");
  const distinct = new Set(after.requests.map(({ text }) => text));
  assert.equal(distinct.size, after.requests.length, "Each user request appears only once.");
}

try {
  await runCauseEffect(service.initialize());
  const create = (name: string) =>
    runCauseEffect(
      service.createAgent({
        name,
        description: "Checks backup models.",
        avatarSeed: name.toLowerCase(),
        avatarHue: null,
        initialMessage: "Hello.",
        provider: "claude",
        model: PRIMARY,
      }),
    );
  const mover = await create("Mover");
  const stayer = await create("Stayer");
  await waitFor(
    "the first turns to end",
    () =>
      turns().length >= 2 &&
      !service
        .listQueue(mover.id)
        .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status)) &&
      !service
        .listQueue(stayer.id)
        .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status)),
  );
  await runCauseEffect(
    service.updateAgent({
      agentId: mover.id,
      backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
    }),
  );
  await runCauseEffect(service.updateAgent({ agentId: mover.id, fastMode: true }));
  failing([PRIMARY]);

  let providerErrorText = "";
  await check("an agent with no backup models fails as before", async () => {
    const since = events.length;
    const outcome = await send(stayer.id, "work");
    assert.equal(outcome.status, "failed", "The turn fails.");
    assert.equal(agentOf(stayer.id).model, PRIMARY, "The agent stays on its own model.");
    const shown = errorsFor(stayer.id, since);
    assert.ok(shown.length > 0, "The error shows.");
    const first = shown[0];
    providerErrorText = first?.type === "error" ? first.message.trim() : "";
    assert.ok(providerErrorText, "The error has a text.");
    return outcome;
  });
  const switchedForError = () => sourceText("status.agent.modelSwitchedForError", { model: modelName(BACKUP) });
  const switchErrorsFor = (agentId: string, since: number) =>
    events.slice(since).filter((event) => event.type === "model-switch-error" && event.agentId === agentId);
  const returnTimes = (agentId: string, since: number) =>
    events
      .slice(since)
      .flatMap((event) =>
        event.type === "model-switch-error" && event.agentId === agentId ? [event.returnsInMinutes] : [],
      );

  await check("a provider error moves the agent to its backup model", async () => {
    const since = events.length;
    const before = turns().length;
    const outcome = await send(mover.id, "work");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    const agent = agentOf(mover.id);
    assert.equal(agent.model, BACKUP, "The agent is on the backup model.");
    assert.equal(agent.usageLimitReturn?.model, PRIMARY, "The agent keeps its own model to go back to.");
    assert.equal(agent.usageLimitReturn?.cause, "provider-error", "The return names the provider error.");
    assert.deepEqual(errorsFor(mover.id, since), [], "No error shows for the moved turn.");
    const notes = await markers(mover.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
    assert.deepEqual(notes, [switchedForError()], "The switch note stays as before.");
    const switchErrors = switchErrorsFor(mover.id, since);
    assert.deepEqual(
      switchErrors,
      [
        {
          type: "model-switch-error",
          agentId: mover.id,
          model: modelName(BACKUP),
          reason: providerErrorText,
          returnsInMinutes: 10,
        },
      ],
      "The switch sends the provider error and the return time for the toast.",
    );
    await verifyHistoryKeepsRequests(mover.id);
    return { ran, notes, switchErrors };
  });

  await check("read_agent shows that a provider error moved the agent", async () => {
    const read = await callTool("read_agent", { agentId: mover.id });
    assert.ok(read.success, read.text);
    const setup = JSON.parse(read.text);
    assert.equal(setup.model, BACKUP, "read_agent shows the backup model.");
    assert.equal(setup.usageLimitReturn?.model, PRIMARY, "read_agent names the model to go back to.");
    assert.equal(setup.usageLimitReturn?.cause, "provider-error", "read_agent names the provider error.");
    return { model: setup.model, usageLimitReturn: setup.usageLimitReturn };
  });

  const effortOnBackup = await (async () => {
    const efforts = (model: AgentModelId) =>
      service.listModels().find((option) => option.provider === "claude" && option.id === model)
        ?.supportedReasoningEfforts ?? [];
    const effort = efforts(PRIMARY).find(
      (one) => one !== agentOf(mover.id).reasoningEffort && efforts(BACKUP).includes(one),
    );
    assert.ok(effort, "The own model and the backup share another effort.");
    await check("an effort chosen on the backup model is the effort to go back with", async () => {
      const update = await callTool("update_profile", { agentId: mover.id, reasoningEffort: effort });
      assert.ok(update.success, update.text);
      const agent = agentOf(mover.id);
      assert.equal(agent.model, BACKUP, "The agent stays on the backup model.");
      assert.equal(agent.reasoningEffort, effort, "The backup model takes the chosen effort.");
      assert.equal(agent.usageLimitReturn?.model, PRIMARY, "The agent keeps its own model to go back to.");
      assert.equal(agent.usageLimitReturn?.reasoningEffort, effort, "The own model goes back with the chosen effort.");
      return { effort };
    });
    await check("a speed chosen on the backup model is the speed to go back with", async () => {
      assert.equal(agentOf(mover.id).usageLimitReturn?.fastMode, true, "The own model was on Fast before the move.");
      await runCauseEffect(service.updateAgent({ agentId: mover.id, fastMode: false }));
      const agent = agentOf(mover.id);
      assert.equal(agent.fastMode, false, "The backup model takes the Standard speed.");
      assert.equal(agent.usageLimitReturn?.fastMode, undefined, "The own model goes back at the Standard speed.");
      return { usageLimitReturn: agent.usageLimitReturn };
    });
    return effort;
  })();

  await check("after a restart the agent goes back to its own model", async () => {
    await runCauseEffect(service.stop());
    failing([]);
    ({ store, mailbox, service } = startService());
    await runCauseEffect(service.initialize());
    const before = turns().length;
    const outcome = await send(mover.id, "again");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.deepEqual(
      turns()
        .slice(before)
        .map((turn) => turn.model),
      [PRIMARY],
      "The message runs on the own model.",
    );
    const agent = agentOf(mover.id);
    assert.equal(agent.model, PRIMARY, "The agent is back on its own model.");
    assert.equal(agent.reasoningEffort, effortOnBackup, "The agent keeps the effort chosen on the backup.");
    assert.equal(agent.fastMode, false, "The agent keeps the Standard speed chosen on the backup.");
    assert.equal(agent.usageLimitReturn, undefined, "Nothing is left to go back to.");
    const notes = await markers(mover.id, MODEL_SWITCH_ITEM_TYPES["provider-error-ended"]);
    assert.deepEqual(notes, [sourceText("status.agent.modelReturnedAfterError", { model: modelName(PRIMARY) })]);
    return { notes };
  });

  const withBackup = async (name: string) => {
    const agent = await create(name);
    await waitFor(`the first turn of ${name} to end`, () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
      }),
    );
    return agent;
  };

  await check("a turn that wrote text continues on the backup model", async () => {
    const continuer = await withBackup("Continuer");
    failing([PRIMARY]);
    const since = events.length;
    const before = turns().length;
    const outcome = await send(continuer.id, "act-then-fail");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.deepEqual(returnTimes(continuer.id, since), [10], "The toast gives the return time also after work.");
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    assert.ok(ran[1]?.input.includes("Continue the unfinished task"), "The backup continues the work.");
    assert.equal(agentOf(continuer.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(continuer.id, since), [], "No error shows for the moved turn.");
    const shown = (await runCauseEffect(service.readConversation(continuer.id))).messages
      .filter((message) => message.text.trim())
      .slice(-4)
      .map((message) => message.text);
    assert.deepEqual(
      shown,
      ["act-then-fail", "Partial answer.", switchedForError(), "Done."],
      "The chat shows the stopped text, the switch and then the backup's answer.",
    );
    failing([]);
    await restart();
    return { ran: ran.map((turn) => turn.model), shown };
  });

  await check("a request that the model refuses before work moves the agent to its backup model", async () => {
    const refused = await withBackup("Refuser");
    const since = events.length;
    const before = turns().length;
    const outcome = await send(refused.id, "refused-request");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    assert.equal(agentOf(refused.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(refused.id, since), [], "No error shows for the moved turn.");
    await restart();
    return { ran: ran.map((turn) => turn.model) };
  });

  await check("a model that the account cannot use moves the agent to its backup model", async () => {
    const denied = await withBackup("Denied");
    const since = events.length;
    const before = turns().length;
    const outcome = await send(denied.id, "model-not-offered");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.deepEqual(returnTimes(denied.id, since), [undefined], "A model that is not offered gives no return time.");
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    assert.equal(agentOf(denied.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(denied.id, since), [], "No error shows for the moved turn.");
    await restart();
    return { ran: ran.map((turn) => turn.model) };
  });

  await check("a model that the account cannot use shows the error with no backup model", async () => {
    const lone = await create("Unbacked");
    await waitFor("the first turn of Unbacked to end", () =>
      service.listQueue(lone.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const since = events.length;
    const outcome = await send(lone.id, "model-not-offered");
    assert.equal(outcome.status, "failed", "The message fails.");
    assert.equal(agentOf(lone.id).model, PRIMARY, "The agent keeps its model.");
    assert.ok(
      errorsFor(lone.id, since).some((event) => JSON.stringify(event).includes("may not have access")),
      "The provider's reason shows.",
    );
    await restart();
    return { status: outcome.status };
  });

  await check("a model switch that the provider refuses at a limit moves the agent to its backup model", async () => {
    const switcher = await withBackup("Switcher");
    failing([PRIMARY]);
    const moved = await send(switcher.id, "work");
    assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
    assert.equal(agentOf(switcher.id).model, BACKUP, "The provider error moved the agent to its backup.");
    failing([]);
    refuseModelSwitch([PRIMARY]);
    await runCauseEffect(service.updateAgent({ agentId: switcher.id, provider: "claude", model: PRIMARY }));
    const since = events.length;
    const before = turns().length;
    const results = [];
    for (const text of ["first after the switch", "second after the switch"]) {
      const outcome = await send(switcher.id, text);
      assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
      results.push(outcome);
    }
    const ran = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(ran, [BACKUP, BACKUP], "The backup answers each message.");
    assert.equal(agentOf(switcher.id).model, BACKUP, "The agent is on its backup model.");
    assert.equal(agentOf(switcher.id).usageLimitReturn?.model, PRIMARY, "The agent keeps its own model to go back to.");
    assert.deepEqual(errorsFor(switcher.id, since), [], "No error shows for the refused switch.");
    const switchErrors = switchErrorsFor(switcher.id, since);
    assert.equal(switchErrors.length, 1, "The refused switch sends its error for the toast.");
    const switchError = switchErrors[0];
    assert.ok(
      switchError?.type === "model-switch-error" && switchError.reason.length > 0,
      "The toast event has the refusal text.",
    );
    assert.equal(switchError.returnsInMinutes, undefined, "A refused model gives no return time.");
    refuseModelSwitch([]);
    await restart();
    return { ran, results, switchErrors };
  });

  await check(
    "a channel task whose model switch the provider refuses at a limit runs on the backup model",
    async () => {
      const switcher = await withBackup("ChannelSwitcher");
      failing([PRIMARY]);
      const moved = await send(switcher.id, "work");
      assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
      assert.equal(agentOf(switcher.id).model, BACKUP, "The provider error moved the agent to its backup.");
      failing([]);
      const channelId = randomUUID();
      const actor = { id: "local", name: "Alex" };
      await runCauseEffect(
        service.channels.command(
          {
            type: "save",
            operationId: randomUUID(),
            channelId,
            draft: {
              name: "Refused switch",
              title: "",
              instructions: "Finish the assigned work.",
              members: [{ agentId: switcher.id }],
              leadAgentId: switcher.id,
            },
          },
          actor,
        ),
      );
      const assign = async (text: string) => {
        const known = new Set(service.channels.store.tasks(channelId).map((task) => task.id));
        await runCauseEffect(
          service.channels.command(
            {
              type: "send",
              operationId: randomUUID(),
              channelId,
              text,
              recipientAgentId: switcher.id,
              replyToMessageId: null,
              attachmentDraftIds: [],
            },
            actor,
          ),
        );
        return waitFor(`the channel task "${text}" to end`, () =>
          service.channels.store
            .tasks(channelId)
            .find((task) => !known.has(task.id) && ["completed", "failed", "paused", "cancelled"].includes(task.state)),
        );
      };
      const first = await assign("channel work on the backup");
      assert.equal(first.state, "completed", `The first channel task completes: ${first.error}`);
      refuseModelSwitch([PRIMARY]);
      await runCauseEffect(service.updateAgent({ agentId: switcher.id, provider: "claude", model: PRIMARY }));
      const before = turns().length;
      const task = await assign("channel work after the refused switch");
      assert.equal(task.state, "completed", `The channel task completes: ${task.error}`);
      const ran = turns()
        .slice(before)
        .filter((turn) => turn.input.includes("channel work after the refused switch"))
        .map((turn) => turn.model);
      assert.deepEqual(ran, [BACKUP], "The backup runs the channel task.");
      assert.equal(agentOf(switcher.id).model, BACKUP, "The agent is on its backup model.");
      failing([BACKUP]);
      const held = await assign("channel work that holds the backup");
      assert.equal(held.state, "failed", "The backup fails and is held.");
      await runCauseEffect(service.updateAgent({ agentId: switcher.id, provider: "claude", model: PRIMARY }));
      const beforeBlocked = turns().length;
      const blocked = await assign("channel work with no ready backup");
      assert.equal(blocked.state, "failed", "The channel task fails.");
      assert.equal(
        blocked.error,
        sourceText("error.agent.backupModelsAtLimit"),
        "The task says why no backup runs it.",
      );
      assert.equal(turns().length, beforeBlocked, "No model runs the task.");
      failing([]);
      refuseModelSwitch([]);
      await restart();
      return { ran, state: task.state, held: held.error, blocked: blocked.error };
    },
  );

  await check("a model switch that the provider refuses at a limit shows the error with no backup model", async () => {
    const lone = await create("Lone");
    await waitFor("the first turn of Lone to end", () =>
      service.listQueue(lone.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    refuseModelSwitch([BACKUP]);
    await runCauseEffect(service.updateAgent({ agentId: lone.id, provider: "claude", model: BACKUP }));
    const since = events.length;
    const before = turns().length;
    const outcome = await send(lone.id, "no backup to take it");
    assert.equal(outcome.status, "failed", "The message fails.");
    assert.equal(outcome.error, REFUSED_MODEL_SWITCH, "The provider's reason shows.");
    assert.equal(turns().length, before, "No model runs the message.");
    assert.equal(agentOf(lone.id).model, BACKUP, "The agent keeps the chosen model.");
    assert.ok(errorsFor(lone.id, since).length > 0, "The error shows.");
    refuseModelSwitch([]);
    await restart();
    return { status: outcome.status };
  });

  await check("a request that the model refuses after it wrote text shows the error", async () => {
    const refused = await withBackup("Halfway");
    const since = events.length;
    const before = turns().length;
    const outcome = await send(refused.id, "refused-request-after-work");
    assert.equal(outcome.status, "failed", "The turn fails.");
    assert.deepEqual(
      turns()
        .slice(before)
        .map((turn) => turn.model),
      [PRIMARY],
      "No backup runs the work again.",
    );
    assert.equal(agentOf(refused.id).model, PRIMARY, "The agent stays on its own model.");
    assert.ok(errorsFor(refused.id, since).length > 0, "The error shows.");
    await restart();
    return { status: outcome.status };
  });

  await check("a spending limit after the agent wrote text continues on the backup model", async () => {
    const spender = await withBackup("Spender");
    const since = events.length;
    const before = turns().length;
    const outcome = await send(spender.id, "spend-cap-after-work");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    assert.ok(ran[1]?.input.includes("Continue the unfinished task"), "The backup continues the work.");
    assert.equal(agentOf(spender.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(spender.id, since), [], "No error shows for the moved turn.");
    const shown = (await runCauseEffect(service.readConversation(spender.id))).messages
      .filter((message) => message.text.trim())
      .slice(-4)
      .map((message) => message.text);
    assert.deepEqual(
      shown,
      ["spend-cap-after-work", "Partial answer.", switchedForError(), "Done."],
      "The chat shows the stopped text, the switch and then the backup's answer.",
    );
    await restart();
    return { ran: ran.map((turn) => turn.model), shown };
  });

  await check("a routine run that a spending limit stopped after work finishes on the backup model", async () => {
    const runner = await withBackup("RoutineSpender");
    const since = events.length;
    const before = turns().length;
    const routine = service.createRoutine({
      agentId: runner.id,
      name: "Spend cap check",
      instruction: "spend-cap-after-work: check the build and report.",
      active: false,
      timezone: "UTC",
      schedule: { kind: "daily", time: "09:00" },
      runIn: "thread",
    });
    await runCauseEffect(service.testRoutine({ agentId: runner.id, routineId: routine.id }));
    const status = await waitFor("the routine run to end", () => {
      const run = service.listRoutineRuns({ agentId: runner.id, routineId: routine.id })[0]?.status;
      return run && run !== "running" && run !== "queued" ? run : null;
    });
    assert.equal(status, "succeeded", "The routine run succeeds on the backup.");
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The run started once on the own model and finished on the backup.",
    );
    assert.ok(ran[1]?.input.includes("Continue the unfinished task"), "The backup continues the run.");
    assert.equal(agentOf(runner.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(runner.id, since), [], "No error shows for the moved run.");
    await restart();
    return { status, ran: ran.map((turn) => turn.model) };
  });

  await check("a spending limit after the agent wrote text shows the error with no backup model", async () => {
    const lone = await create("SpentAlone");
    await waitFor("the first turn of SpentAlone to end", () =>
      service.listQueue(lone.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const since = events.length;
    const before = turns().length;
    const outcome = await send(lone.id, "spend-cap-after-work");
    assert.equal(outcome.status, "failed", "The message fails.");
    assert.deepEqual(
      turns()
        .slice(before)
        .map((turn) => turn.model),
      [PRIMARY],
      "No other model runs the work.",
    );
    assert.equal(agentOf(lone.id).model, PRIMARY, "The agent keeps its model.");
    assert.ok(errorsFor(lone.id, since).length > 0, "The error shows.");
    await restart();
    return { status: outcome.status };
  });

  await check("a turn that wrote text before a dropped connection continues on the backup model", async () => {
    const dropper = await withBackup("Dropper");
    failing([PRIMARY]);
    const since = events.length;
    const before = turns().length;
    const outcome = await send(dropper.id, "drop-then-fail");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The message ran on the own model, then on the backup.",
    );
    assert.ok(ran[1]?.input.includes("Continue the unfinished task"), "The backup continues the work.");
    assert.equal(agentOf(dropper.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(dropper.id, since), [], "No error shows for the moved turn.");
    failing([]);
    await restart();
    return { ran: ran.map((turn) => turn.model) };
  });

  await check(
    "an agent that moves because of an account error of another agent gets no error of that agent",
    async () => {
      const failer = await withBackup("Failer");
      const follower = await withBackup("Follower");
      const since = events.length;
      failing([]);
      const moved = await send(failer.id, "model-not-offered");
      assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
      const before = turns().length;
      const followed = await send(follower.id, "work");
      assert.equal(followed.status, "completed", `The message completes: ${followed.error}`);
      assert.deepEqual(
        turns()
          .slice(before)
          .map((turn) => turn.model),
        [BACKUP],
        "The other agent runs on its backup during the hold.",
      );
      assert.equal(agentOf(follower.id).model, BACKUP, "The other agent is on its backup model.");
      assert.equal(switchErrorsFor(failer.id, since).length, 1, "The failed agent sends its error for the toast.");
      assert.deepEqual(switchErrorsFor(follower.id, since), [], "The other agent gets no error of the failed agent.");
      await restart();
      return { failer: switchErrorsFor(failer.id, since), follower: switchErrorsFor(follower.id, since) };
    },
  );

  const switchedForNoAnswer = () =>
    sourceText("status.agent.modelSwitchedForNoAnswer", { previous: modelName(PRIMARY), model: modelName(BACKUP) });
  for (const [kind, name, text, note] of [
    ["a provider error", "Overload", "work", switchedForError],
    ["an empty answer", "Silence", "no-answer-at-all", switchedForNoAnswer],
  ] as const) {
    await check(`${kind} of one agent does not move another agent`, async () => {
      const failer = await withBackup(`${name}Alone`);
      const other = await withBackup(`${name}Beside`);
      const since = events.length;
      const runs = async (agentId: string, message: string) => {
        const before = turns().length;
        const outcome = await send(agentId, message);
        assert.equal(outcome.status, "completed", `"${message}" completes: ${outcome.error}`);
        return turns()
          .slice(before)
          .map((turn) => turn.model);
      };
      failing(text === "work" ? [PRIMARY] : []);
      assert.deepEqual(await runs(failer.id, text), [PRIMARY, BACKUP], "The message moves to the backup.");
      failing([]);
      const notes = await markers(failer.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
      assert.deepEqual(notes, [note()], "The chat says why the agent switched.");
      assert.deepEqual(returnTimes(failer.id, since), [10], "The toast says when the agent goes back.");
      assert.deepEqual(await runs(other.id, "work beside it"), [PRIMARY], "The other agent keeps its own model.");
      assert.deepEqual(
        await markers(other.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]),
        [],
        "The other agent shows no switch.",
      );
      assert.deepEqual(service.getRuntimeSnapshot().failedModels, [], "Other chats do not show the model as failed.");
      assert.deepEqual(
        service.getRuntimeSnapshot().agentFailedModels,
        [{ agentId: failer.id, provider: "claude", model: PRIMARY }],
        "The settings of the failed agent show the model as failed.",
      );
      assert.deepEqual(
        await runs(failer.id, "during the hold"),
        [BACKUP],
        "A good answer of the other agent does not end the hold.",
      );
      await runCauseEffect(service.deleteAgent(failer.id));
      assert.deepEqual(service.getRuntimeSnapshot().agentFailedModels, [], "A deleted agent leaves the list.");
      await restart();
      return { notes };
    });
  }

  await check("a rate limit that waits for a held backup names a provider error and its reason", async () => {
    const holder = await create("Holder");
    await waitFor("the first turn of Holder to end", () =>
      service.listQueue(holder.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: holder.id,
        provider: "claude",
        model: BACKUP,
        backupModels: { automatic: true, order: [{ provider: "claude", model: PRIMARY }] },
      }),
    );
    const held = await send(holder.id, "rate-limit-backup");
    assert.equal(held.status, "completed", `The message completes: ${held.error}`);
    assert.equal(agentOf(holder.id).model, PRIMARY, "The rate limit put the backup model on hold for all agents.");
    const waiter = await withBackup("Waiter");
    const neighbor = await withBackup("Neighbor");
    const pairedAt = events.length;
    const hold = "rate-limit-hold rate-limit-pair";
    const [receipt, neighborReceipt] = await Promise.all([
      runCauseEffect(service.sendMessage({ agentId: waiter.id, text: hold })),
      runCauseEffect(service.sendMessage({ agentId: neighbor.id, text: hold })),
    ]);
    const neighborDeliveryId = neighborReceipt.deliveries[0]?.id;
    assert.ok(neighborDeliveryId, "The message of the other agent has a delivery.");
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, "The message has a delivery.");
    await waitFor(
      "the rate limit to hold the message for the backup",
      () =>
        [deliveryId, neighborDeliveryId].every((id) => mailbox.getDelivery(id)?.delivery.status === "queued") &&
        service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === waiter.id),
    );
    const since = events.length;
    await runCauseEffect(
      service.updateAgent({ agentId: waiter.id, provider: "claude", model: BACKUP, leaveUsageLimit: true }),
    );
    const agent = agentOf(waiter.id);
    assert.equal(agent.model, BACKUP, "The agent is on its backup model.");
    assert.equal(agent.usageLimitReturn?.model, PRIMARY, "The agent keeps its own model to go back to.");
    assert.equal(agent.usageLimitReturn?.cause, "backup-wait", "The return names the wait for the backup.");
    const notes = await markers(waiter.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
    assert.deepEqual(notes, [switchedForError()], "The note names a provider error, not a usage limit.");
    assert.deepEqual(await markers(waiter.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]), []);
    const switchErrors = switchErrorsFor(waiter.id, since);
    assert.equal(switchErrors.length, 1, "The switch sends the rate limit for the toast.");
    const switchError = switchErrors[0];
    assert.ok(
      switchError?.type === "model-switch-error" && switchError.reason.includes("rate limit"),
      `The toast event has the provider text: ${JSON.stringify(switchError)}`,
    );
    await waitFor("the other agent to move to the backup", () => agentOf(neighbor.id).model === BACKUP);
    const neighborErrors = await waitFor("the rate limit of the other agent", () => {
      const sent = switchErrorsFor(neighbor.id, pairedAt);
      return sent.length > 0 && sent;
    });
    assert.equal(neighborErrors.length, 1, "Each agent on the shared hold sends its own error for the toast.");
    const statuses = await waitFor("both held messages to end", () => {
      const ended = [deliveryId, neighborDeliveryId].map((id) => mailbox.getDelivery(id)?.delivery.status);
      return ended.every((value) => value === "completed" || value === "failed") && ended;
    });
    assert.deepEqual(statuses, ["completed", "completed"], "The backup answers both messages.");
    await restart();
    return { notes, switchErrors, neighborErrors, statuses };
  });

  await check("a thread turn moves to the backup model", async () => {
    const threader = await withBackup("Threader");
    failing([PRIMARY]);
    const before = turns().length;
    const task = await runCauseEffect(service.startTask({ agentId: threader.id, text: "work" }));
    await waitFor("the thread to complete on the backup", () =>
      service.readTask(threader.id, task.id).messages.some((message) => message.text === "Done."),
    );
    const ran = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(ran, [PRIMARY, BACKUP], "The thread ran on the own model, then on the backup.");
    assert.equal(agentOf(threader.id).model, BACKUP, "The agent is on the backup model.");
    const switched = sourceText("status.agent.modelSwitchedForError", { model: modelName(BACKUP) });
    const taskNotes = taskMarkers(threader.id, task.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
    assert.deepEqual(taskNotes, [switched], "The stopped thread shows the switch.");
    assert.deepEqual(await markers(threader.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]), [switched]);
    failing([]);
    await restart();
    return { taskId: task.id, ran, taskNotes };
  });

  await check("a WhatsApp conversation turn moves to the backup model", async () => {
    const replier = await withBackup("Replier");
    failing([PRIMARY]);
    const since = events.length;
    const before = turns().length;
    const ends: { status: string; answer: string | null }[] = [];
    const stopListening = service.messaging.onActivity((activity) => {
      if (activity.type === "finished" && activity.link.platformChannelId === "failover@g.us")
        ends.push({ status: activity.status, answer: activity.answer });
    });
    try {
      const connection = service.messaging.store.ensureConnection("whatsapp", "48100000000", "Phone");
      service.messaging.store.updateConnection(connection.connectionId, { enabled: true });
      const received = await runCauseEffect(
        service.messaging.receive({
          connectionId: connection.connectionId,
          agentId: replier.id,
          platformChannelId: "failover@g.us",
          threadKey: "failover",
          isDirect: false,
          title: "Group",
          text: "work",
          sourcePaths: [],
          origin: { authorId: "48200000000", authorName: "Client", platformMessageId: "failover-message" },
          idempotencyKey: "whatsapp:failover",
        }),
      );
      assert.equal(received.status, "queued");
      const linkId = received.status === "queued" ? received.link.linkId : "";
      await waitFor("the conversation's request to end", () => ends.length > 0);
      await waitFor(
        "the conversation's requests to settle",
        () => mailbox.unresolvedMessagingDeliveries(linkId).length === 0,
      );
    } finally {
      stopListening();
    }
    const ran = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(ran, [PRIMARY, BACKUP], "The message ran on the own model, then on the backup.");
    assert.deepEqual(ends, [{ status: "completed", answer: "Done." }], "The conversation gets the backup's answer.");
    assert.equal(agentOf(replier.id).model, BACKUP, "The agent is on the backup model.");
    assert.deepEqual(errorsFor(replier.id, since), [], "No error shows for the moved turn.");
    failing([]);
    await restart();
    return { ran, ends };
  });

  await check("a thread turn that wrote text continues on the backup model", async () => {
    const threader = await withBackup("Weaver");
    failing([PRIMARY]);
    const before = turns().length;
    const task = await runCauseEffect(service.startTask({ agentId: threader.id, text: "act-then-fail" }));
    await waitFor("the thread with work to complete on the backup", () =>
      service.readTask(threader.id, task.id).messages.some((message) => message.text === "Done."),
    );
    const order = () =>
      service
        .readTask(threader.id, task.id)
        .messages.filter((message) => message.author !== "system" && message.text.trim())
        .map((message) => message.text);
    const expected = ["act-then-fail", "Partial answer.", "Done."];
    assert.deepEqual(order(), expected, "The thread shows the stopped text, then the backup's answer.");
    assert.ok(turns().slice(before).at(-1)?.input.includes("Continue the unfinished task"));
    failing([]);
    await restart();
    assert.deepEqual(order(), expected, "The thread keeps the order after a restart.");
    return { taskId: task.id, order: order() };
  });

  async function checkDelivery(agentId: string, deliveryId: string, since: number) {
    const conversation = await runCauseEffect(service.readConversation(agentId));
    const copies = conversation.messages.filter((message) => message.id === deliveryId);
    assert.equal(copies.length, 1, "The conversation has one copy of the request.");
    assert.deepEqual(errorsFor(agentId, since), [], "The backup recovered from the limit.");
    return conversation;
  }

  await check("a usage limit after partial work continues on the backup", async () => {
    const eventsBefore = events.length;
    const trace = observeAttempts();
    const file = join(root, "requirements.txt");
    await writeFile(file, "Check the saved work and complete the last step.\n");
    const outcome = await send(mover.id, "usage-work: record progress before you finish the last step.", [file]);
    const { deliveryId, status, error } = outcome;
    assert.equal(status, "completed", error ?? "Claude must finish the task.");
    const models = trace.models();
    assert.deepEqual(models, [PRIMARY, BACKUP]);
    requireContinuation(trace.attempts().at(-1)?.input, "requirements.txt");
    const { threadId, messages } = await checkDelivery(mover.id, deliveryId, trace.since);
    assert.ok(threadId);
    assert.ok(
      messages.find(({ text }) => text.includes("Checkpoint saved.")),
      "The first answer remains visible.",
    );
    await verifyHistoryKeepsRequests(mover.id);
    const delivery = mailbox.getDelivery(deliveryId);
    assert.ok(delivery?.delivery.turnId);
    const foreign = mailbox.deliveryForProviderMessage(stayer.id, delivery.delivery.turnId);
    assert.equal(foreign, null, "Another agent cannot use this turn to look up the delivery.");
    const note = (await markers(mover.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"])).at(-1);
    assert.equal(note, sourceText("status.agent.modelSwitchedForLimit", { model: modelName(BACKUP) }));
    const switchErrors = switchErrorsFor(mover.id, eventsBefore);
    assert.deepEqual(switchErrors, [], "A usage limit sends no provider error for the toast.");
    return { outcome, models, note };
  });

  for (const [mode, expected] of [
    ["partial", [PRIMARY]],
    ["tool-only", [PRIMARY]],
    ["chain", [PRIMARY, BACKUP]],
    ["chain-empty", [PRIMARY, BACKUP]],
  ] as const) {
    await check(`Codex ${mode} work continues on another provider`, async () => {
      const { agent, trace } = await failoverScenario(`Codex ${mode}`);
      const { since } = trace;
      const name = `${mode}.txt`;
      const file = join(root, name);
      await writeFile(file, "Use the checkpoint and complete one final step.\n");
      const outcome = await send(agent.id, `usage-${mode} case:${mode}`, [file]);
      const { deliveryId, status, error } = outcome;
      assert.equal(status, "completed", error ?? "The backup must finish the request.");
      assert.deepEqual(
        trace.codex().map(({ limited }) => limited),
        [true],
        "Codex reaches its limit once.",
      );
      const backups = trace.models();
      assert.deepEqual(backups, expected);
      const result = `checkpoint-result=${mode}`;
      requireContinuation(trace.attempts().at(-1)?.input, result, name);
      assert.deepEqual(usageLimitNotices(agent.id, since), [], "No notice says that the agent waits.");
      trace.expectFinished(mode);
      await checkDelivery(agent.id, deliveryId, since);
      const current = agentOf(agent.id);
      assert.equal(current.threadId, agent.threadId, "All attempts use the original thread.");
      assert.equal(current.usageLimitReturn?.provider, "codex", "The agent must return to Codex.");
      const saved = mailbox.getDelivery(deliveryId)?.resumeAfterUsageLimit;
      assert.ok(saved?.workSteps.includes(result));
      await verifyHistoryKeepsRequests(agent.id);
      await restart();
      const restored = mailbox.getDelivery(deliveryId);
      assert.ok(restored, "The service restored the delivery.");
      assert.deepEqual(restored.resumeAfterUsageLimit, saved);
      assert.ok(!("resumeAfterUsageLimit" in restored.delivery), "Continuation details stay private.");
      return { outcome, backups, checkpoint: mode };
    });
  }

  await check("a Codex model at capacity moves to the backup model without waiting for its retries", async () => {
    await restart();
    const agent = await createCodex("Codex capacity", automaticBackups);
    const since = events.length;
    const beforeCodex = readLog<CodexTurn>(codexLog).length;
    const beforeClaude = turns().length;
    const outcome = await send(agent.id, "capacity-wait: answer the question.");
    assert.equal(outcome.status, "completed", `The message completes on the backup: ${outcome.error}`);
    assert.equal(readLog<CodexTurn>(codexLog).length, beforeCodex + 1, "Codex gets the message once.");
    assert.deepEqual(
      turns()
        .slice(beforeClaude)
        .map((turn) => turn.model),
      [PRIMARY],
      "The first backup model runs the message.",
    );
    const moved = agentOf(agent.id);
    assert.equal(moved.provider, "claude", "The agent is on its backup model.");
    assert.equal(moved.usageLimitReturn?.provider, "codex", "The agent can go back to its own model.");
    assert.deepEqual(errorsFor(agent.id, since), [], "No capacity notice or error shows.");
    return { outcome, model: moved.model };
  });

  await check("a Codex turn that ends before the capacity hand-off keeps its answer and its model", async () => {
    await restart();
    const agent = await createCodex("Codex capacity race", automaticBackups);
    const since = events.length;
    const beforeClaude = turns().length;
    const outcome = await send(agent.id, "capacity-race: answer the question.");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.equal(turns().length, beforeClaude, "No backup model runs the message.");
    assert.equal(agentOf(agent.id).provider, "codex", "The agent stays on its own model.");
    assert.deepEqual(errorsFor(agent.id, since), [], "No capacity error shows.");
    return outcome;
  });

  await check("a spent balance names the model it left and what to do", async () => {
    await restart();
    const agent = await createCodex("Spent balance", automaticBackups);
    const since = events.length;
    const outcome = await send(agent.id, "usage-spent case:spent");
    assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
    assert.deepEqual(returnTimes(agent.id, since), [undefined], "A spent balance gives no return time.");
    const moved = agentOf(agent.id);
    assert.equal(moved.provider, "claude", "The agent is on its backup model.");
    assert.equal(moved.usageLimitReturn ?? null, null, "The agent does not go back to a spent balance by itself.");
    const spentModel =
      service.listModels().find((option) => option.provider === "codex" && option.id === CODEX_MODEL)?.name ??
      CODEX_MODEL;
    const spent = `ChatGPT · ${spentModel}`;
    const backup = `Claude · ${modelName(moved.model)}`;
    const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
    assert.deepEqual(
      notes,
      [sourceText("status.agent.modelSwitchedForSpentBalance", { previous: spent, model: backup })],
      "The note names the provider and the model on each side of a switch to another provider, and what to do.",
    );
    return { notes };
  });

  await check("a balance-worded limit with a full usage window goes back at the reset", async () => {
    await restart();
    const agent = await createCodex("Window balance", automaticBackups);
    writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + 5));
    try {
      const outcome = await send(agent.id, "usage-empty usage-window-balance case:window-balance");
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      const moved = agentOf(agent.id);
      assert.equal(moved.provider, "claude", "The agent is on its backup model.");
      assert.equal(moved.usageLimitReturn?.provider, "codex", "The agent keeps its own model to go back to.");
      const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
      assert.deepEqual(
        notes,
        [sourceText("status.agent.modelSwitchedForLimit", { model: `Claude · ${modelName(moved.model)}` })],
        "The note names a usage limit, not an empty balance.",
      );
      await waitFor("the agent to go back after the reset", () => agentOf(agent.id).provider === "codex", 90_000);
      const own =
        service.listModels().find((option) => option.provider === "codex" && option.id === CODEX_MODEL)?.name ??
        CODEX_MODEL;
      const ended = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]);
      assert.deepEqual(ended, [sourceText("status.agent.modelReturnedAfterLimit", { model: `ChatGPT · ${own}` })]);
      assert.equal(agentOf(agent.id).usageLimitReturn, undefined, "Nothing is left to go back to.");
      return { notes, ended };
    } finally {
      writeFileSync(usageWindowFile, "");
    }
  });

  await check("after a limit ends, the agent stays on its backup while the usage window is still full", async () => {
    await restart();
    const agent = await createCodex("Window still full", automaticBackups);
    const limitEnd = Math.floor(Date.now() / 1000) + 5;
    writeFileSync(usageWindowFile, String(limitEnd));
    try {
      const sent = send(agent.id, "usage-empty usage-window-balance case:window-still-full");
      await waitFor("the agent to move to its backup", () => agentOf(agent.id).provider === "claude", 30_000);
      const windowEnd = Math.floor(Date.now() / 1000) + 45;
      writeFileSync(usageWindowFile, String(windowEnd));
      const outcome = await sent;
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      const fullRead = await waitFor(
        "a usage read after the limit ended",
        () => readLog<{ at: number; full: boolean }>(usageReadLog).find((read) => read.at >= limitEnd * 1_000 + 30_000),
        90_000,
      );
      assert.equal(fullRead.full, true, "The usage read still shows a full window.");
      const next = await send(agent.id, "Next step case:window-still-full-next");
      assert.equal(next.status, "completed", `The next message completes: ${next.error}`);
      assert.equal(agentOf(agent.id).provider, "claude", "The agent stays on its backup while the window is full.");
      assert.deepEqual(
        await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
        [],
        "The chat does not say that the limit ended.",
      );
      await waitFor(
        "the agent to go back after the window ends",
        () => agentOf(agent.id).provider === "codex",
        120_000,
      );
      const own =
        service.listModels().find((option) => option.provider === "codex" && option.id === CODEX_MODEL)?.name ??
        CODEX_MODEL;
      const ended = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]);
      assert.deepEqual(ended, [sourceText("status.agent.modelReturnedAfterLimit", { model: `ChatGPT · ${own}` })]);
      assert.ok(Date.now() >= windowEnd * 1_000, "The agent goes back only after the usage window ends.");
      return { limitEnd, windowEnd, fullReadAt: fullRead.at, ended };
    } finally {
      writeFileSync(usageWindowFile, "");
    }
  });

  await check(
    "a failed or slow usage read does not bring the agent back and does not stop its backup work",
    async () => {
      await restart();
      const agent = await createCodex("Unread window", automaticBackups);
      writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + 5));
      try {
        const sent = send(agent.id, "usage-empty usage-window-balance case:unread-window");
        await waitFor("the agent to move to its backup", () => agentOf(agent.id).provider === "claude", 30_000);
        const outcome = await sent;
        assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
        writeFileSync(usageReadModeFile, "fail");
        const restartedAt = Date.now();
        await restart();
        const failedRead = await waitFor(
          "a failed usage read after the restart",
          () =>
            readLog<{ at: number; mode: string }>(usageReadLog).find(
              (read) => read.mode === "fail" && read.at >= restartedAt,
            ),
          30_000,
        );
        const afterFail = await send(agent.id, "Next step case:unread-window-next");
        assert.equal(afterFail.status, "completed", `The next message completes: ${afterFail.error}`);
        assert.equal(agentOf(agent.id).provider, "claude", "A failed usage read does not bring the agent back.");
        assert.deepEqual(
          await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
          [],
          "The chat does not say that the limit ended.",
        );
        writeFileSync(usageReadModeFile, "slow");
        const slowStartedAt = Date.now();
        await restart();
        const slowRead = await waitFor(
          "a slow usage read after the next restart",
          () =>
            readLog<{ at: number; mode: string }>(usageReadLog).find(
              (read) => read.mode === "slow" && read.at >= slowStartedAt,
            ),
          30_000,
        );
        const duringRead = await send(agent.id, "Work during the read case:unread-window-during");
        const answeredAt = Date.now();
        assert.equal(duringRead.status, "completed", `The message completes on the backup: ${duringRead.error}`);
        assert.ok(answeredAt < slowRead.at + 15_000, "The backup answers while the usage read still runs.");
        assert.equal(agentOf(agent.id).provider, "claude", "The backup does the work while the usage read runs.");
        await waitFor("the agent to go back after the slow read", () => agentOf(agent.id).provider === "codex", 60_000);
        const own =
          service.listModels().find((option) => option.provider === "codex" && option.id === CODEX_MODEL)?.name ??
          CODEX_MODEL;
        const ended = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]);
        assert.deepEqual(ended, [sourceText("status.agent.modelReturnedAfterLimit", { model: `ChatGPT · ${own}` })]);
        return { failedReadAt: failedRead.at, slowReadAt: slowRead.at, answeredAt, ended };
      } finally {
        writeFileSync(usageWindowFile, "");
        writeFileSync(usageReadModeFile, "");
      }
    },
  );

  await check("without a backup, a spent balance shows its reason in the chat", async () => {
    await restart();
    const agent = await createCodex("Spent balance alone");
    const since = events.length;
    const outcome = await send(agent.id, "usage-spent case:spent-alone");
    assert.equal(outcome.status, "failed", "The message fails.");
    assert.equal(agentOf(agent.id).provider, "codex", "The agent stays on its own model.");
    const shown = errorsFor(agent.id, since).map((event) => (event.type === "error" ? event.message : ""));
    assert.deepEqual(shown, ["Your credit balance is too low to continue."], "The chat shows the reason once.");
    return { shown };
  });

  await check("without a backup, partial work waits and continues when the limit ends", async () => {
    await restart();
    const agent = await createCodex("No fallback", { automatic: true, order: [] });
    const since = events.length;
    const before = turns().length;
    const beforeCodex = readLog<CodexTurn>(codexLog).length;
    const beforeWork = readLog<{ caseId: string; step: string }>(workLog).length;
    const receipt = await runCauseEffect(
      service.sendMessage({ agentId: agent.id, text: "usage-partial case:stopped" }),
    );
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, "The message has a delivery.");
    const continuation = await waitFor(
      "the stopped work to wait in the queue",
      () =>
        mailbox.getDelivery(deliveryId)?.delivery.status === "queued" &&
        mailbox.getDelivery(deliveryId)?.resumeAfterUsageLimit,
    );
    assert.ok(continuation.workSteps.includes("checkpoint-result=stopped"), "The completed action is kept.");
    await waitFor("the limit to hold the agent", () =>
      service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agent.id),
    );
    await waitFor("the notice that the agent waits", () => usageLimitNotices(agent.id, since).length > 0);
    assert.equal(readLog<CodexTurn>(codexLog).length, beforeCodex + 1, "The held work does not run again.");
    await runCauseEffect(service.resetProviderUsage("codex", DEFAULT_PROVIDER_ACCOUNT_ID));
    const status = await waitFor("the work to continue", () => {
      const value = mailbox.getDelivery(deliveryId)?.delivery.status;
      return value === "completed" || value === "failed" ? value : null;
    });
    assert.equal(status, "completed", `The work completes: ${mailbox.getDelivery(deliveryId)?.delivery.error}`);
    const attempts = readLog<CodexTurn>(codexLog).slice(beforeCodex);
    assert.equal(attempts.length, 2, "The same model continues the work once.");
    assert.ok(attempts[1]?.input.includes("Continue the unfinished task"), "The model gets a continuation request.");
    assert.deepEqual(
      readLog<{ caseId: string; step: string }>(workLog).slice(beforeWork),
      [
        { caseId: "stopped", step: "checkpoint" },
        { caseId: "stopped", step: "final" },
      ],
      "The completed action runs once; the continuation runs only the remaining action.",
    );
    assert.equal(turns().length, before, "No backup runs.");
    assert.equal(agentOf(agent.id).provider, "codex");
    assert.deepEqual(errorsFor(agent.id, since), [], "Work that waited for the limit shows no failure.");
    return { deliveryId, status, models: attempts.map((turn) => turn.model) };
  });

  await check("without a backup, a channel task keeps its work and continues when the limit ends", async () => {
    await restart();
    const agent = await createCodex("Channel no fallback", { automatic: true, order: [] });
    const since = events.length;
    const before = turns().length;
    const beforeCodex = readLog<CodexTurn>(codexLog).length;
    const beforeWork = readLog<{ caseId: string; step: string }>(workLog).length;
    const channelId = await assignChannelWork(agent.id, "Waits for limit", "usage-partial case:channel-wait");
    const continuation = await waitFor("the stopped channel work to wait for the limit", () => {
      const deliveryId = service.channels.store.assignments(channelId).at(-1)?.deliveryId;
      if (!deliveryId) return null;
      return (
        service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agent.id) &&
        mailbox.getDelivery(deliveryId)?.delivery.status === "queued" &&
        mailbox.getDelivery(deliveryId)?.resumeAfterUsageLimit
      );
    });
    assert.ok(continuation.workSteps.includes("checkpoint-result=channel-wait"), "The completed action is kept.");
    assert.ok(
      service.channels.store.tasks(channelId).every((task) => task.state === "queued"),
      "The task waits and does not stop.",
    );
    assert.equal(readLog<CodexTurn>(codexLog).length, beforeCodex + 1, "The held work does not run again.");
    await runCauseEffect(service.resetProviderUsage("codex", DEFAULT_PROVIDER_ACCOUNT_ID));
    const task = await completedChannelTask(channelId);
    const attempts = readLog<CodexTurn>(codexLog).slice(beforeCodex);
    assert.equal(attempts.length, 2, "The same model continues the work once.");
    assert.ok(attempts[1]?.input.includes("Continue the unfinished task"), "The model gets a continuation request.");
    assert.deepEqual(
      readLog<{ caseId: string; step: string }>(workLog).slice(beforeWork),
      [
        { caseId: "channel-wait", step: "checkpoint" },
        { caseId: "channel-wait", step: "final" },
      ],
      "The completed action runs once; the continuation runs only the remaining action.",
    );
    assert.equal(turns().length, before, "No backup runs.");
    assert.deepEqual(errorsFor(agent.id, since), [], "Channel work that waited for the limit shows no failure.");
    return { taskId: task.id, state: task.state, models: attempts.map((turn) => turn.model) };
  });

  await check("ask before switching continues partial work on the saved backup", async () => {
    await restart();
    const agent = await createCodex("Ask fallback", { automatic: false, order: automaticBackups.order });
    const since = events.length;
    const beforeClaude = turns().length;
    const beforeCodex = readLog<CodexTurn>(codexLog).length;
    const outcome = await send(agent.id, "usage-partial case:ask");
    assert.equal(outcome.status, "completed", `The work completes on its backup: ${outcome.error}`);
    assert.equal(readLog<CodexTurn>(codexLog).length, beforeCodex + 1, "The spent provider is not run again.");
    const backups = turns().slice(beforeClaude);
    assert.deepEqual(
      backups.map((turn) => turn.model),
      [PRIMARY],
    );
    assert.ok(backups[0]?.input.includes("Continue the unfinished task"), "The backup gets a continuation request.");
    assert.equal(agentOf(agent.id).provider, "claude");
    assert.equal(agentOf(agent.id).usageLimitReturn?.provider, "codex", "The agent goes back at the reset.");
    assert.deepEqual(errorsFor(agent.id, since), []);
    assert.deepEqual(usageLimitNotices(agent.id, since), [], "No notice says that the agent waits.");
    const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
    assert.deepEqual(
      notes,
      [
        sourceText("status.agent.modelSwitchedForLimitStartedWork", {
          model: `Claude · ${modelName(agentOf(agent.id).model)}`,
        }),
      ],
      "The note says that the started work continued on the first available backup model.",
    );
    return { outcome, backups: backups.map((turn) => turn.model), notes };
  });

  await check("an exhausted backup chain waits for a reset without cycling", async () => {
    const { agent, trace } = await failoverScenario("Exhausted");
    const before = turns().length;
    const receipt = await runCauseEffect(
      service.sendMessage({ agentId: agent.id, text: "usage-exhausted case:exhausted" }),
    );
    const deliveryId = receipt.deliveries[0]?.id;
    assert.ok(deliveryId, "The message has a delivery.");
    await waitFor(
      "the last backup's limit to hold the work",
      () =>
        mailbox.getDelivery(deliveryId)?.delivery.status === "queued" &&
        turns().length - before === 2 &&
        service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agent.id),
    );
    assert.deepEqual(trace.models(), [PRIMARY, BACKUP], "Each backup reached the limit once.");
    assert.deepEqual(
      trace.codex().map(({ limited }) => limited),
      [true],
    );
    assert.ok(mailbox.getDelivery(deliveryId)?.resumeAfterUsageLimit, "The waiting work keeps its continuation.");
    await runCauseEffect(service.cancelQueuedMessage(agent.id, deliveryId));
    return { deliveryId, status: mailbox.getDelivery(deliveryId)?.delivery.status };
  });

  await check("Stop ends an active task without starting a backup", async () => {
    const { agent, trace } = await failoverScenario("Stopped");
    const deliveryId = await submit(agent.id, "usage-wait case:cancelled");
    const { turnId } = await waitFor("the Codex command", () => trace.codex().at(0));
    await waitFor("the checkpoint", () =>
      trace.actions().find(({ caseId, step }) => caseId === "cancelled" && step === "checkpoint"),
    );
    await runCauseEffect(service.interrupt(agent.id, turnId));
    const status = await waitFor("the interruption", () => {
      const delivery = mailbox.getDelivery(deliveryId);
      return delivery?.delivery.status === "interrupted" ? delivery.delivery.status : null;
    });
    assert.deepEqual(trace.models(), [], "Stop must prevent fallback.");
    assert.deepEqual(trace.actions(), [{ caseId: "cancelled", step: "checkpoint" }]);
    return { status };
  });
  const channelCases = [
    { trigger: "usage-tool-only", id: "channel", expected: [PRIMARY] },
    { trigger: "usage-chain-empty", id: "channel-chain", expected: [PRIMARY, BACKUP] },
  ];
  for (const { trigger, id, expected } of channelCases) {
    await check(
      `Complete one channel task with ${expected.length} backup attempt${expected.length === 1 ? "" : "s"}`,
      async () => {
        const { agent, trace } = await failoverScenario(`Channel ${id}`);
        const channel = await assignChannelWork(agent.id, "Resume channel work", `${trigger} case:${id}`);
        const { id: taskId, state } = await completedChannelTask(channel);
        assert.deepEqual(trace.models(), expected);
        requireContinuation(trace.attempts().at(-1)?.input, `checkpoint-result=${id}`);
        trace.expectFinished(id);
        return { taskId, state };
      },
    );
  }

  await check("a turn refused before work still runs on its backup", async () => {
    const { agent, trace } = await failoverScenario("Before work");
    const outcome = await send(agent.id, "usage-empty");
    const { status, deliveryId, error } = outcome;
    assert.equal(status, "completed", error ?? "The backup must accept the request.");
    assert.deepEqual(trace.models(), [PRIMARY]);
    assert.deepEqual(trace.actions(), [], "No checkpoint was made.");
    const row = mailbox.getDelivery(deliveryId);
    assert.ok(row);
    assert.equal(row.resumeAfterUsageLimit, undefined, "The backup starts a new attempt.");
    return outcome;
  });

  await check("a task keeps its conversation and completed work through fallback", async () => {
    const { agent, trace } = await failoverScenario("Task fallback");
    const request = { agentId: agent.id, text: "usage-tool-only case:task" };
    const task = await runCauseEffect(service.startTask(request));
    const snapshot = await waitFor("a final reply on the task thread", () => {
      if (!trace.attempts().length) return null;
      const state = service.readTask(agent.id, task.id);
      return state.messages.find(({ text }) => text === "Done.") ? state : null;
    });
    assert.equal(task.threadId, snapshot.threadId);
    requireContinuation(trace.attempts().at(0)?.input, "checkpoint-result=task");
    trace.expectFinished("task");
    assert.deepEqual(
      service.listTasks(agent.id).tasks.map(({ id }) => id),
      [task.id],
    );
    const mainNotes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
    const taskNotes = taskMarkers(agent.id, task.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
    assert.equal(taskNotes.length, 1, "The stopped task shows the switch once.");
    assert.equal(taskNotes[0], mainNotes.at(-1), "The task shows the same note as the main chat.");
    return { taskId: task.id, threadId: snapshot.threadId, taskNotes };
  });

  for (const mode of ["unreadable", "slow-history"]) {
    await check(`unavailable ${mode} history does not block continuation`, async () => {
      const { agent, trace } = await failoverScenario(`History ${mode}`);
      const text = `usage-${mode} case:${mode}`;
      const outcome = await send(agent.id, text);
      assert.equal(outcome.status, "completed", outcome.error ?? "Continuation requires no transcript.");
      requireContinuation(
        trace.attempts().at(0)?.input,
        "Full tool results are unavailable",
        `save-checkpoint ${mode} (completed)`,
      );
      trace.expectFinished(mode);
      return outcome;
    });
  }

  await check("a message runs again after its Claude process closed", async () => {
    await restart();
    const agent = await create("Reopened");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
      }),
    );
    failing([PRIMARY]);
    closeBeforeRunAgain = true;
    const before = turns().length;
    const outcome = await send(agent.id, "work after close");
    closeBeforeRunAgain = false;
    failing([]);
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
    );
    assert.notEqual(ran[0]?.pid, ran[1]?.pid, "The message ran again in a new process that resumed the session.");
    await verifyHistoryKeepsRequests(agent.id);
    return { ran };
  });

  await check("a message whose uuid the saved session holds runs with a new uuid", async () => {
    const agent = await create("Holder");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const before = turns().length;
    const outcome = await send(agent.id, "session-holds");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.equal(turns().length, before + 1, "The message runs once.");
    await verifyHistoryKeepsRequests(agent.id);
    return outcome;
  });

  await check("a message that Claude skips with each uuid fails with a reason", async () => {
    const agent = await create("Skipper");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const before = turns().length;
    const outcome = await send(agent.id, "session-skips");
    assert.equal(outcome.status, "failed", "The turn ends.");
    assert.equal(outcome.error, sourceText("error.provider.acpNoAnswer", { provider: "Claude" }));
    assert.equal(turns().length, before, "The message did not run.");
    return outcome;
  });

  await check("a usage limit after Claude read a subagent report runs nothing again", async () => {
    await restart();
    const agent = await create("Reader");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
      }),
    );
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "usage-report-read: research in the background, then report.");
    assert.equal(outcome.status, "completed", "The request that starts the subagent completes.");
    await waitFor("the limit to reach the model", () =>
      service.getRuntimeSnapshot().usageLimitedModels?.some((limit) => limit.model === PRIMARY),
    );
    assert.equal(
      usageLimitNotices(agent.id, since).length,
      0,
      "No notice says that the agent waits: a ready backup takes its next message.",
    );
    assert.equal(
      mailbox.getDelivery(outcome.deliveryId)?.delivery.status,
      "completed",
      "The request whose report a turn read does not go back to the queue.",
    );
    assert.ok(
      turns()
        .slice(before)
        .every((turn) => turn.model === PRIMARY),
      "Nothing runs on the backup.",
    );
    return {
      models: turns()
        .slice(before)
        .map((turn) => turn.model),
    };
  });

  await check("a usage limit on Claude's own turn for a subagent report continues on the backup", async () => {
    await restart();
    const agent = await create("Lead");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
      }),
    );
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "usage-background: research in the background, then report.");
    assert.equal(outcome.status, "completed", "The request that starts the subagent completes.");
    const continued = await waitFor("the request to continue on the backup", () =>
      turns()
        .slice(before)
        .find((turn) => turn.model === BACKUP),
    );
    assert.ok(continued.input.includes("Continue the unfinished task"), "The backup gets a continuation request.");
    assert.ok(
      continued.input.includes('Background subagent \\"Background research\\" completed: Found three sources.'),
      "The backup gets the subagent's report.",
    );
    assert.ok(continued.input.includes("usage-background"), "The backup gets the original request.");
    await waitFor(
      "the continuation to end",
      () => mailbox.getDelivery(outcome.deliveryId)?.delivery.status === "completed",
    );
    assert.deepEqual(
      turns()
        .slice(before)
        .map((turn) => turn.model),
      [PRIMARY, PRIMARY, BACKUP],
      "The request ran, Claude's own turn was refused, and the backup continued.",
    );
    assert.equal(agentOf(agent.id).model, BACKUP, "The agent is on its backup model.");
    const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
    assert.equal(notes.length, 1, "The chat says that the agent switched.");
    assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
    return {
      models: turns()
        .slice(before)
        .map((turn) => turn.model),
      notes,
    };
  });

  await check(
    "a usage limit on a report of a helper that Claude's own turn started continues the request",
    async () => {
      await restart();
      const agent = await create("Relay");
      await waitFor("the first turn to end", () =>
        service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
      );
      await runCauseEffect(
        service.updateAgent({
          agentId: agent.id,
          backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
        }),
      );
      const since = events.length;
      const before = turns().length;
      const outcome = await send(agent.id, "usage-relay: research in the background, then check the sources.");
      assert.equal(outcome.status, "completed", "The request that starts the first subagent completes.");
      const continued = await waitFor("the request to continue on the backup", () =>
        turns()
          .slice(before)
          .find((turn) => turn.model === BACKUP),
      );
      assert.ok(continued.input.includes("Continue the unfinished task"), "The backup gets a continuation request.");
      assert.ok(
        continued.input.includes('Background subagent \\"Source check\\" completed: Two sources hold.'),
        "The backup gets the second subagent's report.",
      );
      assert.ok(continued.input.includes("usage-relay"), "The backup gets the original request.");
      await waitFor(
        "the continuation to end",
        () => mailbox.getDelivery(outcome.deliveryId)?.delivery.status === "completed",
      );
      assert.deepEqual(
        turns()
          .slice(before)
          .map((turn) => turn.model),
        [PRIMARY, PRIMARY, PRIMARY, BACKUP],
        "The request ran, Claude's own turns ran and were refused, and the backup continued.",
      );
      assert.equal(agentOf(agent.id).model, BACKUP, "The agent is on its backup model.");
      const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
      assert.equal(notes.length, 1, "The chat says that the agent switched.");
      assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
      return {
        models: turns()
          .slice(before)
          .map((turn) => turn.model),
        notes,
      };
    },
  );

  await check("a usage limit that refuses only a background subagent continues on the backup", async () => {
    await restart();
    const agent = await create("Lead");
    await waitFor("the first turn to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: { automatic: true, order: [{ provider: "claude", model: BACKUP }] },
      }),
    );
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "usage-subagent: research in the background, then report.");
    assert.equal(outcome.status, "completed", "The request that starts the subagent completes.");
    const continued = await waitFor("the request to continue on the backup", () =>
      turns()
        .slice(before)
        .find((turn) => turn.model === BACKUP),
    );
    assert.ok(continued.input.includes("Continue the unfinished task"), "The backup gets a continuation request.");
    assert.ok(
      continued.input.includes('Background subagent \\"Background research\\" failed'),
      "The backup gets the subagent's failure.",
    );
    assert.ok(continued.input.includes("usage-subagent"), "The backup gets the original request.");
    await waitFor(
      "the continuation to end",
      () => mailbox.getDelivery(outcome.deliveryId)?.delivery.status === "completed",
    );
    assert.equal(agentOf(agent.id).model, BACKUP, "The agent is on its backup model.");
    const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
    assert.equal(notes.length, 1, "The chat says that the agent switched.");
    assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
    return {
      models: turns()
        .slice(before)
        .map((turn) => turn.model),
      notes,
    };
  });

  await check("a model chosen again during a provider error hold gets one try", async () => {
    await restart();
    const chooser = await withBackup("Chooser");
    failing([PRIMARY]);
    const moved = await send(chooser.id, "work");
    assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
    assert.equal(agentOf(chooser.id).model, BACKUP, "The provider error moved the agent to its backup.");
    const choose = () =>
      runCauseEffect(service.updateAgent({ agentId: chooser.id, provider: "claude", model: PRIMARY }));

    await choose();
    let before = turns().length;
    const since = events.length;
    const failedTry = await send(chooser.id, "try the chosen model");
    assert.equal(failedTry.status, "completed", `The message completes: ${failedTry.error}`);
    assert.deepEqual(returnTimes(chooser.id, since), [undefined], "A hold that already runs gives no return time.");
    const failedModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(failedModels, [PRIMARY, BACKUP], "The chosen model gets one try, then the backup answers.");
    assert.equal(agentOf(chooser.id).model, BACKUP, "The agent is on its backup again.");
    assert.equal(agentOf(chooser.id).usageLimitReturn?.model, PRIMARY, "The agent keeps its own model to go back to.");

    failing([]);
    await choose();
    before = turns().length;
    const worked = await send(chooser.id, "use the chosen model");
    assert.equal(worked.status, "completed", `The message completes: ${worked.error}`);
    const workedModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(workedModels, [PRIMARY], "The message runs on the chosen model.");
    const agent = agentOf(chooser.id);
    assert.equal(agent.model, PRIMARY, "The agent stays on the chosen model.");
    assert.equal(agent.usageLimitReturn, undefined, "Nothing is left to go back to.");
    return { failedModels, workedModels };
  });

  for (const via of ["model picker", "update_profile"] as const) {
    await check(`the backup model chosen on the backup with the ${via} stays the agent's model`, async () => {
      await restart();
      const keeper = await withBackup(via === "model picker" ? "Keeper" : "Profiler");
      failing([PRIMARY]);
      const moved = await send(keeper.id, "work");
      assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
      assert.equal(agentOf(keeper.id).model, BACKUP, "The provider error moved the agent to its backup.");
      const effort = agentOf(keeper.id).reasoningEffort === "low" ? "medium" : "low";
      await runCauseEffect(service.updateAgent({ agentId: keeper.id, reasoningEffort: effort }));
      assert.equal(agentOf(keeper.id).usageLimitReturn?.model, PRIMARY, "An effort alone keeps the way back.");
      const chosenEffort = effort === "low" ? "medium" : "low";
      if (via === "model picker")
        await runCauseEffect(
          service.updateAgent({ agentId: keeper.id, provider: "claude", model: BACKUP, reasoningEffort: chosenEffort }),
        );
      else {
        const update = await callTool("update_profile", {
          agentId: keeper.id,
          model: BACKUP,
          reasoningEffort: chosenEffort,
          backupModels: null,
        });
        assert.ok(update.success, update.text);
      }
      const chosen = agentOf(keeper.id);
      assert.equal(chosen.model, BACKUP, "The agent is on the chosen model.");
      assert.equal(chosen.reasoningEffort, chosenEffort, "The agent has the chosen effort.");
      assert.equal(chosen.usageLimitReturn, undefined, "Nothing is left to go back to.");

      failing([]);
      await restart();
      const before = turns().length;
      const after = await send(keeper.id, "after the hold");
      assert.equal(after.status, "completed", `The message completes: ${after.error}`);
      const models = turns()
        .slice(before)
        .map((turn) => turn.model);
      assert.deepEqual(models, [BACKUP], "The message runs on the chosen model.");
      assert.equal(agentOf(keeper.id).model, BACKUP, "The agent stays on the chosen model.");
      return { models };
    });
  }

  await check("a failed last backup is not chosen again at the next provider error", async () => {
    await restart();
    const looper = await withBackup("Looper");
    failing([PRIMARY]);
    const moved = await send(looper.id, "work");
    assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
    assert.equal(agentOf(looper.id).model, BACKUP, "The provider error moved the agent to its backup.");

    failing([PRIMARY, BACKUP]);
    let since = events.length;
    let before = turns().length;
    const backupFailed = await send(looper.id, "fail on the backup");
    assert.equal(backupFailed.status, "failed", "The message fails on the backup.");
    const backupModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(backupModels, [BACKUP], "The message ran only on the backup.");
    assert.ok(errorsFor(looper.id, since).length > 0, "The backup's error shows.");
    assert.deepEqual(service.getRuntimeSnapshot().failedModels, [], "Other chats do not show the backup as failed.");
    assert.ok(
      service
        .getRuntimeSnapshot()
        .agentFailedModels?.some((failed) => failed.agentId === looper.id && failed.model === BACKUP),
      "The backup's failure is held for the agent.",
    );

    const switchNotes = (await markers(looper.id, MODEL_SWITCH_ITEM_TYPES["provider-error"])).length;
    before = turns().length;
    const stayed = await send(looper.id, "fail on the held backup");
    assert.equal(stayed.status, "failed", "The message fails on the held backup.");
    const stayedModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(stayedModels, [BACKUP], "With no other model ready, the message runs on the held backup.");
    assert.equal(agentOf(looper.id).model, BACKUP, "The agent stays on the backup.");

    await runCauseEffect(service.updateAgent({ agentId: looper.id, provider: "claude", model: PRIMARY }));
    since = events.length;
    before = turns().length;
    const primaryFailed = await send(looper.id, "fail on the own model");
    assert.equal(primaryFailed.status, "failed", "The message fails on the own model.");
    const primaryModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(primaryModels, [PRIMARY], "The failed backup does not take the message.");
    assert.equal(agentOf(looper.id).model, PRIMARY, "The agent stays on its own model.");
    assert.equal(
      (await markers(looper.id, MODEL_SWITCH_ITEM_TYPES["provider-error"])).length,
      switchNotes,
      "No new switch note shows.",
    );
    assert.ok(errorsFor(looper.id, since).length > 0, "The own model's error shows.");
    failing([]);
    return { backupModels, stayedModels, primaryModels };
  });

  for (const account of ["model", "account"] as const) {
    await check(
      `a usage limit on Claude's own turn after a background command continues on the backup ${account}`,
      async () => {
        const accounts =
          account === "account"
            ? new ProviderAccountStore(
                join(userData, "openbot-provider-accounts-v1.json"),
                join(root, "provider-accounts"),
              )
            : undefined;
        if (accounts) await runCauseEffect(accounts.load());
        const second = accounts ? await runCauseEffect(accounts.create("claude")) : undefined;
        if (accounts) assert.ok(second, "The second Claude account exists.");
        await restart(accounts);
        if (second)
          await waitFor("the second Claude account to connect", () =>
            service
              .getStatus()
              .providers?.find((row) => row.id === "claude")
              ?.accounts?.some((candidate) => candidate.id === second.id && candidate.state === "connected"),
          );
        const agent = await create(`Builder${account}`);
        await waitFor("the first turn to end", () =>
          service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
        );
        const backup = second
          ? { provider: "claude" as const, model: PRIMARY, providerAccountId: second.id }
          : { provider: "claude" as const, model: BACKUP };
        await runCauseEffect(
          service.updateAgent({
            agentId: agent.id,
            backupModels: { automatic: true, order: [{ provider: "claude", model: PRIMARY }, backup] },
          }),
        );
        const since = events.length;
        const before = turns().length;
        const outcome = await send(agent.id, "usage-command: build in the background, then deploy.");
        assert.equal(outcome.status, "completed", "The request that starts the command completes.");
        const continued = await waitFor("the request to continue on the backup", () =>
          turns()
            .slice(before)
            .find((turn) => turn.input.includes("Continue the unfinished task")),
        );
        for (const name of ["build", "lint"]) {
          const line = `Background task completed: Background command \\"npm run ${name}\\" completed (exit code 0)`;
          assert.equal(continued.input.split(line).length - 1, 1, `The backup gets the ${name} result once.`);
          assert.ok(continued.input.includes(`/tmp/${name}-output.txt`), `The backup gets the ${name} output file.`);
        }
        assert.ok(continued.input.includes("usage-command"), "The backup gets the original request.");
        await waitFor(
          "the continuation to end",
          () => mailbox.getDelivery(outcome.deliveryId)?.delivery.status === "completed",
        );
        const ran = turns().slice(before);
        assert.deepEqual(
          ran.map((turn) => [turn.model, turn.config === defaultClaudeConfig]),
          [
            [PRIMARY, true],
            [PRIMARY, true],
            [second ? PRIMARY : BACKUP, !second],
          ],
          "The request ran, Claude's own turn was refused, and the backup continued.",
        );
        const moved = agentOf(agent.id);
        assert.equal(moved.model, second ? PRIMARY : BACKUP, "The agent is on its backup model.");
        assert.equal(moved.providerAccountId, second?.id, "The agent is on its backup account.");
        const notes = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit"]);
        assert.equal(notes.length, 1, "The chat says that the agent switched.");
        assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
        if (accounts) await restart();
        return { models: ran.map((turn) => turn.model), notes };
      },
    );
  }

  await check("a refused sign-in skips a backup on the same account and shows the error", async () => {
    await restart();
    const agent = await withBackup("SameAccountRefuser");
    failing([]);
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "refused-key work");
    assert.equal(outcome.status, "failed", "The message fails.");
    const models = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(models, [PRIMARY], "No backup on the refused account runs.");
    assert.equal(agentOf(agent.id).model, PRIMARY, "The agent stays on its own model.");
    const shown = errorsFor(agent.id, since).map((event) => (event.type === "error" ? event.message : ""));
    assert.equal(shown.length, 1, "The user sees the sign-in error.");
    return { models, shown };
  });

  await check("a refused sign-in moves to a backup on another account and tells the user", async () => {
    const accounts = new ProviderAccountStore(
      join(userData, "openbot-provider-accounts-v1.json"),
      join(root, "provider-accounts"),
    );
    await runCauseEffect(accounts.load());
    const second = await runCauseEffect(accounts.create("claude"));
    assert.ok(second, "The second Claude account exists.");
    await restart(accounts);
    await waitFor("the second Claude account to connect", () =>
      service
        .getStatus()
        .providers?.find((row) => row.id === "claude")
        ?.accounts?.some((candidate) => candidate.id === second.id && candidate.state === "connected"),
    );
    const agent = await create("Refuser");
    await waitFor("the first turn of Refuser to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    await runCauseEffect(
      service.updateAgent({
        agentId: agent.id,
        backupModels: {
          automatic: true,
          order: [
            { provider: "claude", model: BACKUP },
            { provider: "claude", model: BACKUP, providerAccountId: second.id },
          ],
        },
      }),
    );
    failing([]);
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "refused-key work");
    assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    assert.deepEqual(returnTimes(agent.id, since), [undefined], "A refused sign-in gives no return time.");
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => turn.model),
      [PRIMARY, BACKUP],
      "The refused model fails once, then the backup on the other account answers.",
    );
    assert.notEqual(ran[1]?.config, defaultClaudeConfig, "The backup runs on the other account.");
    const moved = agentOf(agent.id);
    assert.equal(moved.model, BACKUP, "The refused sign-in moved the agent to its backup.");
    assert.equal(moved.providerAccountId, second.id, "The agent is on the other account.");
    const shown = errorsFor(agent.id, since).map((event) => (event.type === "error" ? event.message : ""));
    assert.equal(shown.length, 1, "The user sees why the agent left its model.");
    assert.ok(shown[0], "The shown reason has text.");

    const next = turns().length;
    const again = await send(agent.id, "refused-key again");
    assert.equal(again.status, "completed", `The next message completes: ${again.error}`);
    const nextModels = turns()
      .slice(next)
      .map((turn) => turn.model);
    assert.deepEqual(nextModels, [BACKUP], "The next message does not try the refused sign-in again.");
    await restart();
    return { models: ran.map((turn) => turn.model), shown, nextModels };
  });

  const ownCodex = () =>
    `ChatGPT · ${service.listModels().find((option) => option.provider === "codex" && option.id === CODEX_MODEL)?.name ?? CODEX_MODEL}`;
  const failedReads = (from: number, to: number) =>
    readLog<{ at: number; mode: string }>(usageReadLog)
      .filter((read) => read.mode === "fail" && read.at >= from && read.at <= to)
      .map((read) => read.at);
  const minutes = (ms: number) => Math.round(ms / 6_000) / 10;

  await check(
    "with no usage reading, the agent tries its own model only after the hold, and each failed try doubles the hold",
    async () => {
      await restart();
      writeFileSync(usageWindowFile, "");
      writeFileSync(usageReadModeFile, "fail");
      const agent = await createCodex("Unread limit", automaticBackups);
      startClockControl();
      try {
        const rounds: { holdMinutes: number; backAfterMinutes: number; readGapsMinutes: number[] }[] = [];
        for (const [round, holdMs] of [
          [1, 10 * 60_000],
          [2, 20 * 60_000],
          [3, 40 * 60_000],
        ] as const) {
          const limitedAt = Date.now();
          const outcome = await send(agent.id, `usage-empty case:unread-limit-${round}`);
          assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
          assert.equal(agentOf(agent.id).provider, "claude", "The agent works on its backup.");
          const backAt = await advanceClockUntil(
            `the agent to try its own model (round ${round})`,
            () => agentOf(agent.id).provider === "codex" && Date.now(),
            6 * 60 * 60_000,
          );
          const reads = failedReads(limitedAt, backAt);
          const gaps = reads.slice(1).map((at, index) => at - (reads[index] ?? at));
          assert.ok(backAt - limitedAt >= holdMs, `Round ${round} waits at least ${minutes(holdMs)} minutes.`);
          assert.ok(reads.length >= 1, `Round ${round} reads the usage before the try.`);
          assert.ok(
            gaps.every((gap) => gap >= 5 * 60_000),
            `Round ${round} reads again only after 5 minutes or more: ${gaps.map(minutes).join(", ")}.`,
          );
          rounds.push({
            holdMinutes: minutes(holdMs),
            backAfterMinutes: minutes(backAt - limitedAt),
            readGapsMinutes: gaps.map(minutes),
          });
        }
        const tried = sourceText("status.agent.modelTriedAfterLimit", { model: ownCodex() });
        assert.deepEqual(
          await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
          [tried, tried, tried],
          "Each return says that it is a try, and none says that the limit ended.",
        );
        const work = await send(agent.id, "Plain work case:after-try");
        assert.equal(work.status, "completed", `A turn on the own model completes: ${work.error}`);
        assert.equal(agentOf(agent.id).provider, "codex", "The agent stays on its own model.");
        const limitedAt = Date.now();
        const again = await send(agent.id, "usage-empty case:unread-limit-after-proof");
        assert.equal(again.status, "completed", `The task completes on its backup: ${again.error}`);
        const backAt = await advanceClockUntil(
          "the agent to try its own model after a completed turn",
          () => agentOf(agent.id).provider === "codex" && Date.now(),
          6 * 60 * 60_000,
        );
        assert.ok(backAt - limitedAt >= 10 * 60_000, "The first hold after a completed turn is 10 minutes or more.");
        assert.ok(
          backAt - limitedAt < 80 * 60_000,
          `A completed turn starts the holds again from the shortest one: ${minutes(backAt - limitedAt)} minutes.`,
        );
        return { rounds, afterCompletedTurnMinutes: minutes(backAt - limitedAt) };
      } finally {
        stopClockControl();
        writeFileSync(usageReadModeFile, "");
      }
    },
  );

  await check("a rate limit that waited for a held backup goes back only when the usage window has room", async () => {
    await restart();
    writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + 5 * 60 * 60));
    const agent = await createCodex("Rate window", {
      automatic: true,
      order: [{ provider: "claude", model: PRIMARY }],
    });
    const holder = await withBackup("Windowholder");
    startClockControl();
    try {
      const held = await send(holder.id, "rate-limit-hold");
      assert.equal(held.status, "completed", `The message completes: ${held.error}`);
      const since = events.length;
      await runCauseEffect(service.sendMessage({ agentId: agent.id, text: "codex-rate-limit case:rate-window" }));
      await waitFor("the rate limit to hold the message", () =>
        service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agent.id),
      );
      await advanceClockUntil(
        "the agent to move when the backup hold ends",
        () => agentOf(agent.id).provider === "claude",
        20 * 60_000,
      );
      const moved = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["provider-error"]);
      assert.equal(moved.length, 1, "The switch note names a provider error.");
      const switchErrors = switchErrorsFor(agent.id, since);
      assert.ok(
        switchErrors.length === 1 &&
          switchErrors[0]?.type === "model-switch-error" &&
          switchErrors[0].reason.includes("429 Too Many Requests"),
        `The toast has the text of the rate limit: ${JSON.stringify(switchErrors)}`,
      );
      const fullUntil = Date.now() + 60 * 60_000;
      await advanceClockUntil("one hour with a full window", () => Date.now() >= fullUntil, 61 * 60_000);
      assert.equal(agentOf(agent.id).provider, "claude", "The agent stays on its backup while the window is full.");
      writeFileSync(usageWindowFile, "1");
      await advanceClockUntil(
        "the agent to go back when the window has room",
        () => agentOf(agent.id).provider === "codex",
        6 * 60 * 60_000,
      );
      const back = await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["provider-error-ended"]);
      assert.deepEqual(back, [sourceText("status.agent.modelReturnedAfterError", { model: ownCodex() })]);
      return { moved, back, switchErrors };
    } finally {
      stopClockControl();
      failing([]);
      writeFileSync(usageWindowFile, "");
    }
  });

  await check("a free usage reading brings the agent back and says that the limit ended", async () => {
    await restart();
    writeFileSync(usageWindowFile, "");
    const agent = await createCodex("Free reading", automaticBackups);
    startClockControl();
    try {
      const limitedAt = Date.now();
      const outcome = await send(agent.id, "usage-empty case:free-reading");
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      assert.equal(agentOf(agent.id).provider, "claude", "The agent works on its backup.");
      writeFileSync(usageWindowFile, "1");
      const backAt = await advanceClockUntil(
        "the agent to go back after a free reading",
        () => agentOf(agent.id).provider === "codex" && Date.now(),
        6 * 60 * 60_000,
      );
      assert.deepEqual(
        await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
        [sourceText("status.agent.modelReturnedAfterLimit", { model: ownCodex() })],
        "The chat says that the limit ended.",
      );
      return { backAfterMinutes: minutes(backAt - limitedAt) };
    } finally {
      stopClockControl();
      writeFileSync(usageWindowFile, "");
    }
  });

  await check(
    "a turn that started before the limit and completes after it does not bring another agent back",
    async () => {
      await restart();
      writeFileSync(usageWindowFile, "");
      await rm(heldTurnFile, { force: true });
      const limited = await createCodex("Limited first", automaticBackups);
      const older = await createCodex("Older turn", automaticBackups);
      const olderSent = send(older.id, "held-turn case:older-turn");
      await waitFor("the older turn to start", () =>
        readLog<CodexTurn>(codexLog).some((turn) => turn.input.includes("case:older-turn")),
      );
      const outcome = await send(limited.id, "usage-empty case:limited-first");
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      assert.equal(agentOf(limited.id).provider, "claude", "The limited agent works on its backup.");
      writeFileSync(heldTurnFile, "release");
      const olderOutcome = await olderSent;
      assert.equal(olderOutcome.status, "completed", `The older turn completes: ${olderOutcome.error}`);
      const next = await send(limited.id, "Next step case:limited-first-next");
      assert.equal(next.status, "completed", `The next message completes: ${next.error}`);
      assert.equal(agentOf(limited.id).provider, "claude", "The limited agent stays on its backup.");
      assert.deepEqual(
        await markers(limited.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
        [],
        "The chat does not say that the limit ended.",
      );
      return { olderTurn: olderOutcome.status };
    },
  );

  await check(
    "a turn that started before a later limit on the same model does not bring another agent back",
    async () => {
      await restart();
      writeFileSync(usageWindowFile, "");
      await rm(heldTurnFile, { force: true });
      const limited = await createCodex("Burst first", automaticBackups);
      const older = await createCodex("Burst older");
      const later = await createCodex("Burst later");
      const outcome = await send(limited.id, "usage-empty case:burst-first");
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      assert.equal(agentOf(limited.id).provider, "claude", "The limited agent works on its backup.");
      const olderSent = send(older.id, "held-turn case:burst-older");
      await waitFor("the older turn to start", () =>
        readLog<CodexTurn>(codexLog).some((turn) => turn.input.includes("case:burst-older")),
      );
      const laterReceipt = await runCauseEffect(
        service.sendMessage({ agentId: later.id, text: "usage-empty case:burst-later", attachmentDraftIds: [] }),
      );
      const laterDelivery = laterReceipt.deliveries[0]?.id ?? "";
      await waitFor(
        "the later agent to get the limit on the same model",
        () =>
          readLog<CodexTurn>(codexLog).some((turn) => turn.input.includes("case:burst-later") && turn.limited) &&
          !["starting", "running"].includes(mailbox.getDelivery(laterDelivery)?.delivery.status ?? "running"),
      );
      writeFileSync(heldTurnFile, "release");
      const olderOutcome = await olderSent;
      assert.equal(olderOutcome.status, "completed", `The older turn completes: ${olderOutcome.error}`);
      const next = await send(limited.id, "Next step case:burst-first-next");
      assert.equal(next.status, "completed", `The next message completes: ${next.error}`);
      assert.equal(agentOf(limited.id).provider, "claude", "The limited agent stays on its backup.");
      assert.deepEqual(
        await markers(limited.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
        [],
        "The chat does not say that the limit ended.",
      );
      await runCauseEffect(service.deleteAgent(later.id));
      return { olderTurn: olderOutcome.status };
    },
  );

  await check("agents that wait for the same model share one usage read and all go back", async () => {
    await restart();
    writeFileSync(usageWindowFile, "");
    const waiting = [
      await createCodex("Shared read one", automaticBackups),
      await createCodex("Shared read two", automaticBackups),
      await createCodex("Shared read three", automaticBackups),
    ];
    for (const agent of waiting) {
      const outcome = await send(agent.id, `usage-empty case:shared-read-${agent.name.split(" ").at(-1)}`);
      assert.equal(outcome.status, "completed", `The task completes on its backup: ${outcome.error}`);
      assert.equal(agentOf(agent.id).provider, "claude", "The agent works on its backup.");
    }
    writeFileSync(usageWindowFile, "1");
    writeFileSync(usageReadModeFile, "slow");
    try {
      const restartedAt = Date.now();
      await restart();
      await waitFor(
        "the agents to go back",
        () => waiting.every((agent) => agentOf(agent.id).provider === "codex"),
        60_000,
      );
      const reads = readLog<{ at: number; mode: string }>(usageReadLog).filter(
        (read) => read.mode === "slow" && read.at >= restartedAt,
      );
      assert.ok(
        reads.length <= 2,
        `The agents wait for one usage read, next to the read when Codex starts: ${reads.length} reads.`,
      );
      const ended = sourceText("status.agent.modelReturnedAfterLimit", { model: ownCodex() });
      for (const agent of waiting)
        assert.deepEqual(
          await markers(agent.id, MODEL_SWITCH_ITEM_TYPES["usage-limit-ended"]),
          [ended],
          "Each agent says once that the limit ended.",
        );
      return { reads: reads.length };
    } finally {
      writeFileSync(usageWindowFile, "");
      writeFileSync(usageReadModeFile, "");
    }
  });

  await check("a backup that does not answer before the turn passes the message to the next backup", async () => {
    await restart();
    writeFileSync(grokControl, "hang");
    try {
      const agent = await createCodex("Grok timeout", {
        automatic: true,
        order: [
          { provider: "grok", model: GROK_MODEL },
          { provider: "claude", model: PRIMARY },
        ],
      });
      const since = events.length;
      const before = turns().length;
      const receipt = await runCauseEffect(
        service.sendMessage({ agentId: agent.id, text: "usage-limited case:grok-timeout" }),
      );
      const deliveryId = receipt.deliveries[0]?.id;
      assert.ok(deliveryId, "The message has a delivery.");
      const status = await waitFor(
        "the message to end",
        () => {
          const value = mailbox.getDelivery(deliveryId)?.delivery.status;
          return value === "completed" || value === "failed" ? value : null;
        },
        GROK_REQUEST_TIMEOUT_MS + 20_000,
      );
      assert.equal(
        status,
        "completed",
        `The message runs on the next backup: ${mailbox.getDelivery(deliveryId)?.delivery.error}`,
      );
      assert.ok(
        readLog<{ event: string; hang?: boolean }>(grokLog).some(
          (entry) => entry.event === "session/set_model" && entry.hang === true,
        ),
        "Grok got the message first and did not answer its model setting.",
      );
      assert.deepEqual(
        turns()
          .slice(before)
          .map((turn) => turn.model),
        [PRIMARY],
      );
      assert.equal(agentOf(agent.id).provider, "claude", "The agent stays on the backup that answered.");
      assert.deepEqual(errorsFor(agent.id, since), [], "The message does not fail with the Grok timeout.");
      return { status, provider: agentOf(agent.id).provider };
    } finally {
      writeFileSync(grokControl, "");
    }
  });

  await check("a last backup with a spent balance is not chosen again at the next provider error", async () => {
    await restart();
    const spender = await withBackup("Spender");
    const warmUp = await createCodex("Spender warm-up");
    await runCauseEffect(
      service.updateAgent({
        agentId: spender.id,
        backupModels: { automatic: true, order: [{ provider: "codex", model: CODEX_MODEL }] },
      }),
    );
    failing([PRIMARY]);
    const moved = await send(spender.id, "work");
    assert.equal(moved.status, "completed", `The message completes: ${moved.error}`);
    assert.equal(agentOf(spender.id).model, CODEX_MODEL, "The provider error moved the agent to its backup.");

    const spent = await send(spender.id, "usage-spent usage-empty case:spent-backup");
    assert.equal(spent.status, "failed", "The message fails on the spent backup.");
    assert.ok(
      service.getRuntimeSnapshot().failedModels?.some((failed) => failed.model === CODEX_MODEL),
      "The spent backup is held.",
    );

    await runCauseEffect(service.updateAgent({ agentId: spender.id, provider: "claude", model: PRIMARY }));
    const beforeCodex = readLog<CodexTurn>(codexLog).length;
    const before = turns().length;
    const primaryFailed = await send(spender.id, "fail on the own model");
    assert.equal(primaryFailed.status, "failed", "The message fails on the own model.");
    const primaryModels = turns()
      .slice(before)
      .map((turn) => turn.model);
    assert.deepEqual(primaryModels, [PRIMARY], "The message runs on the own model.");
    assert.equal(readLog<CodexTurn>(codexLog).length, beforeCodex, "The spent backup does not take the message.");
    assert.equal(agentOf(spender.id).model, PRIMARY, "The agent stays on its own model.");
    failing([]);
    await runCauseEffect(service.deleteAgent(spender.id));
    await runCauseEffect(service.deleteAgent(warmUp.id));
    return { primaryModels };
  });

  await check("a spend cap at a plan limit moves a pooled agent to another account", async () => {
    const accounts = new ProviderAccountStore(
      join(userData, "openbot-provider-accounts-v1.json"),
      join(root, "provider-accounts"),
    );
    await runCauseEffect(accounts.load());
    await runCauseEffect(accounts.setPool("claude", { leftOut: [] }));
    await restart(accounts);
    await waitFor("a second Claude account to connect", () =>
      service
        .getStatus()
        .providers?.find((row) => row.id === "claude")
        ?.accounts?.some((candidate) => candidate.state === "connected"),
    );
    const agent = await create("PooledSpender");
    await waitFor("the first turn of PooledSpender to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    failing([]);
    const since = events.length;
    const before = turns().length;
    const outcome = await send(agent.id, "capped-text work");
    assert.equal(outcome.status, "completed", `The message completes on another account: ${outcome.error}`);
    const ran = turns().slice(before);
    assert.deepEqual(
      ran.map((turn) => [turn.model, turn.config === defaultClaudeConfig]),
      [
        [PRIMARY, true],
        [PRIMARY, false],
      ],
      "The spend cap refuses the first account once, then the same model answers on another account.",
    );
    assert.notEqual(agentOf(agent.id).providerAccountId, undefined, "The agent is on another account.");
    assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
    await runCauseEffect(accounts.setPool("claude", null));
    await restart();
    return { models: ran.map((turn) => turn.model) };
  });

  await check("out of usage credits stays a spent balance and shows the reason", async () => {
    const agent = await create("CreditsOut");
    await waitFor("the first turn of CreditsOut to end", () =>
      service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const since = events.length;
    const outcome = await send(agent.id, "capped-credits-out work");
    assert.equal(outcome.status, "failed", "The message fails.");
    const shown = errorsFor(agent.id, since).map((event) => (event.type === "error" ? event.message : ""));
    assert.equal(shown.length, 1, "The chat shows the reason once.");
    assert.ok(shown[0]?.includes(CREDITS_OUT), "The chat shows Claude's text.");
    assert.deepEqual(usageLimitNotices(agent.id, since), [], "No usage limit holds the agent.");
    return { shown };
  });

  const OWN_LIMIT_MINUTES = 60;
  const switchNotes = async (agentId: string) => {
    const snapshot = await runCauseEffect(service.readConversation(agentId));
    return snapshot.messages
      .filter((message) => message.itemType?.startsWith(MODEL_SWITCH_ITEM_TYPE_PREFIX))
      .map((message) => message.text);
  };
  const passTime = async (byMinutes: number) => {
    const end = Date.now() + byMinutes * 60_000;
    await advanceClockUntil(`${byMinutes} minutes`, () => Date.now() >= end, (byMinutes + 1) * 60_000);
  };
  const modelsOf = async (agentId: string, texts: string[]) => {
    const before = turns().length;
    for (const text of texts) {
      const outcome = await send(agentId, text);
      assert.equal(outcome.status, "completed", `"${text}" completes: ${outcome.error}`);
    }
    return turns()
      .slice(before)
      .map((turn) => turn.model);
  };
  const reachOwnLimit = async (agent: { id: string; name: string }) => {
    writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + OWN_LIMIT_MINUTES * 60));
    const outcome = await send(agent.id, `usage-empty case:${agent.name.toLowerCase().replaceAll(" ", "-")}`);
    assert.equal(outcome.status, "completed", `The task completes on the first backup: ${outcome.error}`);
    assert.equal(agentOf(agent.id).model, PRIMARY, "The usage limit moved the agent to its first backup.");
  };
  const onFirstBackup = async (name: string, backupModels: AgentBackupModels = automaticBackups) => {
    const agent = await createCodex(name, backupModels);
    await reachOwnLimit(agent);
    return agent;
  };
  const withoutNewAgents = async (run: () => Promise<unknown>) => {
    const kept = new Set(store.list().map((agent) => agent.id));
    const detail = await run();
    for (const { id } of store.list().filter((agent) => !kept.has(agent.id))) {
      await waitFor("the agent to be idle", () =>
        service
          .listQueue(id)
          .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status)),
      );
      for (let tries = 0; store.list().some((agent) => agent.id === id); tries += 1) {
        const removal = await Effect.runPromise(Effect.result(service.deleteAgent(id)));
        if (Result.isFailure(removal) && tries === 100) throw removal.failure;
        await settle();
      }
    }
    return detail;
  };
  const higherBackupCheck = (name: string, run: () => Promise<unknown>) =>
    check(name, async () => {
      await restart();
      failing([]);
      startClockControl();
      try {
        return await withoutNewAgents(run);
      } finally {
        stopClockControl();
        failing([]);
        writeFileSync(usageWindowFile, "");
      }
    });
  const afterProviderError = () => sourceText("status.agent.modelReturnedAfterError", { model: modelName(PRIMARY) });
  const availableAgain = () => sourceText("status.agent.modelReturnedWhenListed", { model: modelName(PRIMARY) });

  await higherBackupCheck("a provider error on the first backup ends and the agent goes back up to it", async () => {
    const agent = await onFirstBackup("Step up error");
    failing([PRIMARY]);
    assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
    failing([]);
    assert.deepEqual(await modelsOf(agent.id, ["during the hold"]), [BACKUP], "The hold keeps the lower backup.");
    await passTime(11);
    assert.equal(agentOf(agent.id).model, BACKUP, "An agent with no waiting work does not move.");
    assert.deepEqual(await modelsOf(agent.id, ["one", "two"]), [PRIMARY, PRIMARY], "The first backup answers again.");
    assert.equal(agentOf(agent.id).usageLimitReturn?.provider, "codex", "The agent still goes back to its own model.");
    const notes = await switchNotes(agent.id);
    assert.equal(notes.at(-1), afterProviderError(), "The chat says that the agent went back up.");
    await advanceClockUntil("the own model", () => agentOf(agent.id).provider === "codex", 3 * 60 * 60_000);
    assert.equal(agentOf(agent.id).usageLimitReturn, undefined, "Nothing is left to go back to.");
    return { notes: await switchNotes(agent.id) };
  });

  await higherBackupCheck("a usage limit on the first backup ends and the agent goes back up to it", async () => {
    const agent = await onFirstBackup("Step up limit");
    assert.deepEqual(await modelsOf(agent.id, ["usage-work case:step-up-limit"]), [PRIMARY, BACKUP]);
    assert.deepEqual(await modelsOf(agent.id, ["during the limit"]), [BACKUP], "The limit keeps the lower backup.");
    await passTime(5);
    assert.deepEqual(await modelsOf(agent.id, ["still limited"]), [BACKUP], "No proof keeps the lower backup.");
    const models: string[] = [];
    for (let round = 0; round < 5 && models.at(-1) !== PRIMARY; round += 1) {
      await passTime(6);
      models.push(...(await modelsOf(agent.id, [`round ${round}`])));
    }
    assert.equal(models.at(-1), PRIMARY, "The agent tries the first backup after the hold.");
    assert.equal(agentOf(agent.id).usageLimitReturn?.provider, "codex", "The agent still goes back to its own model.");
    const notes = await switchNotes(agent.id);
    assert.equal(notes.at(-1), sourceText("status.agent.modelTriedAfterLimit", { model: modelName(PRIMARY) }));
    return { models, notes };
  });

  await higherBackupCheck("after a restart the agent waits for proof before it goes back up", async () => {
    const agent = await onFirstBackup("Step up restart");
    assert.deepEqual(await modelsOf(agent.id, ["usage-work case:step-up-restart"]), [PRIMARY, BACKUP]);
    await restart();
    assert.deepEqual(await modelsOf(agent.id, ["after the restart"]), [BACKUP], "A restart is not proof.");
    assert.equal(agentOf(agent.id).usageLimitReturn?.provider, "codex", "The agent still goes back to its own model.");
    const models: string[] = [];
    for (let round = 0; round < 5 && models.at(-1) !== PRIMARY; round += 1) {
      await passTime(6);
      models.push(...(await modelsOf(agent.id, [`round ${round}`])));
    }
    assert.equal(models.at(-1), PRIMARY, "The agent tries the first backup after the hold.");
    return { models };
  });

  for (const [name, backupModels] of [
    ["Card outside order", { automatic: true, order: [{ provider: "claude", model: PRIMARY }] }],
    ["Card ask first", { ...automaticBackups, automatic: false }],
  ] satisfies [string, AgentBackupModels][]) {
    await higherBackupCheck(`a model chosen on the usage limit card stays (${name})`, async () => {
      writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + OWN_LIMIT_MINUTES * 60));
      const agent = await createCodex(name, { ...backupModels, automatic: false });
      await submit(agent.id, "usage-empty case:card");
      await waitFor("the usage limit to hold the agent", () =>
        service.getRuntimeSnapshot().usageLimits?.some((limit) => limit.agentId === agent.id),
      );
      await runCauseEffect(
        service.updateAgent({ agentId: agent.id, provider: "claude", model: BACKUP, leaveUsageLimit: true }),
      );
      await waitFor("the chosen model to answer", () =>
        service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
      );
      await runCauseEffect(service.updateAgent({ agentId: agent.id, backupModels }));
      assert.equal(agentOf(agent.id).usageLimitReturn?.provider, "codex", "The card keeps the own model.");
      await passTime(11);
      const models = await modelsOf(agent.id, ["one", "two"]);
      assert.deepEqual(models, [BACKUP, BACKUP], "The agent stays on the model that the user chose.");
      return { models };
    });
  }

  await higherBackupCheck("a first backup that refuses the model for its credits is tried one time", async () => {
    const other = await create("CreditsHelper");
    await waitFor("the first turn of CreditsHelper to end", () =>
      service.listQueue(other.id).deliveries.every((delivery) => delivery.status === "completed"),
    );
    const agent = await onFirstBackup("Step up refused");
    failing([PRIMARY]);
    assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
    failing([]);
    assert.deepEqual(await modelsOf(other.id, ["the first backup works again"]), [PRIMARY]);
    await passTime(11);
    refuseModelSwitch([PRIMARY, "no-credits"]);
    try {
      assert.deepEqual(await modelsOf(agent.id, ["refused for its credits"]), [BACKUP], "The lower backup answers.");
      const notes = await switchNotes(agent.id);
      assert.ok(notes.includes(availableAgain()), "The agent tried the first backup.");
      const models: string[] = [];
      for (let round = 0; round < 3; round += 1) {
        await passTime(12);
        models.push(...(await modelsOf(agent.id, [`round ${round}`])));
      }
      assert.deepEqual(models, [BACKUP, BACKUP, BACKUP], "The agent stays until the user adds credits.");
      assert.deepEqual(await switchNotes(agent.id), notes, "The agent does not switch again.");
      return { models, notes };
    } finally {
      refuseModelSwitch([]);
    }
  });

  await higherBackupCheck("a first backup that refuses each request gets one more try", async () => {
    const agent = await onFirstBackup("Step up refusal");
    assert.deepEqual(await modelsOf(agent.id, ["refused-request work"]), [PRIMARY, BACKUP]);
    const models: string[][] = [];
    for (let round = 0; round < 4; round += 1) {
      await passTime(12);
      models.push(await modelsOf(agent.id, [`refused-request round ${round}`]));
    }
    assert.deepEqual(models, [[PRIMARY, BACKUP], [BACKUP], [BACKUP], [BACKUP]], "One more try, then no switch.");
    const notes = await switchNotes(agent.id);
    assert.ok(!notes.includes(availableAgain()), "The chat does not say that the first backup is available.");
    return { models, notes };
  });

  await higherBackupCheck(
    "one refused request after the agent went back up does not block the first backup",
    async () => {
      const agent = await onFirstBackup("Step up later refusal");
      failing([PRIMARY]);
      assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
      failing([]);
      await passTime(11);
      assert.deepEqual(await modelsOf(agent.id, ["works again"]), [PRIMARY], "The agent went back up.");
      assert.deepEqual(await modelsOf(agent.id, ["refused-request once"]), [PRIMARY, BACKUP]);
      await passTime(11);
      const models = await modelsOf(agent.id, ["one", "two"]);
      assert.deepEqual(models, [PRIMARY, PRIMARY], "The first backup answers again.");
      return { models };
    },
  );

  await higherBackupCheck("each failed try of a first backup makes the next wait longer", async () => {
    const agent = await onFirstBackup("Step up outage");
    failing([PRIMARY]);
    assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
    const models: string[][] = [];
    for (let round = 0; round < 4; round += 1) {
      await passTime(12);
      models.push(await modelsOf(agent.id, [`round ${round}`]));
    }
    assert.deepEqual(models, [[PRIMARY, BACKUP], [BACKUP], [PRIMARY, BACKUP], [BACKUP]], "The second wait is longer.");
    assert.ok(!(await switchNotes(agent.id)).includes(availableAgain()), "No note says that it is available.");
    return { models };
  });

  for (const refusal of ["rate limit", "credits"] as const) {
    for (const via of ["channel", "WhatsApp"] as const) {
      await higherBackupCheck(`${via} work continues when a move up is refused (${refusal})`, async () => {
        const id = `${via} ${refusal}`.toLowerCase().replaceAll(" ", "-");
        const helper = await create(`Helper-${id}`);
        await waitFor("the first turn of the helper to end", () =>
          service.listQueue(helper.id).deliveries.every((delivery) => delivery.status === "completed"),
        );
        const agent = await onFirstBackup(`Step up ${id}`);
        failing([PRIMARY]);
        assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
        failing([]);
        const channelId = randomUUID();
        const author = { id: "local", name: "Alex" };
        const operation = () => ({ channelId, operationId: randomUUID() });
        const target = { recipientAgentId: agent.id, replyToMessageId: null, attachmentDraftIds: [] };
        const ends: string[] = [];
        const stopListening = service.messaging.onActivity((activity) => {
          if (activity.type === "finished" && activity.link.platformChannelId === `${id}@g.us`)
            ends.push(activity.status);
        });
        const connection = service.messaging.store.ensureConnection("whatsapp", "48100000000", "Phone");
        service.messaging.store.updateConnection(connection.connectionId, { enabled: true });
        if (via === "channel") {
          const members = [{ agentId: agent.id }];
          const draft = { name: id, title: "", instructions: "Answer.", leadAgentId: agent.id, members };
          await runCauseEffect(service.channels.command({ ...operation(), type: "save", draft }, author));
        }
        const work = async (text: string, count: number) => {
          const before = turns().length;
          if (via === "channel") {
            await runCauseEffect(service.channels.command({ ...operation(), type: "send", text, ...target }, author));
            const settled = await waitFor(`"${text}" to end`, () => {
              const tasks = service.channels.store.tasks(channelId);
              return (
                tasks.length === count && tasks.every((task) => !["queued", "running"].includes(task.state)) && tasks
              );
            });
            assert.ok(
              settled.every((task) => task.state === "completed"),
              `Each channel task completes: ${settled.map((task) => task.state).join(", ")}`,
            );
          } else {
            await runCauseEffect(
              service.messaging.receive({
                connectionId: connection.connectionId,
                agentId: agent.id,
                platformChannelId: `${id}@g.us`,
                threadKey: id,
                isDirect: false,
                title: "Group",
                text,
                sourcePaths: [],
                origin: { authorId: "48200000000", authorName: "Client", platformMessageId: `${id}-${count}` },
                idempotencyKey: `whatsapp:${id}-${count}`,
              }),
            );
            await waitFor(`"${text}" to end`, () => ends.length === count);
            assert.equal(ends.at(-1), "completed", "The conversation gets an answer.");
          }
          return turns()
            .slice(before)
            .map((turn) => turn.model);
        };
        try {
          assert.deepEqual(await work("open the session", 1), [BACKUP], "The lower backup answers.");
          assert.deepEqual(await modelsOf(helper.id, ["the first backup works again"]), [PRIMARY]);
          await passTime(11);
          refuseModelSwitch(refusal === "credits" ? [PRIMARY, "no-credits"] : [PRIMARY]);
          const models: string[] = [];
          for (const count of [2, 3, 4]) models.push(...(await work(`work ${count}`, count)));
          assert.deepEqual(models, [BACKUP, BACKUP, BACKUP], "The lower backup answers each request.");
          assert.equal(agentOf(agent.id).model, BACKUP, "The agent went back to the lower backup.");
          const notes = await switchNotes(agent.id);
          assert.equal(notes.filter((note) => note === availableAgain()).length, 1, "The agent moved up one time.");
          return { models, notes };
        } finally {
          stopListening();
          refuseModelSwitch([]);
        }
      });
    }
  }

  const NETWORK_LINE = "token refresh failed due to network error: dial tcp";
  const ENDED_LINE = 'token refresh failed: oauth2: "invalid_grant" "Bad Request"';
  for (const [reason, lines, limitMinutes] of [
    ["cannot reach Google", [NETWORK_LINE], 3],
    ["lost its sign-in", [ENDED_LINE], 1],
    ["lost its sign-in for two agents at once", [ENDED_LINE, ENDED_LINE], 1],
    ["lost its sign-in while another agent waits for its next try", [NETWORK_LINE, ENDED_LINE], 1],
  ] satisfies [string, string[], number][]) {
    await higherBackupCheck(`a routine run goes back down when Gemini ${reason} after a move up`, async () => {
      const agents: { id: string }[] = [];
      for (const [index] of lines.entries())
        agents.push(
          await createCodex(`Gemini ${reason} ${index}`, {
            automatic: true,
            order: [
              { provider: "antigravity", model: GEMINI_MODEL },
              { provider: "claude", model: BACKUP },
            ],
          }),
        );
      writeFileSync(usageWindowFile, String(Math.floor(Date.now() / 1000) + OWN_LIMIT_MINUTES * 60));
      for (const agent of agents) {
        await send(agent.id, "usage-empty case:gemini");
        assert.equal(agentOf(agent.id).provider, "antigravity", "The usage limit moved the agent to Gemini.");
      }
      parkedFromMs = QUICK_TRY_MS;
      try {
        writeFileSync(geminiFails, "");
        for (const agent of agents) await send(agent.id, "fail on Gemini");
        for (const agent of agents) assert.equal(agentOf(agent.id).model, BACKUP, "The agent is on the lower backup.");
        await rm(geminiFails);
        await passTime(11);
        const refusals = () => readLog<{ refused?: boolean }>(geminiLog).filter((entry) => entry.refused).length;
        const refusedBefore = refusals();
        const before = turns().length;
        const startedAt = Date.now();
        const runs: string[] = [];
        const status = (id: string) => mailbox.getDelivery(id)?.delivery.status ?? "";
        for (const [index, agent] of agents.entries()) {
          const line = lines[index] ?? "";
          if (index > 0 && line !== lines[index - 1])
            await waitFor(
              "the first agent to wait for its next try",
              () => refusals() > refusedBefore + 1 && runs.every((id) => status(id) === "queued"),
            );
          writeFileSync(geminiRefused, line);
          const routine = service.createRoutine({
            agentId: agent.id,
            name: "Webhook check",
            instruction: "Report the event.",
            active: false,
            timezone: "UTC",
            schedule: { kind: "daily", time: "09:00" },
            runIn: "chat",
          });
          const run = await runCauseEffect(service.testRoutine({ agentId: agent.id, routineId: routine.id }));
          runs.push(run.deliveryId ?? "");
        }
        const limit = startedAt + limitMinutes * 60_000;
        const ended = () => runs.every((id) => status(id) === "completed");
        while (!ended()) {
          await waitFor("the runs to wait or end", () =>
            runs.every((id) => ["queued", "completed"].includes(status(id))),
          );
          await advanceClockUntil(
            "the next try",
            () => ended() || runs.some((id) => !["queued", "completed"].includes(status(id))),
            limit - Date.now(),
          );
          await settle();
        }
        assert.ok(refusals() > refusedBefore, "The agent tried Gemini first.");
        assert.deepEqual(
          turns()
            .slice(before)
            .map((turn) => turn.model),
          agents.map(() => BACKUP),
          "Each run finishes on the lower backup, with no long wait.",
        );
        for (const agent of agents) assert.equal(agentOf(agent.id).model, BACKUP, "The agent is back down.");
        return { refusals: refusals() - refusedBefore, minutes: (Date.now() - startedAt) / 60_000 };
      } finally {
        parkedFromMs = PARKED_TIMER_MS;
        await rm(geminiFails, { force: true });
        await rm(geminiRefused, { force: true });
      }
    });
  }

  for (const failure of ["overload", "rate limit"] as const)
    await higherBackupCheck(`one failed try by three agents makes the next wait 20 minutes (${failure})`, async () => {
      const agents: { id: string; name: string }[] = [];
      for (const name of ["Outage one", "Outage two", "Outage three"])
        agents.push(await createCodex(`${name} ${failure}`, automaticBackups));
      for (const agent of agents) await reachOwnLimit(agent);
      const all = async (text: string) => {
        const before = turns().length;
        const outcomes = await Promise.all(agents.map((agent) => send(agent.id, text)));
        assert.ok(
          outcomes.every((outcome) => outcome.status === "completed"),
          `Each message completes: ${text}`,
        );
        return turns()
          .slice(before)
          .filter((turn) => turn.model === PRIMARY).length;
      };
      failing([PRIMARY]);
      await all("fail on the first backup");
      if (failure === "rate limit") {
        failing([]);
        refuseModelSwitch([PRIMARY]);
      }
      try {
        await passTime(12);
        const tries = await all("try the first backup");
        if (failure === "overload") assert.ok(tries >= 1, "The agents try the first backup after the first wait.");
        else assert.equal(tries, 0, "The first backup refuses each agent before its turn.");
        failing([]);
        refuseModelSwitch([]);
        await passTime(12);
        assert.equal(await all("during the second wait"), 0, "The second wait keeps the lower backup.");
        await passTime(9);
        assert.equal(await all("after the second wait"), 3, "Each agent goes back up after 20 minutes.");
        return { tries };
      } finally {
        refuseModelSwitch([]);
      }
    });

  await higherBackupCheck("a refused request of one agent does not move another agent down", async () => {
    const refusedAgent = await createCodex("Refused one", automaticBackups);
    const other = await createCodex("Other one", automaticBackups);
    for (const agent of [refusedAgent, other]) await reachOwnLimit(agent);
    assert.deepEqual(await modelsOf(refusedAgent.id, ["refused-request work"]), [PRIMARY, BACKUP]);
    assert.deepEqual(await modelsOf(other.id, ["plain work"]), [PRIMARY], "The other agent stays on the first backup.");
    await passTime(12);
    assert.deepEqual(await modelsOf(refusedAgent.id, ["refused-request again"]), [PRIMARY, BACKUP]);
    await passTime(21);
    assert.deepEqual(await modelsOf(other.id, ["plain again"]), [PRIMARY], "The other agent still stays there.");
    return { other: agentOf(other.id).model };
  });

  for (const [failure, text, laterModel] of [
    ["overload", "fail beside the thread", PRIMARY],
    ["refused request", "refused-request beside the thread", BACKUP],
  ] as const)
    await higherBackupCheck(`an older thread does not end the wait after a failed move up (${failure})`, async () => {
      await rm(heldTurnFile, { force: true });
      const agent = await onFirstBackup(`Older thread ${laterModel === PRIMARY ? "one" : "two"}`);
      failing([PRIMARY]);
      assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
      failing([]);
      await passTime(12);
      const before = turns().length;
      const task = await runCauseEffect(service.startTask({ agentId: agent.id, text: "held-answer" }));
      await waitFor("the thread to start on the first backup", () =>
        turns()
          .slice(before)
          .some((turn) => turn.model === PRIMARY && turn.input.includes("held-answer")),
      );
      if (failure === "overload") failing([PRIMARY]);
      const sent = send(agent.id, text);
      await waitFor("the message to fail on the first backup", () =>
        turns()
          .slice(before)
          .some((turn) => turn.model === PRIMARY && turn.input.includes(text)),
      );
      await settle();
      failing([]);
      writeFileSync(heldTurnFile, "release");
      await waitFor("the thread to complete", () =>
        service.readTask(agent.id, task.id).messages.some((message) => message.text === "Done."),
      );
      const outcome = await sent;
      assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
      await passTime(12);
      assert.deepEqual(await modelsOf(agent.id, ["during the wait"]), [BACKUP], "The longer wait still runs.");
      await passTime(12);
      const later = await modelsOf(agent.id, ["after the wait"]);
      assert.deepEqual(later, [laterModel], "Only an overload lets the agent go back up.");
      return { later };
    });

  await higherBackupCheck("an error that cannot run again after a move up sends the next message down", async () => {
    const agent = await onFirstBackup("Step up acted");
    failing([PRIMARY]);
    assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
    failing([]);
    await passTime(12);
    const refused = await send(agent.id, "refused-request-after-work");
    assert.equal(refused.status, "failed", "The request fails after the agent wrote text.");
    await passTime(12);
    assert.deepEqual(await modelsOf(agent.id, ["next"]), [BACKUP], "The next message runs on the lower backup.");
    return { model: agentOf(agent.id).model };
  });

  await higherBackupCheck("a failed move up does not count at the next limit of the own model", async () => {
    const agent = await onFirstBackup("Step up next limit");
    failing([PRIMARY]);
    assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
    await passTime(12);
    assert.deepEqual(await modelsOf(agent.id, ["fail again"]), [PRIMARY, BACKUP]);
    failing([]);
    await advanceClockUntil("the own model", () => agentOf(agent.id).provider === "codex", 3 * 60 * 60_000);
    const noted = (await switchNotes(agent.id)).length;
    await reachOwnLimit(agent);
    assert.deepEqual(await modelsOf(agent.id, ["one"]), [PRIMARY], "The agent stays on the first backup.");
    const notes = (await switchNotes(agent.id)).slice(noted);
    assert.equal(notes.length, 1, `The agent switches one time: ${notes.join(" ")}`);
    return { notes };
  });

  const outageWork: Record<string, (agent: { id: string }, round: number) => Promise<void>> = {
    "a started chat turn": async (agent, round) => {
      const outcome = await send(agent.id, `act-then-fail ${round}`);
      assert.equal(outcome.status, "completed", `The message completes: ${outcome.error}`);
    },
    "a thread": async (agent, round) => {
      const task = await runCauseEffect(service.startTask({ agentId: agent.id, text: `work ${round}` }));
      await waitFor("the thread to complete", () =>
        service.readTask(agent.id, task.id).messages.some((message) => message.text === "Done."),
      );
    },
    "a routine": async (agent, round) => {
      const { id: routineId } = service.createRoutine({
        agentId: agent.id,
        name: `Outage check ${round}`,
        instruction: "Check the build and report.",
        active: false,
        timezone: "UTC",
        schedule: { kind: "daily", time: "09:00" },
        runIn: "thread",
      });
      await runCauseEffect(service.testRoutine({ agentId: agent.id, routineId }));
      const status = await waitFor("the routine run to end", () => {
        const run = service.listRoutineRuns({ agentId: agent.id, routineId })[0]?.status;
        return run && run !== "running" && run !== "queued" ? run : null;
      });
      assert.equal(status, "succeeded", "The routine run succeeds.");
    },
    "a channel task": async (agent, round) => {
      await completedChannelTask(await assignChannelWork(agent.id, `Outage ${round}`, `work ${round}`));
    },
    "a started channel task": async (agent, round) => {
      await completedChannelTask(await assignChannelWork(agent.id, `Outage ${round}`, `act-then-fail ${round}`));
    },
  };
  for (const [kind, work] of Object.entries(outageWork))
    await higherBackupCheck(`${kind} completes when the first backup is still down after the wait`, async () => {
      const agent = await onFirstBackup(`Outage ${kind}`);
      failing([PRIMARY]);
      assert.deepEqual(await modelsOf(agent.id, ["fail on the first backup"]), [PRIMARY, BACKUP]);
      const models: string[][] = [];
      for (let round = 0; round < 3; round += 1) {
        await passTime(12);
        const before = turns().length;
        await work(agent, round);
        models.push(
          turns()
            .slice(before)
            .map((turn) => turn.model),
        );
        assert.equal(agentOf(agent.id).model, BACKUP, "The agent is on its lower backup again.");
      }
      assert.deepEqual(models, [[PRIMARY, BACKUP], [BACKUP], [PRIMARY, BACKUP]], "The second wait is longer.");
      return { models };
    });

  const withSecondAccount = async (
    pooled: boolean,
    run: (accountId: string) => Promise<unknown>,
    strategy?: "fillFirst",
  ) => {
    const accounts = new ProviderAccountStore(
      join(userData, "openbot-provider-accounts-v1.json"),
      join(root, "provider-accounts"),
    );
    await runCauseEffect(accounts.load());
    const second = accounts.list("claude")[0] ?? (await runCauseEffect(accounts.create("claude")));
    assert.ok(second, "The second Claude account exists.");
    await runCauseEffect(
      accounts.setPool("claude", pooled ? { leftOut: [], ...(strategy ? { strategy } : {}) } : null),
    );
    await restart(accounts);
    await waitFor("the second Claude account to connect", () =>
      service
        .getStatus()
        .providers?.find((row) => row.id === "claude")
        ?.accounts?.some((candidate) => candidate.id === second.id && candidate.state === "connected"),
    );
    failing([]);
    startClockControl();
    try {
      return await withoutNewAgents(() => run(second.id));
    } finally {
      stopClockControl();
      failing([]);
      writeFileSync(usageWindowFile, "");
      await runCauseEffect(accounts.setPool("claude", null));
      await restart();
    }
  };

  await check("a first backup with no credits is not tried again by itself", () =>
    withSecondAccount(false, async (accountId) => {
      await createCodex("Step up warm-up");
      const agent = await create("StepUpSpent");
      await waitFor("the first turn of StepUpSpent to end", () =>
        service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
      );
      await runCauseEffect(
        service.updateAgent({
          agentId: agent.id,
          backupModels: {
            automatic: true,
            order: [
              { provider: "codex", model: CODEX_MODEL },
              { provider: "claude", model: BACKUP, providerAccountId: accountId },
            ],
          },
        }),
      );
      assert.deepEqual(await modelsOf(agent.id, ["capped-frame usage-spent usage-empty"]), [PRIMARY, BACKUP]);
      const spent = sourceText("status.agent.modelSwitchedForSpentBalance", {
        previous: ownCodex(),
        model: `Claude · ${modelName(BACKUP)}`,
      });
      const notes = await switchNotes(agent.id);
      assert.ok(notes.includes(spent), "The chat says that the first backup has no credits.");
      const codexTurns = readLog<CodexTurn>(codexLog).length;
      const models: string[] = [];
      for (let round = 0; round < 3; round += 1) {
        await passTime(12);
        models.push(...(await modelsOf(agent.id, [`round ${round}`])));
      }
      assert.deepEqual(models, [BACKUP, BACKUP, BACKUP], "The agent stays until the user adds credits.");
      assert.equal(readLog<CodexTurn>(codexLog).length, codexTurns, "The first backup gets no message.");
      assert.deepEqual(await switchNotes(agent.id), notes, "The agent does not switch again.");
      return { models };
    }),
  );

  await check("a first backup that refuses for its credits is not tried again by itself", () =>
    withSecondAccount(false, async (accountId) => {
      const agent = await onFirstBackup("Step up credits", {
        automatic: true,
        order: [
          { provider: "claude", model: PRIMARY },
          { provider: "claude", model: BACKUP, providerAccountId: accountId },
        ],
      });
      assert.deepEqual(await modelsOf(agent.id, ["capped-credits-out work"]), [PRIMARY, BACKUP]);
      const notes = await switchNotes(agent.id);
      const models: string[] = [];
      for (let round = 0; round < 3; round += 1) {
        await passTime(12);
        models.push(...(await modelsOf(agent.id, [`round ${round}`])));
      }
      assert.deepEqual(models, [BACKUP, BACKUP, BACKUP], "The agent stays until the user adds credits.");
      assert.deepEqual(await switchNotes(agent.id), notes, "The agent does not switch again.");
      return { models, notes };
    }),
  );

  await check("a channel lead does not go back up to a backup that refused its routing for credits", () =>
    withSecondAccount(false, async (accountId) => {
      const lead = await onFirstBackup("Step up lead", {
        automatic: true,
        order: [
          { provider: "claude", model: PRIMARY },
          { provider: "claude", model: BACKUP, providerAccountId: accountId },
        ],
      });
      const member = await create("LeadHelper");
      const author = { id: "local", name: "Alex" };
      const channelId = randomUUID();
      const operation = () => ({ channelId, operationId: randomUUID() });
      const members = [{ agentId: lead.id }, { agentId: member.id }];
      const draft = { name: "Credits", title: "", instructions: "Answer.", leadAgentId: lead.id, members };
      await runCauseEffect(service.channels.command({ ...operation(), type: "save", draft }, author));
      const before = turns().length;
      const text = "capped-credits-out question";
      const target = { recipientAgentId: null, replyToMessageId: null, attachmentDraftIds: [] };
      await runCauseEffect(service.channels.command({ ...operation(), type: "send", text, ...target }, author));
      await waitFor("the refused routing to move the lead", () => agentOf(lead.id).model === BACKUP);
      await waitFor("the channel work to end", () =>
        service.channels.store.tasks(channelId).every((task) => !["queued", "running"].includes(task.state)),
      );
      const refused = turns()
        .slice(before)
        .filter((turn) => turn.model === PRIMARY && turn.input.includes(text));
      const notes = await switchNotes(lead.id);
      const models: string[] = [];
      for (let round = 0; round < 3; round += 1) {
        await passTime(12);
        models.push(...(await modelsOf(lead.id, [`round ${round}`])));
      }
      assert.deepEqual(models, [BACKUP, BACKUP, BACKUP], "The lead stays until the user adds credits.");
      assert.deepEqual(await switchNotes(lead.id), notes, "The lead does not switch again.");
      return { refused: refused.length, models, notes };
    }),
  );

  await check("a pooled agent goes back up to the account that still has credits", () =>
    withSecondAccount(true, async (accountId) => {
      const agent = await onFirstBackup("Step up pool credits", {
        automatic: true,
        order: [
          { provider: "claude", model: PRIMARY },
          { provider: "claude", model: BACKUP, providerAccountId: accountId },
        ],
      });
      await modelsOf(agent.id, ["capped-credits-out work"]);
      assert.equal(agentOf(agent.id).model, PRIMARY, "The other account answers with the same model.");
      assert.equal(agentOf(agent.id).providerAccountId, accountId, "The agent is on the other account.");
      failing([PRIMARY]);
      await modelsOf(agent.id, ["fail on the first backup"]);
      assert.equal(agentOf(agent.id).model, BACKUP, "The provider error moved the agent to the lower backup.");
      failing([]);
      await passTime(11);
      assert.deepEqual(await modelsOf(agent.id, ["one", "two"]), [PRIMARY, PRIMARY], "The first backup answers again.");
      assert.equal(agentOf(agent.id).providerAccountId, accountId, "The agent is on the account that has credits.");
      return { notes: await switchNotes(agent.id) };
    }),
  );

  await check("a pooled agent goes back up one time and does not switch again", () =>
    withSecondAccount(true, async () => {
      const agent = await onFirstBackup("Step up pool");
      failing([PRIMARY]);
      const failed = await modelsOf(agent.id, ["fail on the first backup"]);
      assert.equal(failed.at(-1), BACKUP, "The agent moves to the lower backup when each account fails.");
      failing([]);
      await passTime(11);
      const noted = (await switchNotes(agent.id)).length;
      const models = await modelsOf(agent.id, ["one", "two", "three", "four"]);
      assert.deepEqual(models, [PRIMARY, PRIMARY, PRIMARY, PRIMARY], "The first backup answers each message.");
      const notes = await switchNotes(agent.id);
      assert.equal(notes.length, noted + 1, "The agent switched one time.");
      return { failed, models, notes };
    }),
  );

  await check("a provider error of one pooled agent does not move another agent off the account", () =>
    withSecondAccount(
      true,
      async () => {
        const pooled = async (name: string) => {
          const agent = await create(name);
          await waitFor(`the first turn of ${name} to end`, () =>
            service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
          );
          return agent;
        };
        const accountsOf = async (agentId: string, text: string) => {
          const before = turns().length;
          const outcome = await send(agentId, text);
          assert.equal(outcome.status, "completed", `"${text}" completes: ${outcome.error}`);
          return turns()
            .slice(before)
            .map((turn) => (turn.config === defaultClaudeConfig ? "first" : "second"));
        };
        const failer = await pooled("PoolFailer");
        const other = await pooled("PoolOther");
        assert.deepEqual(await accountsOf(other.id, "before"), ["first"], "Both agents share the account.");
        const moved = await accountsOf(failer.id, "overload-first-account");
        assert.deepEqual(moved, ["first", "second"], "The failed agent moves to the other account.");
        const stayed = await accountsOf(other.id, "after");
        assert.deepEqual(stayed, ["first"], "The other agent stays on its account.");
        const pool = service.getStatus().providers?.find((row) => row.id === "claude")?.accountPool;
        assert.equal(pool?.inUse, DEFAULT_PROVIDER_ACCOUNT_ID, "The account in use does not change for one agent.");
        return { moved, stayed };
      },
      "fillFirst",
    ),
  );

  for (const [name, form] of [
    ["HeldSpender", "capped-frame"],
    ["EventFirstSpender", "capped-event-first"],
    ["EventAfterSpender", "capped-event-after"],
  ] as const) {
    await check(`a spend cap refusal with a reset holds the message with no pool and no backup (${form})`, async () => {
      const agent = await create(name);
      await waitFor(`the first turn of ${name} to end`, () =>
        service.listQueue(agent.id).deliveries.every((delivery) => delivery.status === "completed"),
      );
      const since = events.length;
      const receipt = await runCauseEffect(service.sendMessage({ agentId: agent.id, text: `${form} work` }));
      const deliveryId = receipt.deliveries[0]?.id;
      assert.ok(deliveryId, "The message has a delivery.");
      await waitFor("the usage limit to hold the agent", () => usageLimitNotices(agent.id, since).length > 0);
      await waitFor(
        "the message to wait for the reset",
        () => mailbox.getDelivery(deliveryId)?.delivery.status === "queued",
      );
      const refused = turns().filter((turn) => turn.input.includes(`${form} work`));
      assert.equal(refused.length, 1, "The refused turn ran once.");
      assert.deepEqual(errorsFor(agent.id, since), [], "No error shows.");
      return { status: mailbox.getDelivery(deliveryId)?.delivery.status };
    });
  }

  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await runCauseEffect(service.stop()).catch(() => {});
  report.checkedAt = new Date().toISOString();
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  for (const entry of report.checks) process.stdout.write(`PASS ${entry.name}\n`);
  process.stdout.write(`${report.passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (report.error) process.stdout.write(`${report.error}\n`);
}
