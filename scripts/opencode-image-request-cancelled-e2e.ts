import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import type { CustomProviderConfig } from "../src/backend/opencode-config";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-image-request-cancelled-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-opencode-image-cancelled-"));
const userData = join(root, "user-data");
const PROVIDER_ID = "hooshang";
const MODEL_ID = "ag/gemini-4-hydrogen-medium";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const BACKUP_MODEL_ID = "vision-backup";
const OWN_MODEL = `${PROVIDER_ID}/${MODEL_ID}`;
const BACKUP_MODEL = `${PROVIDER_ID}/${BACKUP_MODEL_ID}`;
const BREAK = "BREAK";
const STEP = "STEP";

for (const [name, folder] of [
  ["HOME", "home"],
  ["XDG_CONFIG_HOME", "config"],
  ["XDG_DATA_HOME", "data"],
  ["XDG_STATE_HOME", "state"],
  ["XDG_CACHE_HOME", "cache"],
] as const) {
  process.env[name] = join(root, folder);
  mkdirSync(join(root, folder), { recursive: true });
}

const { idleAgentBrowser } = await import("./provider-fakes/host");
const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { resolveOpencodeCli } = await import("../src/backend/cli");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { getArray, getString, isRecord } = await import("../src/backend/protocol");

type Refusal = "empty" | "html" | "cancelled";

interface EndpointRequest {
  model: string;
  images: number;
  userText: string;
  answered: number;
}

interface Step {
  text: string;
  refusal: Refusal | null;
  status: string;
  error: string | null;
  requests: EndpointRequest[];
}

interface Report {
  passed: boolean;
  openCodeVersion?: string;
  steps: Step[];
  error?: string;
}

const report: Report = { passed: false, steps: [] };
const requests: EndpointRequest[] = [];
let refusal: Refusal = "empty";

function chunk(model: string, content: string | null): string {
  const choice = content
    ? { index: 0, delta: { role: "assistant", content }, finish_reason: null }
    : { index: 0, delta: {}, finish_reason: "stop" };
  return `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model, choices: [choice] })}\n\n`;
}

function globCall(model: string): string {
  const call = {
    index: 0,
    id: "call_glob",
    type: "function",
    function: { name: "glob", arguments: '{"pattern":"*"}' },
  };
  const events = [
    { index: 0, delta: { role: "assistant", tool_calls: [call] }, finish_reason: null },
    { index: 0, delta: {}, finish_reason: "tool_calls" },
  ].map(
    (choice) =>
      `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model, choices: [choice] })}\n\n`,
  );
  return `${events.join("")}data: [DONE]\n\n`;
}

function refuse(response: ServerResponse): void {
  if (refusal === "cancelled") {
    response.writeHead(499, { "content-type": "application/json" });
    response.end(
      JSON.stringify({ error: { code: 499, message: "The operation was cancelled.", status: "CANCELLED" } }),
    );
    return;
  }
  if (refusal === "html") {
    response.writeHead(499, { "content-type": "text/html" });
    response.end("<html><body>499 Client Closed Request</body></html>");
    return;
  }
  response.writeHead(499);
  response.end();
}

