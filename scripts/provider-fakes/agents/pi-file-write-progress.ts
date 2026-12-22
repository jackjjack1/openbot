import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { isDynamicRecord, type DynamicRecord as RpcRecord } from "@openbot/contracts/runtime-values";

if (process.argv.includes("--version")) {
  process.stdout.write("1.6.0\n");
  process.exit(0);
}

let sessionFile = join(process.env.FAKE_DIR ?? process.cwd(), `pi-${process.pid}.jsonl`);
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };

function write(record: RpcRecord): void {
  process.stdout.write(`${JSON.stringify(record)}\n`);
}

function answer(command: RpcRecord, data: RpcRecord = {}): void {
  write({ type: "response", id: command.id, command: command.type, success: true, data });
}

function refuse(command: RpcRecord, error: string): void {
  write({ type: "response", id: command.id, command: command.type, success: false, error });
}

function assistant(content: RpcRecord[], stopReason = "stop"): void {
  write({ type: "message_end", message: { role: "assistant", content, stopReason, usage } });
}

function answerWith(text: string): void {
  write({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text } });
  assistant([{ type: "text", text }]);
}

async function tool(
  id: string,
  toolName: string,
  args: RpcRecord,
  written: () => Promise<void> = async () => {},
): Promise<void> {
  write({ type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, id, toolName } });
  await written();
  const delta = JSON.stringify(args);
  write({ type: "message_update", assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta } });
  assistant([{ type: "toolCall", id, name: toolName, arguments: args }], "toolUse");
  write({ type: "tool_execution_start", toolCallId: id, toolName, args });
  const result = { content: [{ type: "text", text: "ok" }] };
  write({ type: "tool_execution_end", toolCallId: id, toolName, args, isError: false, result });
}

async function released(suffix = ""): Promise<void> {
  while (!existsSync(`${process.env.FAKE_RELEASE}${suffix}`)) await new Promise((done) => setTimeout(done, 25));
}

async function turn(text: string): Promise<void> {
  if (text.includes("LONG-WRITE")) {
    await tool("call_quick", "bash", { command: "true" });
    await tool("call_long", "write", { path: "story.txt", content: "Story" }, released);
  }
  if (text.includes("DROPPED-WRITE")) {
    const start = { type: "toolcall_start", contentIndex: 0, id: "call_dropped", toolName: "write" };
    write({ type: "message_update", assistantMessageEvent: start });
    await released("-drop");
    assistant([], "error");
    await released("-dropped");
  }
  answerWith("Done.");
  write({ type: "agent_settled" });
}

const handlers: Record<string, (command: RpcRecord) => void> = {
  get_state: (command) => answer(command, { sessionFile, isStreaming: false, isCompacting: false }),
  switch_session: (command) => {
    sessionFile = String(command.sessionPath);
    answer(command, { cancelled: false });
  },
  get_session_stats: (command) => answer(command, { tokens: { ...usage } }),
  prompt: (command) => {
    const text = String(command.message ?? "");
    if (text.startsWith("/")) {
      answer(command, { disposition: "handled" });
      return;
    }
    answer(command, { disposition: "started" });
    void turn(text);
  },
  abort: (command) => answer(command),
  clear_queue: (command) => answer(command, { steering: [], followUp: [] }),
  get_messages: (command) => answer(command, { messages: [] }),
  get_available_models: (command) =>
    answer(command, { models: [{ provider: "openrouter", id: "fake/steps", name: "Fake steps", reasoning: true }] }),
  set_model: (command) => answer(command, { provider: "openrouter", id: "fake/steps" }),
  set_thinking_level: (command) => answer(command),
};

let exited = false;
function exit(): void {
  if (exited) return;
  exited = true;
  process.exit(0);
}

process.on("SIGTERM", exit);
createInterface({ input: process.stdin })
  .on("line", (line) => {
    const command = line.trim() ? JSON.parse(line) : null;
    if (!isDynamicRecord(command)) return;
    const handler = handlers[String(command.type)];
    if (handler) handler(command);
    else refuse(command, `The fake Pi does not implement ${String(command.type)}.`);
  })
  .on("close", exit);
