import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import type { AgentClient } from "../src/backend/agent-client";
import type { AgentCliInfo } from "../src/backend/cli";
import { CLINE_CATALOG_URL, CLINE_RECOMMENDED_MODELS_URL } from "../src/backend/cline-free-models";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { decodeModelListResponse, type ModelListResponse } from "../src/backend/protocol";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import {
  idleAgentBrowser as browser,
  installFakeAgent,
  readJsonl,
  runTurn,
  startThread,
  stopClients,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/cline-free-models-e2e");

const RECOMMENDED = {
  recommended: [{ id: "anthropic/claude-sonnet-5.5", name: "claude-sonnet-5.5", description: "", tags: ["NEW"] }],
  free: [
    { id: "cline-free/minimax-m3.1-flash", name: "Minimax M3.1 Flash", description: "Flash model", tags: [] },
    { id: "cline-free/nemotron-3.5-super-vl", name: "cline-free/nemotron-3.5-super-vl", description: "", tags: [] },
    { id: "~cline-free/not valid", name: "Not valid", description: "", tags: [] },
  ],
  clinePass: [{ id: "cline-pass/glm-5.3", name: "cline-pass/glm-5.3", description: "", tags: [] }],
};

const CATALOG = ["anthropic/claude-sonnet-5.5", "openai/gpt-6-astra", "z-ai/glm-5.3:free"];
const RETIRED = "liquid/lfm-3-1.7b:free";

interface LogEntry {
  event: "set" | "prompt";
  sessionId: string;
  configId?: string;
  value?: string;
  provider?: string;
  model?: string;
}

interface Report {
  passed: boolean;
  listed?: { id: string; name: string; retired?: boolean }[];
  requests?: { headers: Record<string, string>; credentials: string | null }[];
  turns?: { model: string; set: LogEntry[]; sessionProvider: string | null; sessionModel: string | null }[];
  lastGood?: string[];
  bundled?: string[];
  ended?: string[];
  retired?: Record<string, boolean>;
  saved?: {
    menuWithoutAgent: string[];
    settings: string[];
    menu: string[];
    tool: string[];
    status: string;
    model: string;
    prompts: string[];
    modelAfterCliDropsIt: string;
  };
}

const root = await mkdtemp(join(tmpdir(), "openbot-cline-free-models-e2e-"));
const log = join(root, "cline.jsonl");
const report: Report = { passed: false };
const clients: AgentClient[] = [];
process.env.FAKE_LOG = log;
delete process.env.CLINE_PROVIDER;

let status = 200;
let catalog: () => Response = () => Response.json({ data: CATALOG.map((id) => ({ id })) });
let free: { id: string; name: string; description: string; tags: string[] }[] = RECOMMENDED.free;
const requests: NonNullable<Report["requests"]> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url !== CLINE_RECOMMENDED_MODELS_URL && url !== CLINE_CATALOG_URL) return realFetch(input, init);
    requests.push({
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      credentials: init?.credentials ?? null,
    });
    if (url === CLINE_CATALOG_URL) return catalog();
    return status === 200
      ? new Response(JSON.stringify({ ...RECOMMENDED, free }), {
          status,
          headers: { "content-type": "application/json" },
        })
      : new Response("unavailable", { status });
  },
  { preconnect: realFetch.preconnect },
);

function open(cli: AgentCliInfo): AgentClient {
  const client = requireProviderDriver("cline").createClient(cli, 10_000, NO_PROVIDER_CREDENTIALS);
  clients.push(client);
  client.start();
  return client;
}

async function listModels(client: AgentClient): Promise<ModelListResponse["data"]> {
  const response = await runCauseEffect(client.request("model/list", {}, decodeModelListResponse));
  return response.data;
}

async function waitFor(label: string, done: () => boolean): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((next) => setTimeout(next, 25));
  }
}

