import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { composedCustomModelId, isAgentModel } from "@openbot/contracts/ipc";
import { TRANSLATED_LOCALES } from "@openbot/i18n";
import { sourceText } from "@openbot/i18n/source";
import { userErrorMessage } from "@openbot/user-errors";
import { Effect } from "effect";
import type { AgentClient } from "../src/backend/agent-client";
import { resolveOpencodeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { CustomProviderConfig } from "../src/backend/opencode-config";
import { getArray, getString, isRecord } from "../src/backend/protocol";
import { requireProviderDriver } from "../src/backend/provider-drivers";
import { createModelReasoningSupport } from "../src/main/model-reasoning-probe";
import { runTurn, startThread, stopClients } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-custom-model");
const ENDPOINT = "spark";
const DEFAULT_MODEL = "default-model";
const AGENT_MODEL = "agent-model";
const KEYED_ENDPOINT = "vault";
const KEYED_PATH = "/keyed/v1";
const KEY = "e2e-endpoint-key";
const REFUSED_KEY = "e2e-refused-key";
const LONGEST_PROVIDER_NAME = "V".repeat(80);
const CHAT_ERROR_LIMIT = 300;

interface EndpointAnswer {
  readonly status: number;
  readonly type: string;
  readonly body: string;
}

function jsonRefusal(status: number, message: string): EndpointAnswer {
  return { status, type: "application/json", body: JSON.stringify({ error: { message } }) };
}

const REFUSALS: readonly { name: string; answer: EndpointAnswer; reason: string | null }[] = [
  {
    name: "wrong key",
    answer: jsonRefusal(401, "The API key is invalid"),
    reason: "The API key is invalid",
  },
  {
    name: "rate limit",
    answer: jsonRefusal(403, "rate limit exceeded, retry in 30s"),
    reason: "rate limit exceeded, retry in 30s",
  },
  {
    name: "region",
    answer: jsonRefusal(403, "Access denied:\nregion not supported"),
    reason: "Access denied: region not supported",
  },
  {
    name: "saved key in the reason",
    answer: jsonRefusal(403, `The key ${REFUSED_KEY} has no access`),
    reason: "The key [redacted] has no access",
  },
  { name: "plain text", answer: { status: 403, type: "text/plain", body: "Plan is paused" }, reason: "Plan is paused" },
  { name: "no text", answer: { status: 403, type: "text/plain", body: "" }, reason: null },
  {
    name: "block page",
    answer: {
      status: 403,
      type: "text/html",
      body: "<html><title>Attention Required!</title><body>Sorry, you have been blocked</body></html>",
    },
    reason: null,
  },
  { name: "text that reads as a sign-in error", answer: jsonRefusal(403, "Upstream said HTTP 401"), reason: null },
];
const PAYMENT_PATH = "/payment/";
const paymentRefusals = [
  {
    id: "free-plan",
    message: "This request needs 41200 input tokens, but the free plan allows 32000. Upgrade, or add your own API key.",
    asksForKey: false,
  },
  { id: "input-limit", message: "Prompt tokens limit exceeded: 41200 > 32000.", asksForKey: false },
  { id: "sign-in", message: "Authentication required", asksForKey: true },
  { id: "no-key", message: "No API key provided", asksForKey: true },
] as const;
const modelLimits = [
  { config: { id: "capped-model", name: "Capped model", contextWindow: 131_072, maxOutput: 16_384 }, expected: 16_384 },
  { config: { id: "wide-model", name: "Wide model", contextWindow: 131_072 }, expected: 16_384 },
  { config: { id: "guessed-model", name: "Guessed model", contextWindow: 16_384 }, expected: 8192 },
];
const EFFORT_MODEL = "effort-model";
const SAVED_EFFORTS = ["low", "high", "max"] as const;
const NO_EFFORT_MODEL = "no-effort-model";
const PLAIN_MODEL = "plain-model";
const GATEWAY_ENDPOINT = "gateway";
const GATEWAY_PATH = "/gateway/";
const LISTED_MODEL = "listed-model";
const NONE_FIRST_MODEL = "none-first-model";
const UNLISTED_MODEL = "unlisted-model";
const CHOSEN_MODEL = "chosen-model";
const LISTED_EFFORTS: readonly string[] = ["low", "high", "max"];
const VISION_MODEL = "vision-model";
const TEXT_MODEL = "text-model";
const VENDOR_MODELS = ["@cf/openai/gpt-oss-120b", "OpenAI GPT OSS 120B"] as const;
const READ_PDF = "Read report.pdf.";
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

interface Request {
  path: string;
  model: string | null;
  stream: boolean;
  auth?: "key" | "other" | "none";
  maxCompletionTokens: number | null;
  reasoningEffort: string | null;
  images: number;
  pdf: boolean;
  pdfRefused: boolean;
  userText: string | null;
}

interface ModelEfforts {
  default: string | null;
  efforts: string[];
}

interface Report {
  passed: boolean;
  openCodeVersion?: string;
  models?: string[];
  efforts?: Record<string, string[]>;
  effortsBeforeList?: Record<string, ModelEfforts>;
  effortsAfterList?: Record<string, ModelEfforts>;
  requests: Request[];
  ollamaRequests: string[];
  turns: { reply: string; error: string | null; status: string | null }[];
  refusals: { name: string; status: number; error: string | null }[];
  longestRefusal?: Record<string, number>;
  paymentRefusals?: { endpoint: string; error: string | null; cause: string | null }[];
  error?: string;
}

const report: Report = { passed: false, requests: [], ollamaRequests: [], turns: [], refusals: [] };
let endpointRefusal = jsonRefusal(401, "The API key is invalid");
const originalDirectory = process.cwd();
const root = await mkdtemp(join(tmpdir(), "openbot-opencode-model-e2e-"));
const clients: AgentClient[] = [];
const run = promisify(execFile);
const workspace = join(root, "home", "workspace");
const pdfPath = join(workspace, "report.pdf");

async function readRequest(request: IncomingMessage): Promise<Omit<Request, "path" | "auth">> {
  const chunks: Buffer[] = [];
  for await (const part of request) chunks.push(Buffer.from(part));
  const text = Buffer.concat(chunks).toString("utf8");
  const value = text ? JSON.parse(text) : null;
  const payload = isRecord(value) ? value : {};
  const { max_completion_tokens: limit, stream } = payload;
  return {
    stream: stream === true,
    model: getString(payload, "model"),
    maxCompletionTokens: typeof limit === "number" ? limit : null,
    reasoningEffort: getString(value, "reasoning_effort"),
    images: getArray(value, "messages")
      .flatMap((message) => getArray(message, "content"))
      .filter((part) => getString(part, "type") === "image_url").length,
    pdf: text.includes("application/pdf;base64") || text.includes(PDF.toString("base64").slice(0, 24)),
    pdfRefused: text.includes("does not support pdf input"),
    userText: userText(getArray(value, "messages").at(-1)),
  };
}

function userText(message: unknown): string | null {
  if (getString(message, "role") !== "user") return null;
  const content = isRecord(message) ? message.content : null;
  if (typeof content === "string") return content;
  return getArray(message, "content")
    .map((part) => getString(part, "text") ?? "")
    .join("");
}

function readCall(model: string, path: string): string {
  const call = {
    index: 0,
    id: "call_read_pdf",
    type: "function",
    function: { name: "read", arguments: JSON.stringify({ path }) },
  };
  const start = { index: 0, delta: { role: "assistant", tool_calls: [call] }, finish_reason: null };
  const end = { index: 0, delta: {}, finish_reason: "tool_calls" };
  return [start, end]
    .map(
      (choice) =>
        `data: ${JSON.stringify({ id: "chatcmpl-e2e", object: "chat.completion.chunk", created: 0, model, choices: [choice] })}\n\n`,
    )
    .join("");
}

function chunk(model: string, content: string | null): string {
  const choice = content
    ? { index: 0, delta: { role: "assistant", content }, finish_reason: null }
    : { index: 0, delta: {}, finish_reason: "stop" };
  const value = { id: "chatcmpl-e2e", object: "chat.completion.chunk", created: 0, model, choices: [choice] };
  return `data: ${JSON.stringify(value)}\n\n`;
}

const server = createServer((request: IncomingMessage, response: ServerResponse) => {
  void (async () => {
    const read = await readRequest(request);
    const { model, stream } = read;
    const path = request.url ?? "";
    if (path.startsWith("/api/")) {
      report.ollamaRequests.push(path);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify(
          path === "/api/version"
            ? { version: "0.0.0-e2e" }
            : { capabilities: model === PLAIN_MODEL ? ["completion", "tools"] : ["completion", "tools", "thinking"] },
        ),
      );
      return;
    }
    if (path.startsWith(GATEWAY_PATH) && request.method === "GET") {
      const listed = path === `${GATEWAY_PATH}v1/models`;
      response.writeHead(listed ? 200 : 404, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          data: [
            ...Array.from({ length: 300 }, (_, index) => ({ id: `other-model-${index}` })),
            { id: LISTED_MODEL, reasoning_efforts: LISTED_EFFORTS },
            { id: NONE_FIRST_MODEL, reasoning_efforts: ["none", "low", "high"] },
            { id: UNLISTED_MODEL },
            { id: CHOSEN_MODEL, reasoning_efforts: LISTED_EFFORTS },
          ],
        }),
      );
      return;
    }
    if (path.startsWith(GATEWAY_PATH) && read.reasoningEffort && !LISTED_EFFORTS.includes(read.reasoningEffort)) {
      report.requests.push({ path, ...read });
      response.writeHead(400, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: {
            message: `Unsupported thinking_effort='${read.reasoningEffort}'; supported values are ['high', 'low', 'max']`,
          },
        }),
      );
      return;
    }
    const refusal = paymentRefusals.find(({ id }) => path.startsWith(`${PAYMENT_PATH}${id}`));
    if (refusal) {
      response.writeHead(402, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: refusal.message, code: 402 } }));
      return;
    }
    if (!path.startsWith(KEYED_PATH)) report.requests.push({ path, ...read });
    else {
      const header = request.headers.authorization;
      const auth = header === `Bearer ${KEY}` ? "key" : header ? "other" : "none";
      report.requests.push({ path, ...read, auth });
      if (auth !== "key") {
        response.writeHead(endpointRefusal.status, { "content-type": endpointRefusal.type });
        response.end(endpointRefusal.body);
        return;
      }
    }
    if (stream && read.userText?.includes(READ_PDF)) {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      response.write(readCall(model ?? "", pdfPath));
      response.end("data: [DONE]\n\n");
      return;
    }
    const reply = `reply from ${model}`;
    if (!stream) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: "chatcmpl-e2e",
          object: "chat.completion",
          created: 0,
          model,
          choices: [{ index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" }],
        }),
      );
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    response.write(chunk(model ?? "", reply));
    response.write(chunk(model ?? "", null));
    response.end("data: [DONE]\n\n");
  })().catch((error: unknown) => {
    response.writeHead(500);
    response.end(String(error));
  });
});

