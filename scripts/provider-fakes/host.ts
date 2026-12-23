import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { Effect } from "effect";
import type { MemoryContext } from "../../src/backend/agent/developer-instructions";
import type { AgentBrowserHost } from "../../src/backend/agent/turn-lifecycle";
import type { AgentClient } from "../../src/backend/agent-client";
import type { ClaudeAgentClient } from "../../src/backend/claude-client";
import { runCauseEffect } from "../../src/backend/effect-boundary";
import { type AppServerNotification, getRecord, getString, isRecord } from "../../src/backend/protocol";
import type { CustomProviderCipher } from "../../src/main/custom-provider-store";
import type { TeamApiBrowser } from "../../src/main/team-api/dependencies";
import { completeLines } from "../complete-lines";

export async function prepareLoginShell(home: string, profile: string, extraPath?: string) {
  for (const file of [".profile", ".bash_profile", ".zprofile", ".zshrc"]) {
    await writeFile(resolve(home, file), profile);
  }
  const searchPath = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  if (extraPath) searchPath.unshift(extraPath);
  delete process.env.ZDOTDIR;
  Object.assign(process.env, {
    HOME: home,
    PATH: searchPath.join(":"),
    ...(process.platform === "darwin" ? {} : { SHELL: "/bin/bash" }),
  });
}

export function providerExited(pid: number) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    if (getString(error, "code") !== "ESRCH") throw error;
    return true;
  }
}

type TestResult = { passed: boolean } | { ok: boolean };

export async function writeProviderReport<T extends TestResult>(
  directory: string,
  data: T,
  file = "report.json",
): Promise<string> {
  const output = `${JSON.stringify(data, null, 2)}\n`;
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, file), output);
  return output;
}

export async function waitForProvider<T>(
  condition: string,
  sample: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  timeout = 30_000,
  interval = 25,
): Promise<T> {
  const start = performance.now();
  do {
    const value = await sample();
    if (value) return value;
    await new Promise<void>((resolve) => setTimeout(resolve, interval));
  } while (performance.now() - start <= timeout);
  throw new Error(`Timed out waiting for ${condition}.`);
}

type QueryFactory = NonNullable<ConstructorParameters<typeof ClaudeAgentClient>[1]>;

export function claudeUsageQuery<T>(read: () => T): QueryFactory {
  const acknowledge = async () => undefined;
  async function* initialize() {
    yield { subtype: "init", type: "system" };
  }
  return () => ({
    [Symbol.asyncIterator]: initialize,
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => read(),
    supportedModels: async () => [],
    applyFlagSettings: acknowledge,
    interrupt: acknowledge,
    setModel: acknowledge,
    setPermissionMode: acknowledge,
    close() {},
  });
}

export function modelStreamServer(respond: (body: string) => { id: string; type: string }) {
  return createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const item = respond(Buffer.concat(chunks).toString("utf8"));
    const usage = { total_tokens: 2, output_tokens: 1, input_tokens: 1 };
    const events = [
      { type: "response.created", response: { status: "in_progress", id: "r" } },
      { type: "response.output_item.done", item, output_index: 0 },
      { type: "response.completed", response: { id: "r", output: [item], status: "completed", usage } },
    ];
    res.setHeader("Content-Type", "text/event-stream");
    for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
}