async function savedAgentOnRetiredModel(): Promise<NonNullable<Report["saved"]>> {
  const PAID = "anthropic/claude-sonnet-5.5";
  const PASS = "cline-pass/glm-5.3";
  const RETIRED_SIBLING = "liquid/lfm-2.5-1.7b:free";
  const home = join(root, "home");
  const userData = join(root, "user-data");
  const executable = join(root, "service", "bin", "cline");
  const turnLog = join(root, "service.jsonl");
  mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.OPENBOT_CLINE_PATH = executable;
  const installCline = (models: readonly string[]) =>
    installFakeAgent(executable, "cline-plan-limit", {
      FAKE_LOG: turnLog,
      FAKE_MODELS: models.join(","),
      FAKE_SPENT_MODELS: "none",
    });
  await installCline([RETIRED_SIBLING, RETIRED, PAID]);
  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { startingModel } = await import("../src/backend/agent/model-choice");
  const { listModelsPayload } = await import("../src/backend/agent/model-tools");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");
  const { ModelReleaseCatalog, ModelVisibility } = await import("../src/main/model-visibility");
  const store = new AgentStore(userData, home, new OpenBotDatabase(userData));
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const open = () =>
    new AgentService({
      store,
      mailbox,
      browser,
      preferredProvider: "cline",
      offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "cline"),
    });
  const ended = (id: string | undefined) => {
    const status = id ? mailbox.getDelivery(id)?.delivery.status : undefined;
    return status === "completed" || status === "failed" || status === "interrupted" ? status : null;
  };
  const ids = (models: readonly { id: string }[]) => models.map((model) => model.id).sort();

  catalog = () => Response.json({ data: [] });
  const before = open();
  await runCauseEffect(before.initialize());
  const agent = await runCauseEffect(
    before.createAgent({
      name: "Saved",
      description: "Uses a free model that Cline ends.",
      avatarSeed: "saved",
      avatarHue: null,
      provider: "cline",
      model: RETIRED,
      initialMessage: "Hello.",
    }),
  );
  await waitFor("the first turn", () => before.listQueue(agent.id).deliveries.every((delivery) => ended(delivery.id)));
  await runCauseEffect(before.stop());

  catalog = () => Response.json({ data: [{ id: PAID }] });
  const after = open();
  await runCauseEffect(after.initialize());
  let saved: Omit<NonNullable<Report["saved"]>, "modelAfterCliDropsIt">;
  try {
    let agents = after.listAgents();
    const visibility = new ModelVisibility({
      path: join(root, "model-visibility.json"),
      catalog: new ModelReleaseCatalog({}, home),
      listModels: () => after.listModels(),
      listAgents: () => agents,
      customEndpoints: () => [],
      modelsChanged: () => undefined,
    });
    const menu = ids(await runCauseEffect(visibility.picker(after.listModels())));
    const settings = (await runCauseEffect(visibility.settings("cline"))).shown;
    agents = [];
    const menuWithoutAgent = ids(await runCauseEffect(visibility.picker(after.listModels())));
    const tool = listModelsPayload(after.listModels(), "cline", () => undefined, after.getStatus().providers ?? [], {
      provider: "cline",
    }).providers.flatMap((provider) => ids(provider.models));
    const starting = startingModel("cline", after.listModels(), { provider: "cline", model: RETIRED })?.id ?? "";
    assert.ok([PAID, PASS].includes(starting), `A retired default model is not a starting model, but got ${starting}.`);
    const receipt = await runCauseEffect(after.sendMessage({ agentId: agent.id, text: "Again." }));
    const id = receipt.deliveries[0]?.id;
    await waitFor("the turn after the restart", () => ended(id) !== null);
    saved = {
      menuWithoutAgent,
      settings,
      menu,
      tool,
      status: ended(id) ?? "",
      model: store.list().find((candidate) => candidate.id === agent.id)?.model ?? "",
      prompts: (await readJsonl<LogEntry>(turnLog))
        .filter((entry) => entry.event === "prompt")
        .map((entry) => entry.model ?? ""),
    };
    assert.deepEqual(
      saved,
      {
        menuWithoutAgent: [PAID, PASS],
        settings: [PAID, PASS],
        menu: [PAID, PASS, RETIRED],
        tool: [PAID, PASS],
        status: "completed",
        model: RETIRED,
        prompts: [RETIRED, RETIRED],
      },
      "No menu offers a retired free model, and an agent that uses one does not move to a paid model.",
    );
  } finally {
    await runCauseEffect(after.stop());
  }

  await installCline([RETIRED_SIBLING, PAID]);
  for (let start = 0; start < 2; start += 1) {
    const later = open();
    await runCauseEffect(later.initialize());
    await runCauseEffect(later.stop());
  }
  const modelAfterCliDropsIt = store.list().find((candidate) => candidate.id === agent.id)?.model ?? "";
  store.database.close();
  assert.ok(
    [PAID, PASS].includes(modelAfterCliDropsIt),
    `An agent whose model left the CLI does not move to a retired model, but it is on ${modelAfterCliDropsIt}.`,
  );
  return { ...saved, modelAfterCliDropsIt };
}

