import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentClient } from "../src/backend/agent-client";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { decodeModelListResponse } from "../src/backend/protocol";
import { requireProviderDriver } from "../src/backend/provider-drivers";
import { CustomAgentStore } from "../src/main/custom-agent-store";
import {
  installFakeAgent,
  readJsonl,
  runTurn,
  startThread,
  stopClients,
  writeProviderReport,
  xorCipher,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/custom-acp-chat-start-e2e");
const MODEL = "efforts/deep";

interface LogEntry {
  event: "start" | "request";
  pid: number;
  method?: string;
  sessionId?: string | null;
  configId?: string | null;
  value?: string | null;
}

interface Report {
  passed: boolean;
  error?: string;
  efforts?: Record<string, string[]>;
  chatRequests?: string[];
}

const root = await mkdtemp(join(tmpdir(), "openbot-custom-acp-chat-start-e2e-"));
const clients: AgentClient[] = [];
const report: Report = { passed: false };

try {
  const executable = join(root, "bin", "fake-acp-agent");
  const workspace = join(root, "workspace");
  const log = join(root, "efforts.jsonl");
  await mkdir(workspace);
  await installFakeAgent(executable, "custom-acp");
  const store = new CustomAgentStore({ path: join(root, "custom-agents.json"), cipher: xorCipher });
  await runCauseEffect(store.load());
  await runCauseEffect(
    store.save({
      id: "efforts",
      name: "Efforts",
      command: executable,
      args: [],
      env: [
        { name: "FAKE_LOG", value: log },
        { name: "FAKE_TITLE", value: "Efforts" },
        { name: "FAKE_EFFORTS", value: "1" },
      ],
      usagePrompt: null,
    }),
  );
  const driver = requireProviderDriver("acp");
  const client = driver.createClient(
    await runCauseEffect(driver.resolveCli()),
    20_000,
    { apiKey: () => null, customProviders: () => [], mcpServers: () => [], customAgents: () => store.configs() },
    undefined,
  );
  clients.push(client);
  client.start();

  const listed = await runCauseEffect(client.request("model/list", {}, decodeModelListResponse, 20_000));
  report.efforts = Object.fromEntries(
    listed.data.map((item) => [
      item.model ?? "",
      (item.supportedReasoningEfforts ?? []).map((effort) => effort.reasoningEffort ?? ""),
    ]),
  );
  assert.deepEqual(
    report.efforts,
    {
      "efforts/plain": ["low", "medium"],
      "efforts/deep": ["low", "medium", "high"],
      "efforts/max": ["high", "max"],
    },
    "The model list has the efforts of each model.",
  );

  const listPids = new Set((await readJsonl<LogEntry>(log)).map((entry) => entry.pid));
  const threadId = await startThread(client, { model: MODEL, cwd: workspace });
  const turn = await runTurn(client, threadId, { model: MODEL, effort: "high", text: "hello", timeoutMs: 20_000 });
  assert.equal(turn.error, null, "The first turn ends with no error.");

  const chat = (await readJsonl<LogEntry>(log)).filter(
    (entry) => entry.event === "request" && !listPids.has(entry.pid),
  );
  const prompt = chat.find((entry) => entry.method === "session/prompt");
  assert.ok(prompt, "The chat process got the prompt.");
  report.chatRequests = chat.map((entry) =>
    [entry.sessionId, entry.method, entry.configId, entry.value].filter(Boolean).join(" "),
  );
  const switches = chat.filter((entry) => entry.method === "session/set_config_option");
  assert.deepEqual(
    switches.filter((entry) => entry.sessionId !== prompt.sessionId),
    [],
    "The chat process selects no model outside the chat session.",
  );
  assert.ok(
    switches.some((entry) => entry.configId === "model" && entry.value === "deep"),
    "The chat session gets its model.",
  );
  assert.equal(
    switches.findLast((entry) => entry.configId === "thinking")?.value,
    "high",
    "The chat session gets its effort.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  await stopClients(clients);
  process.stdout.write(await writeProviderReport(OUT, report));
  await rm(root, { recursive: true, force: true });
}