export async function installFakeAgent(
  executable: string,
  agent: string,
  env: Readonly<Record<string, string>> = {},
): Promise<void> {
  const file = resolve(import.meta.dirname, "agents", `${agent}.ts`);
  const exports = Object.entries(env)
    .map(([name, value]) => `export ${name}=${JSON.stringify(value)}\n`)
    .join("");
  await mkdir(dirname(executable), { recursive: true });
  await writeFile(executable, `#!/bin/sh\n${exports}exec "${process.execPath}" "${file}" "$@"\n`);
  await chmod(executable, 0o755);
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  const text = await readFile(path, "utf8").catch(() => "");
  return completeLines(text)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export const xorCipher: CustomProviderCipher = {
  canPersist: () => true,
  encrypt: (value) => Buffer.from(Buffer.from(value, "utf8").map((byte) => byte ^ 0x5a)),
  decrypt: (value) => Buffer.from(value.map((byte) => byte ^ 0x5a)).toString("utf8"),
};

export interface ThreadStartParams {
  cwd: string;
  model?: string;
  runtimeWorkspaceRoots?: string[];
  developerInstructions?: string;
  memoryContext?: MemoryContext;
}

export async function completeProviderTurn(
  client: AgentClient,
  threadId: string,
  input: readonly { type: string }[],
  model?: string,
  timeout = 15_000,
) {
  const completion = Promise.withResolvers<void>();
  function observe({ method, params }: AppServerNotification) {
    if (getString(params, "threadId") !== threadId) return;
    if (method === "error") completion.reject(new Error("Provider reported a turn error."));
    if (method !== "turn/completed") return;
    const status = getString(getRecord(params, "turn"), "status");
    if (status === "completed") completion.resolve();
    else completion.reject(new Error(`Turn ended with status ${status}.`));
  }
  const timer = setTimeout(() => completion.reject(new Error("Turn completion deadline expired.")), timeout);
  client.on("notification", observe);
  client.once("exit", completion.reject);
  try {
    const begin = client.request("turn/start", { input, threadId, ...(model && { model }) }, (v) => v);
    await Promise.all([completion.promise, runCauseEffect(begin)]);
  } finally {
    client.off("exit", completion.reject);
    client.off("notification", observe);
    clearTimeout(timer);
  }
}

export async function startThread(client: AgentClient, params: ThreadStartParams): Promise<string> {
  const response = await runCauseEffect(client.request("thread/start", params, (value) => value));
  const id = getString(getRecord(response, "thread"), "id");
  if (!id) throw new Error("thread/start answers no thread id.");
  return id;
}

export interface TurnResult {
  reply: string;
  error: string | null;
  status: string | null;
}

const TURN_TIMEOUT_MS = 300_000;

export async function runTurn(
  client: AgentClient,
  thread: string,
  options: {
    model?: string;
    effort?: string;
    text?: string;
    openBotApiReference?: string;
    images?: readonly string[];
    timeoutMs?: number;
    answerOptional?: boolean;
  } = {},
): Promise<TurnResult> {
  const result: TurnResult = { reply: "", error: null, status: null };
  let finished = false;
  let timer: NodeJS.Timeout | undefined;
  let notified: ((notification: AppServerNotification) => void) | undefined;
  let exited: ((error: Error) => void) | undefined;
  const done = new Promise<void>((finish, fail) => {
    notified = (notification) => {
      if (finished || getString(notification.params, "threadId") !== thread) return;
      if (notification.method === "item/completed" && isRecord(notification.params)) {
        result.reply += getString(notification.params.item, "text") ?? "";
      }
      if (notification.method === "error") result.error = getString(notification.params, "message") ?? "error";
      if (notification.method === "turn/completed") {
        result.status = getString(getRecord(notification.params, "turn"), "status");
        finished = true;
        finish();
      }
    };
    client.on("notification", notified);
    exited = (error) => fail(new Error(`The agent exited before the turn completed: ${error.message}`));
    client.once("exit", exited);
    const timeoutMs = options.timeoutMs ?? TURN_TIMEOUT_MS;
    timer = setTimeout(() => fail(new Error(`The turn did not complete in ${timeoutMs / 1000} s.`)), timeoutMs);
  });
  done.catch(() => undefined);
  try {
    const input = [
      { type: "text", text: options.text ?? "hello", text_elements: [] },
      ...(options.images ?? []).map((path) => ({ type: "localImage", path })),
    ];
    await runCauseEffect(
      client.request(
        "turn/start",
        {
          threadId: thread,
          ...(options.model ? { model: options.model } : {}),
          ...(options.effort ? { effort: options.effort } : {}),
          ...(options.openBotApiReference ? { openBotApiReference: options.openBotApiReference } : {}),
          ...(options.answerOptional ? { answerOptional: true } : {}),
          input,
        },
        (value) => value,
      ),
    );
    await done;
    return result;
  } finally {
    finished = true;
    clearTimeout(timer);
    if (notified) client.off("notification", notified);
    if (exited) client.off("exit", exited);
  }
}

export async function stopClients(clients: readonly AgentClient[]): Promise<void> {
  await Promise.all(clients.map((client) => runCauseEffect(client.stop()).catch(() => undefined)));
}

const unusedInCheck = () => Effect.die(new Error("Not used by this check."));

export const idleAgentBrowser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unusedInCheck,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unusedInCheck,
  resolveUploadTarget: unusedInCheck,
  handleDynamicTool: unusedInCheck,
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

export const idleTeamBrowser: TeamApiBrowser = {
  listTabs: () => [],
  getControlState: () => ({ sessions: [] }),
  open: unusedInCheck,
  activate: unusedInCheck,
  navigate: unusedInCheck,
  reload: unusedInCheck,
  stop: unusedInCheck,
  answerPermission: unusedInCheck,
  takeUserControl: unusedInCheck,
  startTeach: unusedInCheck,
  stopTeach: () => [],
  releaseUserControl: () => {},
  releaseUserControlHeldBy: () => {},
  releaseUserControlRefused: () => {},
  close: unusedInCheck,
  capturePreview: unusedInCheck,
  setVisible: unusedInCheck,
  getDisplayState: () => ({ tabs: [], activeTabId: null }),
  loadUrl: unusedInCheck,
  isPrivate: () => false,
  startView: unusedInCheck,
  dispatchViewInput: unusedInCheck,
  copyViewSelection: unusedInCheck,
  answerViewDialog: unusedInCheck,
  importSignIn: unusedInCheck,
  answerHttpSignIn: unusedInCheck,
  changeElementNotes: unusedInCheck,
  takeElementNotes: unusedInCheck,
};