const server = createServer((request: IncomingMessage, response: ServerResponse) => {
  void (async () => {
    const chunks: Buffer[] = [];
    for await (const part of request) chunks.push(Buffer.from(part));
    const body = Buffer.concat(chunks).toString("utf8");
    if ((request.url ?? "").startsWith("/api/")) {
      response.writeHead(404);
      response.end();
      return;
    }
    const value = body ? JSON.parse(body) : null;
    const messages = getArray(value, "messages");
    const images = messages
      .flatMap((message) => getArray(message, "content"))
      .filter((part) => getString(part, "type") === "image_url").length;
    const last = messages.at(-1);
    const userText =
      isRecord(last) && typeof last.content === "string"
        ? last.content
        : getArray(last, "content")
            .map((part) => getString(part, "text") ?? "")
            .join("");
    const model = getString(value, "model") ?? MODEL_ID;
    const steps = model !== BACKUP_MODEL_ID && userText.includes(STEP);
    const refused = !steps && model !== BACKUP_MODEL_ID && (images > 0 || userText.includes(BREAK));
    requests.push({ model, images, userText: userText.slice(-200), answered: refused ? 499 : 200 });
    if (steps) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(globCall(model));
      return;
    }
    if (refused) {
      refuse(response);
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(chunk(model, "Done."));
    response.write(chunk(model, null));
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

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 120_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
const address = server.address();
if (!address || typeof address === "string") throw new Error("The fake endpoint has no port.");
const endpoint: CustomProviderConfig = {
  id: PROVIDER_ID,
  name: "Hooshang",
  baseUrl: `http://127.0.0.1:${address.port}/v1`,
  apiKey: null,
  headers: [],
  models: [
    { id: MODEL_ID, name: MODEL_ID },
    { id: BACKUP_MODEL_ID, name: BACKUP_MODEL_ID },
  ],
};
const cli = await runCauseEffect(resolveOpencodeCli({ bundledExecutable: process.env.OPENCODE_CLI }));
report.openCodeVersion = cli.version;
process.env.OPENBOT_OPENCODE_PATH = cli.executable;
await promisify(execFile)(cli.executable, ["service", "set", "port", String(await freePort())], { env: process.env });

const image = join(root, "photo.png");
await writeFile(image, PNG);
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, join(root, "home"), database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser: idleAgentBrowser,
  preferredProvider: "opencode",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "opencode"),
  credentials: { apiKey: () => null, customProviders: () => [endpoint], mcpServers: () => [] },
});

const errors: string[] = [];
agents.on("event", (event) => {
  if (event.type === "error") errors.push(event.message);
});

const idle = (agentId: string) =>
  agents
    .listQueue(agentId)
    .deliveries.every((delivery) => !["queued", "starting", "running"].includes(delivery.status));

async function send(agentId: string, text: string, withImage: boolean): Promise<Step> {
  const before = requests.length;
  const attachments = withImage ? await runCauseEffect(mailbox.prepareAttachments([image])) : [];
  const receipt = await runCauseEffect(
    agents.sendMessage({ agentId, text, attachmentDraftIds: attachments.map((attachment) => attachment.id) }),
  );
  const deliveryId = receipt.deliveries[0]?.id;
  assert.ok(deliveryId, `${text}: the message has a delivery`);
  await waitFor(`${text}: the queue to be idle`, () => {
    const status = mailbox.getDelivery(deliveryId)?.delivery.status;
    return (status === "completed" || status === "failed" || status === "interrupted") && idle(agentId);
  });
  const delivery = mailbox.getDelivery(deliveryId)?.delivery;
  const step: Step = {
    text,
    refusal: withImage ? refusal : null,
    status: delivery?.status ?? "missing",
    error: delivery?.error ?? null,
    requests: requests.slice(before),
  };
  report.steps.push(step);
  return step;
}

const person = { id: "local", name: "Alex" };

async function sendInChannel(channelId: string, agentId: string, text: string, withImage: boolean): Promise<Step> {
  const before = requests.length;
  const operationId = randomUUID();
  const drafts = withImage ? await runCauseEffect(mailbox.prepareAttachments([image])) : [];
  await runCauseEffect(
    agents.channels.command(
      {
        type: "send",
        operationId,
        channelId,
        text,
        recipientAgentId: agentId,
        replyToMessageId: null,
        attachmentDraftIds: drafts.map((attachment) => attachment.id),
      },
      person,
    ),
  );
  const task = await waitFor(`${text}: the channel task to end`, () =>
    agents.channels.store
      .tasks(channelId)
      .find(
        (item) =>
          agents.channels.store.message(channelId, item.requestMessageId)?.message.text === text &&
          ["completed", "paused", "failed", "cancelled"].includes(item.state),
      ),
  );
  await waitFor(`${text}: the agent to be idle`, () => idle(agentId));
  const step: Step = {
    text,
    refusal: withImage ? refusal : null,
    status: task.state,
    error: task.error ?? null,
    requests: requests.slice(before),
  };
  report.steps.push(step);
  return step;
}

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Image refusal",
      description: "Checks a custom provider that stops a request with an image.",
      avatarSeed: "image-refusal",
      avatarHue: null,
      provider: "opencode",
      model: OWN_MODEL,
      initialMessage: "Remember the word PELICAN.",
    }),
  );
  await waitFor("the first turn", () => requests.length > 0 && idle(agent.id));

  const notice = sourceText("error.provider.opencodeImageRequestCancelled");
  for (const next of ["empty", "html", "cancelled"] as const) {
    refusal = next;
    const refused = await send(agent.id, `What is in this image? (${next})`, true);
    assert.equal(refused.status, "failed", `${next}: the message with the image fails.`);
    assert.equal(refused.error, notice, `${next}: the chat shows the plain notice, not the raw error.`);
    assert.equal(
      refused.requests.filter((request) => request.images > 0).length,
      1,
      `${next}: OpenBot does not send the image again for the same message.`,
    );

    const after = await send(agent.id, `Say a word after the ${next} refusal.`, false);
    assert.equal(after.status, "completed", `${next}: the next message answers: ${after.error ?? ""}`);
    assert.ok(after.requests.length > 0, `${next}: the next message reached the endpoint.`);
    assert.ok(
      after.requests.every((request) => request.images === 0),
      `${next}: the next message does not carry the refused image.`,
    );
  }

  const textOnly = await send(agent.id, `${BREAK} this text message.`, false);
  assert.equal(textOnly.status, "failed", "A text message that the endpoint stops fails.");
  assert.notEqual(textOnly.error, notice, "A turn with no image does not show the image notice.");
  assert.equal(textOnly.requests.length, 2, "A text message runs again one time only.");

  for (const next of ["empty", "html"] as const) {
    refusal = next;
    const started = requests.length;
    const covered = await runCauseEffect(
      agents.createAgent({
        name: `Backup ${next}`,
        description: "Checks a stopped image request with a backup model.",
        avatarSeed: "image-refusal-backup",
        avatarHue: null,
        provider: "opencode",
        model: OWN_MODEL,
        initialMessage: "Remember the word PELICAN.",
      }),
    );
    await waitFor(`${next}: the first turn with a backup`, () => requests.length > started && idle(covered.id));
    await runCauseEffect(
      agents.updateAgent({
        agentId: covered.id,
        backupModels: { automatic: true, order: [{ provider: "opencode", model: BACKUP_MODEL }] },
      }),
    );
    const moved = await send(covered.id, `What is in this image? (backup, ${next})`, true);
    assert.equal(moved.status, "completed", `${next}: the backup model answers the image: ${moved.error ?? ""}`);
    assert.deepEqual(
      moved.requests.map(({ model, answered }) => ({ model, answered })),
      [
        { model: MODEL_ID, answered: 499 },
        { model: BACKUP_MODEL_ID, answered: 200 },
      ],
      `${next}: the message moves to the backup model.`,
    );
    const following = await send(covered.id, `Say a word after the move. (${next})`, false);
    assert.equal(following.status, "completed", `${next}: the next message answers: ${following.error ?? ""}`);
    await runCauseEffect(
      agents.updateAgent({ agentId: covered.id, model: OWN_MODEL, backupModels: { automatic: false, order: [] } }),
    );
    const back = await send(covered.id, `Say a word on your own model. (${next})`, false);
    assert.equal(back.status, "completed", `${next}: the own model answers again: ${back.error ?? ""}`);
    assert.deepEqual(
      back.requests.map(({ model, answered }) => ({ model, answered })),
      [
        { model: MODEL_ID, answered: 499 },
        { model: MODEL_ID, answered: 200 },
      ],
      `${next}: the message runs again without the image of the earlier message.`,
    );
    const later = await send(covered.id, `Say one more word on your own model. (${next})`, false);
    assert.deepEqual(
      later.requests.map(({ images, answered }) => ({ images, answered })),
      [{ images: 0, answered: 200 }],
      `${next}: the new session holds no image.`,
    );
  }

  refusal = "empty";
  const started = requests.length;
  const worker = await runCauseEffect(
    agents.createAgent({
      name: "Step before the stop",
      description: "Checks an image request that stops after a tool step.",
      avatarSeed: "image-refusal-step",
      avatarHue: null,
      provider: "opencode",
      model: OWN_MODEL,
      initialMessage: "Remember the word PELICAN.",
    }),
  );
  await waitFor("the first turn of the agent with a step", () => requests.length > started && idle(worker.id));
  await runCauseEffect(
    agents.updateAgent({
      agentId: worker.id,
      backupModels: { automatic: true, order: [{ provider: "opencode", model: BACKUP_MODEL }] },
    }),
  );
  const shown = errors.length;
  const stepped = await send(worker.id, `${STEP} and then look at the image.`, true);
  assert.equal(stepped.status, "failed", "No backup takes a turn that already ran a step.");
  assert.equal(stepped.error, notice, "That turn shows the plain notice.");
  assert.deepEqual(errors.slice(shown), [notice], "The chat shows the notice one time and no raw error.");
  const afterStep = await send(worker.id, "Say a word after the step.", false);
  assert.equal(afterStep.status, "completed", `The next message answers: ${afterStep.error ?? ""}`);

  for (const backup of [false, true]) {
    const label = backup ? "channel, backup" : "channel";
    const known = requests.length;
    const member = await runCauseEffect(
      agents.createAgent({
        name: `Channel ${backup ? "backup" : "own"}`,
        description: "Checks a stopped image request in a channel.",
        avatarSeed: "image-refusal-channel",
        avatarHue: null,
        provider: "opencode",
        model: OWN_MODEL,
        initialMessage: "Remember the word PELICAN.",
      }),
    );
    await waitFor(`${label}: the first turn`, () => requests.length > known && idle(member.id));
    if (backup)
      await runCauseEffect(
        agents.updateAgent({
          agentId: member.id,
          backupModels: { automatic: true, order: [{ provider: "opencode", model: BACKUP_MODEL }] },
        }),
      );
    const channelId = randomUUID();
    await runCauseEffect(
      agents.channels.command(
        {
          type: "save",
          operationId: randomUUID(),
          channelId,
          draft: {
            name: label,
            title: "",
            instructions: "",
            members: [{ agentId: member.id }, { agentId: agent.id }],
            leadAgentId: member.id,
          },
        },
        person,
      ),
    );
    const stopped = await sendInChannel(channelId, member.id, `What is in this image? (${label})`, true);
    assert.equal(stopped.error, notice, `${label}: the channel task shows the plain notice.`);
    if (backup) {
      const answered = await sendInChannel(channelId, member.id, `What is in this second image? (${label})`, true);
      assert.equal(answered.status, "completed", `${label}: the backup model answers the next image.`);
      await runCauseEffect(
        agents.updateAgent({ agentId: member.id, model: OWN_MODEL, backupModels: { automatic: false, order: [] } }),
      );
      const refused = await sendInChannel(channelId, member.id, `First text on the own model. (${label})`, false);
      assert.equal(
        refused.error,
        sourceText("error.provider.opencodeInputRefused"),
        `${label}: the text task shows a plain message when the earlier image stops it.`,
      );
    }
    const works = await sendInChannel(channelId, member.id, `Next text on the own model. (${label})`, false);
    assert.equal(works.status, "completed", `${label}: the next text task answers: ${works.error ?? ""}`);
    assert.ok(
      works.requests.every((request) => request.images === 0),
      `${label}: the next text task carries no image.`,
    );
  }

  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  server.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = report.passed ? 0 : 1;
}