try {
  const executable = join(root, "cline", "bin", "cline");
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  await installFakeAgent(executable, "cline");
  const cli: AgentCliInfo = { executable, version: "3.0.73", source: "managed" };

  const client = open(cli);
  const listed = (await listModels(client)).map((model) => ({
    id: model.model ?? "",
    name: model.displayName ?? "",
    ...(model.retired ? { retired: true } : {}),
  }));
  assert.deepEqual(
    listed,
    [
      { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5" },
      { id: "openai/gpt-6-astra", name: "GPT-6 Astra" },
      { id: "z-ai/glm-5.3:free", name: "GLM 5.3 (free)" },
      { id: RETIRED, name: "LFM3-1.7B (free)", retired: true },
      { id: "openai/not-in-catalog", name: "Not In Catalog" },
      { id: "cline-pass/glm-5.3", name: "glm-5.3 (ClinePass)" },
      { id: "cline-free/minimax-m3.1-flash", name: "Minimax M3.1 Flash (free)" },
      { id: "cline-free/nemotron-3.5-super-vl", name: "nemotron-3.5-super-vl (free)" },
    ],
    "The driver marks the CLI's retired free model, then adds Cline's ClinePass and valid free models.",
  );
  assert.ok(requests.length > 0, "OpenBot reads Cline's recommended models.");
  for (const request of requests) {
    assert.deepEqual(request.headers, { accept: "application/json" }, "The request sends no account data.");
    assert.equal(request.credentials, null, "The request sends no credentials.");
  }
  report.listed = listed;
  report.requests = requests;

  await rm(log, { force: true });
  const thread = await startThread(client, { model: "openai/gpt-6-astra", cwd: workspace });
  report.turns = [];
  for (const [model, provider, providerChange] of [
    ["openai/gpt-6-astra", "cline-pass", false],
    ["cline-free/minimax-m3.1-flash", "cline", true],
    ["cline-pass/glm-5.3", "cline-pass", true],
    ["openai/gpt-6-astra", "cline-pass", true],
    [RETIRED, "cline-pass", false],
  ] as const) {
    await rm(log, { force: true });
    assert.equal((await runTurn(client, thread, { model })).error, null, `The turn on ${model} succeeds.`);
    const entries: LogEntry[] = (await readJsonl<LogEntry>(log)).filter((entry) => entry.sessionId === thread);
    const set = entries.filter((entry) => entry.event === "set");
    const prompt = entries.filter((entry) => entry.event === "prompt").at(-1);
    const modelSet = set.findIndex((entry) => entry.configId === "model" && entry.value === model);
    assert.ok(modelSet >= 0, `${model} is sent as the model option.`);
    if (providerChange) {
      const providerSet = set.findIndex((entry) => entry.configId === "provider" && entry.value === provider);
      assert.ok(providerSet >= 0 && providerSet < modelSet, `${model} sets the ${provider} provider first.`);
    } else {
      assert.ok(!set.some((entry) => entry.configId === "provider"), `${model} does not change the provider.`);
    }
    assert.equal(prompt?.provider, provider, `The turn on ${model} uses the ${provider} provider.`);
    assert.equal(prompt?.model, model, `The turn on ${model} runs on it.`);
    report.turns.push({ model, set, sessionProvider: prompt?.provider ?? null, sessionModel: prompt?.model ?? null });
  }

  status = 503;
  const lastGood = (await listModels(client))
    .map((model) => model.model ?? "")
    .filter((id) => id.startsWith("cline-free/"));
  assert.deepEqual(
    lastGood,
    ["cline-free/minimax-m3.1-flash", "cline-free/nemotron-3.5-super-vl"],
    "A failed read keeps the free models of the last good one.",
  );
  report.lastGood = lastGood;

  const fresh = open(cli);
  const bundledIds = (await listModels(fresh)).map((model) => model.model ?? "");
  assert.ok(bundledIds.includes("cline-pass/glm-5.3"), "With no good read, the bundled ClinePass models are listed.");
  await rm(log, { force: true });
  const freshThread = await startThread(fresh, { model: "cline-pass/glm-5.3", cwd: workspace });
  assert.equal((await runTurn(fresh, freshThread, { model: "cline-pass/glm-5.3" })).error, null);
  const freshPrompt = (await readJsonl<LogEntry>(log))
    .filter((entry) => entry.sessionId === freshThread && entry.event === "prompt")
    .at(-1);
  assert.equal(freshPrompt?.model, "cline-pass/glm-5.3", "A bundled ClinePass model runs with no good read.");
  assert.equal(freshPrompt?.provider, "cline-pass", "A bundled ClinePass model runs on the cline-pass provider.");
  const bundled = bundledIds.filter((id) => id.startsWith("cline-free/"));
  assert.deepEqual(
    bundled,
    [
      "cline-free/minimax-m3.1-flash",
      "cline-free/nemotron-3.5-super-vl",
      "cline-free/mimo-v2.6-flash",
      "cline-free/muse-spark-1.3-contributor",
      "cline-free/solar-mini4",
    ],
    "With no good read, the bundled free tier is listed.",
  );
  report.bundled = bundled;

  status = 200;
  free = [];
  const ended = (await listModels(client)).map((model) => model.model ?? "");
  assert.deepEqual(
    ended,
    [
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6-astra",
      "z-ai/glm-5.3:free",
      RETIRED,
      "openai/not-in-catalog",
      "cline-pass/glm-5.3",
    ],
    "An empty free tier removes the free models.",
  );
  report.ended = ended;

  const marksRetired = async (source: AgentClient) =>
    (await listModels(source)).find((model) => model.model === RETIRED)?.retired === true;
  const served = catalog;
  const retired: Record<string, boolean> = {};
  catalog = () => new Response("unavailable", { status: 503 });
  retired["failed read after a good one"] = await marksRetired(client);
  retired["failed first read"] = await marksRetired(open(cli));
  catalog = () => Response.json({ models: [] });
  retired["unknown answer"] = await marksRetired(open(cli));
  catalog = () => Response.json({ data: [] });
  retired["empty catalog"] = await marksRetired(open(cli));
  catalog = served;
  free = [{ id: RETIRED, name: "LFM3-1.7B", description: "", tags: [] }];
  retired["recommended by Cline"] = await marksRetired(open(cli));
  free = [];
  process.env.CLINE_PROVIDER = "openrouter";
  retired["other Cline CLI provider"] = await marksRetired(open(cli));
  delete process.env.CLINE_PROVIDER;
  report.retired = retired;
  assert.deepEqual(
    retired,
    {
      "failed read after a good one": true,
      "failed first read": false,
      "unknown answer": false,
      "empty catalog": false,
      "recommended by Cline": false,
      "other Cline CLI provider": false,
    },
    "A free model is retired only when Cline's own catalog was read and does not have it.",
  );
  report.saved = await savedAgentOnRetiredModel();
  report.passed = true;
} finally {
  globalThis.fetch = realFetch;
  await stopClients(clients);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