async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>((listening) => probe.listen(0, "127.0.0.1", listening));
  const address = probe.address();
  await new Promise<void>((closed) => probe.close(() => closed()));
  if (!address || typeof address === "string") throw new Error("The port probe has no port.");
  return address.port;
}

let cliPath: string | null = null;
try {
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The fake endpoint has no port.");
  const origin = `http://127.0.0.1:${address.port}`;
  const baseUrl = `${origin}/v1`;

  for (const [name, folder] of [
    ["HOME", "home"],
    ["XDG_CONFIG_HOME", "config"],
    ["XDG_DATA_HOME", "data"],
    ["XDG_STATE_HOME", "state"],
    ["XDG_CACHE_HOME", "cache"],
  ] as const) {
    process.env[name] = join(root, folder);
    await mkdir(join(root, folder), { recursive: true });
  }
  await mkdir(join(root, "config", "opencode"), { recursive: true });
  await writeFile(
    join(root, "config", "opencode", "opencode.json"),
    `${JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        model: `${ENDPOINT}/${DEFAULT_MODEL}`,
        agent: { build: { prompt: "Answer in one sentence." } },
        permission: { skill: "deny" },
        small_model: `${ENDPOINT}/${DEFAULT_MODEL}`,
      },
      null,
      2,
    )}\n`,
  );
  await mkdir(workspace, { recursive: true });
  await run("git", ["init", "--quiet", workspace]);
  process.chdir(workspace);

  const endpoint: CustomProviderConfig = {
    id: ENDPOINT,
    name: "Spark",
    baseUrl,
    apiKey: null,
    headers: [],
    models: [
      { id: DEFAULT_MODEL, name: "Default model" },
      { id: AGENT_MODEL, name: "Agent model" },
      ...modelLimits.map(({ config }) => config),
      { id: EFFORT_MODEL, name: "Effort model", reasoningEfforts: [...SAVED_EFFORTS] },
      { id: NO_EFFORT_MODEL, name: "No effort model", reasoningEfforts: [] },
      { id: VISION_MODEL, name: "Vision model", inputs: ["image", "pdf"] },
      { id: TEXT_MODEL, name: "Text model", inputs: [] },
      { id: PLAIN_MODEL, name: "Plain model" },
      ...VENDOR_MODELS.map((id) => ({ id, name: id })),
    ],
  };
  const reasoning = createModelReasoningSupport(() => [endpoint]);
  assert.deepEqual(
    await Effect.runPromise(reasoning.refresh()),
    { changed: true, unreachable: false },
    "The first answer must count as a change.",
  );
  assert.deepEqual([...(reasoning.configs()[0]?.endpointEfforts ?? [])], [[PLAIN_MODEL, []]]);
  assert.deepEqual(
    await Effect.runPromise(reasoning.refresh()),
    { changed: false, unreachable: false },
    "The same answer must not count as a change.",
  );
  const down = createModelReasoningSupport(() => [{ ...endpoint, baseUrl: "http://127.0.0.1:9/v1" }]);
  assert.deepEqual(await Effect.runPromise(down.refresh()), { changed: false, unreachable: true });
  assert.equal(down.configs()[0]?.endpointEfforts, undefined);
  assert.equal(
    report.ollamaRequests.filter((path) => path === "/api/show").length,
    2 * endpoint.models.filter((model) => model.reasoningEfforts === undefined).length,
    "The probe must ask only about the models with no saved efforts.",
  );

  const cli = await runCauseEffect(resolveOpencodeCli({ bundledExecutable: process.env.OPENCODE_CLI }));
  report.openCodeVersion = cli.version;
  cliPath = cli.executable;
  await run(cli.executable, ["service", "set", "port", String(await freePort())], { env: process.env });

  const client = requireProviderDriver("opencode").createClient(cli, 60_000, {
    apiKey: () => null,
    customProviders: () => reasoning.configs(),
    mcpServers: () => [],
    providerStateDirectory: join(root, "provider-state"),
  });
  clients.push(client);
  client.start();

  const listed = await runCauseEffect(client.request("model/list", {}, (value) => value));
  report.models = getArray(listed, "data").flatMap((model) => getString(model, "model") ?? []);
  assert.ok(report.models.includes(`${ENDPOINT}/${AGENT_MODEL}`), "OpenCode must list the agent's model.");
  for (const vendorId of VENDOR_MODELS) {
    const vendorModel = composedCustomModelId(ENDPOINT, vendorId);
    assert.ok(isAgentModel(vendorModel), `${vendorModel} must be a valid model id.`);
    assert.ok(report.models.includes(vendorModel), `OpenCode must list ${vendorId} as ${vendorModel}.`);
  }
  report.efforts = Object.fromEntries(
    getArray(listed, "data").map((model) => [
      getString(model, "model") ?? "",
      getArray(model, "supportedReasoningEfforts").flatMap((effort) => getString(effort, "reasoningEffort") ?? []),
    ]),
  );
  assert.deepEqual(
    report.efforts[`${ENDPOINT}/${EFFORT_MODEL}`],
    [...SAVED_EFFORTS],
    "A model with saved efforts must list exactly those efforts.",
  );
  assert.deepEqual(
    report.efforts[`${ENDPOINT}/${AGENT_MODEL}`],
    ["low", "medium", "high"],
    "A model with no saved efforts must keep OpenCode's own efforts.",
  );

  const plain = getArray(listed, "data").find((model) => getString(model, "model") === `${ENDPOINT}/${PLAIN_MODEL}`);
  assert.equal(
    isRecord(plain) && plain.reasoningEffortConfigurable,
    false,
    "A model that cannot reason must offer no effort choice.",
  );

  const thread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${AGENT_MODEL}` });
  for (const text of ["Say one word.", "Say another word."]) {
    const turn = await runTurn(client, thread, { text, timeoutMs: 120_000 });
    report.turns.push(turn);
    assert.equal(turn.error, null, `The turn failed: ${turn.error}`);
  }

  for (const vendorId of VENDOR_MODELS) {
    const vendorModel = composedCustomModelId(ENDPOINT, vendorId);
    const vendorStart = report.requests.length;
    const vendorThread = await startThread(client, { cwd: workspace, model: vendorModel });
    const vendorTurn = await runTurn(client, vendorThread, { text: "Say one word.", timeoutMs: 120_000 });
    report.turns.push(vendorTurn);
    assert.equal(vendorTurn.error, null, `The turn on ${vendorModel} failed: ${vendorTurn.error}`);
    const vendorRequests = report.requests.slice(vendorStart).filter((request) => request.stream);
    assert.ok(vendorRequests.length > 0, `The endpoint got no request for ${vendorModel}.`);
    for (const request of vendorRequests) {
      assert.equal(request.model, vendorId, "A turn must send the vendor's own model id.");
    }
  }

  for (const { config } of modelLimits) {
    const model = `${ENDPOINT}/${config.id}`;
    const session = await startThread(client, { model, cwd: workspace });
    const completion = await runTurn(client, session, { timeoutMs: 120_000, text: "Say one word." });
    report.turns.push(completion);
    assert.equal(completion.error, null, model);
  }

  const effortThread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${EFFORT_MODEL}` });
  const effortTurn = await runTurn(client, effortThread, { effort: "max", text: "Say one word.", timeoutMs: 120_000 });
  report.turns.push(effortTurn);
  assert.equal(effortTurn.error, null, `The turn on ${EFFORT_MODEL} failed: ${effortTurn.error}`);
  const plainThread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${PLAIN_MODEL}` });
  const plainTurn = await runTurn(client, plainThread, { effort: "high", text: "Say one word.", timeoutMs: 120_000 });
  report.turns.push(plainTurn);
  assert.equal(plainTurn.error, null, `The turn on ${PLAIN_MODEL} failed: ${plainTurn.error}`);
  const plainRequests = report.requests.filter((request) => request.model === PLAIN_MODEL);
  assert.ok(plainRequests.length > 0, `The endpoint got no request for ${PLAIN_MODEL}.`);
  for (const request of plainRequests) {
    assert.equal(request.reasoningEffort, null, `${PLAIN_MODEL} must get no reasoning effort.`);
  }
  const effortRequests = report.requests.filter((request) => request.model === EFFORT_MODEL);
  assert.ok(effortRequests.length > 0, `The endpoint got no request for ${EFFORT_MODEL}.`);
  for (const request of effortRequests) {
    assert.equal(request.reasoningEffort, "max", `${EFFORT_MODEL} must send the effort of the turn.`);
  }

  const noEffortModel = getArray(listed, "data").find(
    (model) => getString(model, "model") === `${ENDPOINT}/${NO_EFFORT_MODEL}`,
  );
  assert.ok(
    isRecord(noEffortModel) && noEffortModel.reasoningEffortConfigurable === false,
    "A model saved with no efforts must offer no effort.",
  );
  const noEffortThread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${NO_EFFORT_MODEL}` });
  const noEffortTurn = await runTurn(client, noEffortThread, {
    effort: "high",
    text: "Say one word.",
    timeoutMs: 120_000,
  });
  report.turns.push(noEffortTurn);
  assert.equal(noEffortTurn.error, null, `The turn on ${NO_EFFORT_MODEL} failed: ${noEffortTurn.error}`);
  const noEffortRequests = report.requests.filter((request) => request.model === NO_EFFORT_MODEL);
  assert.ok(noEffortRequests.length > 0, `The endpoint got no request for ${NO_EFFORT_MODEL}.`);
  for (const request of noEffortRequests) {
    assert.equal(request.reasoningEffort, null, `${NO_EFFORT_MODEL} must send no effort.`);
  }

  const image = join(workspace, "pixel.png");
  await writeFile(image, PNG);
  const visionThread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${VISION_MODEL}` });
  const visionTurn = await runTurn(client, visionThread, {
    text: "What is in the image?",
    images: [image],
    timeoutMs: 120_000,
  });
  report.turns.push(visionTurn);
  assert.equal(visionTurn.error, null, `The turn on ${VISION_MODEL} failed: ${visionTurn.error}`);
  const visionRequests = report.requests.filter((request) => request.model === VISION_MODEL);
  assert.ok(
    visionRequests.some((request) => request.images === 1),
    "OpenCode must send the image to a model saved with image input.",
  );
  const turnRequests = async (model: string, text: string) => {
    const start = report.requests.length;
    const modelThread = await startThread(client, { cwd: workspace, model: `${ENDPOINT}/${model}` });
    const turn = await runTurn(client, modelThread, { text, images: [image], timeoutMs: 120_000 });
    report.turns.push(turn);
    const seen = report.requests.slice(start).filter((request) => request.model === model);
    assert.ok(seen.length > 0, `The endpoint got no request for ${model}.`);
    return seen;
  };
  const defaultRequests = await turnRequests(AGENT_MODEL, "What is in the image?");
  assert.ok(
    defaultRequests.some((request) => request.images === 1),
    "A model with no saved input kinds must keep OpenCode's default and get the image.",
  );
  for (const request of await turnRequests(TEXT_MODEL, "What is in the image?")) {
    assert.equal(request.images, 0, "OpenCode must not send an image to a model saved as text-only.");
  }

  await writeFile(pdfPath, PDF);
  const visionPdf = await turnRequests(VISION_MODEL, READ_PDF);
  assert.ok(visionPdf.length > 1, `${VISION_MODEL} did not get the result of the read tool.`);
  assert.ok(
    visionPdf.some((request) => request.pdf),
    "OpenCode must give the PDF to a model saved with PDF input.",
  );
  assert.ok(!visionPdf.some((request) => request.pdfRefused), "OpenCode must not refuse the PDF.");
  const defaultPdf = await turnRequests(AGENT_MODEL, READ_PDF);
  assert.ok(defaultPdf.length > 1, `${AGENT_MODEL} did not get the result of the read tool.`);
  assert.ok(!defaultPdf.some((request) => request.pdf), "OpenCode must not give a PDF to a model without PDF input.");
  assert.ok(
    defaultPdf.some((request) => request.pdfRefused),
    "OpenCode must refuse the PDF for that model.",
  );

  assert.ok(report.requests.length > 0, "The endpoint got no request.");
  const known = new Set([
    AGENT_MODEL,
    EFFORT_MODEL,
    NO_EFFORT_MODEL,
    PLAIN_MODEL,
    VISION_MODEL,
    TEXT_MODEL,
    ...VENDOR_MODELS,
    ...modelLimits.map(({ config }) => config.id),
  ]);
  const others = report.requests.filter(
    (request) => request.auth === undefined && request.model !== null && !known.has(request.model),
  );
  assert.deepEqual(others, [], "The endpoint received a request for an unknown model.");
  for (const { config, expected } of modelLimits) {
    const values = report.requests.flatMap((request) =>
      request.model === config.id ? [request.maxCompletionTokens] : [],
    );
    assert.deepEqual(new Set(values), new Set([expected]), `Check the token budget for ${config.id}.`);
  }

  const keyedModel = `${KEYED_ENDPOINT}/${AGENT_MODEL}`;
  const keyedClient = (apiKey: string | null, name = "Vault") => {
    const keyed = requireProviderDriver("opencode").createClient(cli, 60_000, {
      apiKey: () => null,
      customProviders: () => [{ ...endpoint, id: KEYED_ENDPOINT, name, baseUrl: `${origin}${KEYED_PATH}`, apiKey }],
      mcpServers: () => [],
      providerStateDirectory: join(root, "provider-state"),
    });
    clients.push(keyed);
    keyed.start();
    return keyed;
  };
  const keyedTurn = async (keyed: AgentClient) => {
    const keyedThread = await startThread(keyed, { cwd: workspace, model: keyedModel });
    const turn = await runTurn(keyed, keyedThread, { text: "Say one word.", timeoutMs: 120_000 });
    report.turns.push(turn);
    return turn;
  };
  const sent = await keyedTurn(keyedClient(KEY));
  assert.equal(sent.error, null, `The turn with the saved key failed: ${sent.error}`);
  assert.ok(
    report.requests.some((request) => request.auth === "key"),
    "The endpoint must get the saved key.",
  );
  const refusedClient = keyedClient(REFUSED_KEY);
  for (const { name, answer, reason } of REFUSALS) {
    endpointRefusal = answer;
    const { error } = await keyedTurn(refusedClient);
    report.refusals.push({ name, status: answer.status, error });
    assert.equal(
      error,
      reason === null
        ? sourceText("error.provider.customEndpointAccessRefused", { provider: "Vault" })
        : sourceText("error.provider.customEndpointRefusalReason", { provider: "Vault", detail: reason }),
      `Check the chat error for: ${name}.`,
    );
  }
  endpointRefusal = jsonRefusal(403, "The plan of this account does not include the model. ".repeat(12));
  const longest = await keyedTurn(keyedClient(REFUSED_KEY, LONGEST_PROVIDER_NAME));
  report.longestRefusal = Object.fromEntries(
    TRANSLATED_LOCALES.map((locale) => [locale, userErrorMessage(longest.error, "", locale).length]),
  );
  for (const [locale, length] of Object.entries(report.longestRefusal))
    assert.ok(length > 0 && length <= CHAT_ERROR_LIMIT, `The chat cuts the longest refusal in ${locale}: ${length}.`);
  const missing = await keyedTurn(keyedClient(null));
  assert.equal(missing.error, sourceText("error.provider.customEndpointKeyMissing", { provider: "Vault" }));

  const gateway: CustomProviderConfig = {
    id: GATEWAY_ENDPOINT,
    name: "Gateway",
    baseUrl: `${origin}${GATEWAY_PATH}v1`,
    apiKey: null,
    headers: [],
    models: [
      { id: LISTED_MODEL, name: "Listed model" },
      { id: NONE_FIRST_MODEL, name: "None first model" },
      { id: UNLISTED_MODEL, name: "Unlisted model" },
      { id: CHOSEN_MODEL, name: "Chosen model", reasoningEfforts: ["high"] },
    ],
  };
  const gatewayReasoning = createModelReasoningSupport(() => [gateway]);
  const startGateway = () => {
    const started = requireProviderDriver("opencode").createClient(cli, 60_000, {
      apiKey: () => null,
      customProviders: () => gatewayReasoning.configs(),
      mcpServers: () => [],
      providerStateDirectory: join(root, "gateway-state"),
    });
    clients.push(started);
    started.start();
    return started;
  };
  const gatewayEfforts = async (from: AgentClient) =>
    Object.fromEntries(
      getArray(await runCauseEffect(from.request("model/list", {}, (value) => value)), "data")
        .filter((model) => getString(model, "model")?.startsWith(`${GATEWAY_ENDPOINT}/`))
        .map((model) => [
          (getString(model, "model") ?? "").slice(GATEWAY_ENDPOINT.length + 1),
          {
            default: getString(model, "defaultReasoningEffort"),
            efforts: getArray(model, "supportedReasoningEfforts").flatMap(
              (effort) => getString(effort, "reasoningEffort") ?? [],
            ),
          },
        ]),
    );
  const gatewayModel = `${GATEWAY_ENDPOINT}/${LISTED_MODEL}`;
  const usual = { default: "medium", efforts: ["low", "medium", "high"] };
  const chosen = { default: "high", efforts: ["high"] };

  const beforeList = startGateway();
  report.effortsBeforeList = await gatewayEfforts(beforeList);
  assert.deepEqual(report.effortsBeforeList, {
    [LISTED_MODEL]: usual,
    [NONE_FIRST_MODEL]: usual,
    [UNLISTED_MODEL]: usual,
    [CHOSEN_MODEL]: chosen,
  });
  const mediumThread = await startThread(beforeList, { cwd: workspace, model: gatewayModel });
  const refusedTurn = await runTurn(beforeList, mediumThread, { effort: "medium", timeoutMs: 60_000 });
  report.turns.push(refusedTurn);
  assert.equal(
    refusedTurn.error,
    sourceText("error.provider.customEndpointEffortRefused", { provider: gateway.name }),
    "A refusal that names thinking_effort must show the effort message.",
  );
  await stopClients([beforeList]);

  const brokenKey = createModelReasoningSupport(() => [{ ...gateway, apiKey: "sk-\u2026" }]);
  assert.deepEqual(await Effect.runPromise(brokenKey.refresh()), { changed: false, unreachable: false });
  assert.deepEqual(await Effect.runPromise(gatewayReasoning.refresh()), { changed: true, unreachable: false });
  assert.deepEqual(await Effect.runPromise(gatewayReasoning.refresh()), { changed: false, unreachable: false });
  const afterList = startGateway();
  report.effortsAfterList = await gatewayEfforts(afterList);
  assert.deepEqual(report.effortsAfterList, {
    [LISTED_MODEL]: { default: "low", efforts: LISTED_EFFORTS },
    [NONE_FIRST_MODEL]: { default: "low", efforts: ["low", "high"] },
    [UNLISTED_MODEL]: usual,
    [CHOSEN_MODEL]: chosen,
  });
  await runCauseEffect(
    afterList.request(
      "thread/resume",
      { threadId: mediumThread, cwd: workspace, model: gatewayModel },
      (value) => value,
    ),
  );
  for (const [effort, sent] of [
    ["medium", null],
    ["max", "max"],
  ] as const) {
    const turnStart = report.requests.length;
    const listedTurn = await runTurn(afterList, mediumThread, { effort, timeoutMs: 60_000 });
    report.turns.push(listedTurn);
    assert.equal(listedTurn.error, null, `The turn with the effort ${effort} failed: ${listedTurn.error}`);
    const sentEfforts = report.requests.slice(turnStart).filter(({ model }) => model === LISTED_MODEL);
    assert.ok(sentEfforts.length > 0, "The endpoint got no request for the resumed chat.");
    for (const request of sentEfforts) assert.equal(request.reasoningEffort, sent);
  }

  const paid = requireProviderDriver("opencode").createClient(cli, 60_000, {
    apiKey: () => null,
    customProviders: () =>
      paymentRefusals.flatMap(({ id }) =>
        [null, KEY].map((apiKey) => ({
          ...endpoint,
          id: apiKey ? `${id}-keyed` : id,
          name: id,
          baseUrl: `${origin}${PAYMENT_PATH}${id}/v1`,
          apiKey,
        })),
      ),
    mcpServers: () => [],
    providerStateDirectory: join(root, "provider-state"),
  });
  clients.push(paid);
  const causes = new Map<string, string | null>();
  paid.on("notification", ({ method, params }) => {
    const threadId = getString(params, "threadId");
    if (method === "error" && threadId) causes.set(threadId, getString(params, "causeCode"));
  });
  paid.start();
  const paymentTurn = async (id: string) => {
    const paidThread = await startThread(paid, { cwd: workspace, model: `${id}/${AGENT_MODEL}` });
    const { error } = await runTurn(paid, paidThread, { text: "Say one word.", timeoutMs: 60_000 });
    return { endpoint: id, error, cause: causes.get(paidThread) ?? null };
  };
  report.paymentRefusals = await Promise.all(
    paymentRefusals.flatMap(({ id }) => [paymentTurn(id), paymentTurn(`${id}-keyed`)]),
  );
  assert.deepEqual(
    report.paymentRefusals,
    paymentRefusals.flatMap(({ id, message, asksForKey }) => {
      const limit = { error: message, cause: "usage_limit" };
      const keyMissing = {
        error: sourceText("error.provider.customEndpointKeyMissing", { provider: id }),
        cause: "authentication",
      };
      return [
        { endpoint: id, ...(asksForKey ? keyMissing : limit) },
        { endpoint: `${id}-keyed`, ...limit },
      ];
    }),
    "A 402 asks for a key only when the endpoint has none and its message asks for one.",
  );
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.exitCode = 1;
} finally {
  await stopClients(clients);
  if (cliPath) await run(cliPath, ["service", "stop"], { env: process.env }).catch(() => undefined);
  server.close();
  process.chdir(originalDirectory);
  await rm(root, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${report.passed ? "passed" : "failed"}: ${join(OUT, "report.json")}\n`);
}
