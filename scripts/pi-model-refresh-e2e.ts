import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import { ProviderRuntime } from "../src/backend/agent/provider-runtime";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { PiAgentClient } from "../src/backend/pi-client";
import { getArray, getRecord, getString } from "../src/backend/protocol";
import { BUILT_IN_PROVIDER_DRIVERS, NO_PROVIDER_CREDENTIALS } from "../src/backend/provider-drivers";
import { runTurn, startThread, stopClients } from "./provider-fakes/host";

const out = resolve(import.meta.dirname, "../.openbot-build/pi-model-refresh");
const root = await mkdtemp(join(tmpdir(), "openbot-pi-models-"));
const directory = join(root, "agent");
const failureSwitch = join(root, "fail-listing");
const failureCount = join(root, "failure-count");
const realPi = process.env.OPENBOT_PI_PATH ?? "pi";
const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const piExecutable = join(root, "pi-wrapper");
await writeFile(
  piExecutable,
  `#!/bin/sh
case " $* " in
  *" --no-session "*)
    if [ ! -f ${shellQuote(failureSwitch)} ]; then exec ${shellQuote(realPi)} "$@"; fi
  count=0
  if [ -f ${shellQuote(failureCount)} ]; then count=$(cat ${shellQuote(failureCount)}); fi
  count=$((count + 1))
  printf '%s' "$count" > ${shellQuote(failureCount)}
  if [ "$count" -le 3 ]; then exit 1; fi
    ;;
esac
exec ${shellQuote(realPi)} "$@"
`,
);
await chmod(piExecutable, 0o700);
process.env.OPENBOT_PI_PATH = piExecutable;
const turns: string[] = [];
const updates: string[][] = [];
const history: number[] = [];
let statusEvents = 0;
let endpointReads = 0;
const server = createServer((request, response) => {
  let body = "";
  request.setEncoding("utf8").on("data", (chunk) => {
    body += chunk;
  });
  request.on("end", () => {
    const requestBody = JSON.parse(body);
    const model = getString(requestBody, "model") ?? "";
    history.push(
      getArray(requestBody, "messages").filter((message) => getString(message, "role") === "assistant").length,
    );
    turns.push(model);
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const content of ["pong", null]) {
      const choice = {
        index: 0,
        delta: content ? { role: "assistant", content } : {},
        finish_reason: content ? null : "stop",
      };
      const chunk = { id: "chatcmpl-test", object: "chat.completion.chunk", created: 0, model, choices: [choice] };
      response.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
    response.end("data: [DONE]\n\n");
  });
});
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const address = server.address();
assert.ok(address && typeof address !== "string");
const baseUrl = `http://127.0.0.1:${address.port}/v1`;
const apiKey = "local-test";
const store = new AgentStore(join(root, "profile"), join(root, "home"), new OpenBotDatabase(join(root, "profile")));
let busy = false;
let passed = false;
const idleRelease = { afterMs: 60_000, checkMs: 100 };
const providers = new ProviderRuntime({
  idleRelease,
  offProviders: BUILT_IN_PROVIDER_DRIVERS.map((driver) => driver.id).filter((id) => id !== "pi"),
  conversation: new ConversationRuntime(
    store,
    () => undefined,
    () => store.list(),
  ),
  hooks: {
    bindClient: () => undefined,
    onProvidersReady: () => Effect.void,
    onProviderLost: () => undefined,
    onClientStopped: () => Effect.void,
    isStopping: () => false,
    isProviderBusy: () => busy,
    isAgentBusy: () => false,
    isProviderAssigned: () => true,
    onAgentClientLost: () => Effect.void,
    sharedRoot: () => join(root, "shared"),
    onProviderResumed: () => undefined,
    onProviderActivated: () => Effect.void,
    onModelsRelisted: () => updates.push(models()),
    captureConfigRevision: () => 0,
  },
  emit: (event) => {
    if (event.type === "status") statusEvents++;
  },
  emitError: () => undefined,
  requestTimeoutMs: 10_000,
  preferredProvider: "pi",
  clientFactory: null,
  bundledExecutables: {},
  credentials: {
    ...NO_PROVIDER_CREDENTIALS,
    providerStateDirectory: join(root, "state"),
    agentEnvironment: () => ({ PI_CODING_AGENT_DIR: directory, PI_OFFLINE: "1" }),
    customProviders: () => {
      endpointReads++;
      return [
        {
          id: "saved",
          name: "Saved",
          baseUrl,
          apiKey,
          headers: [],
          models: [{ id: "allowed", name: "Allowed" }],
          harness: "pi",
        },
      ];
    },
  },
  redactMcp: (text) => text,
});

function models(): string[] {
  return providers
    .listModels()
    .filter(({ provider, id }) => provider === "pi" && /^(fixture|saved)\//u.test(id))
    .map(({ id }) => id)
    .sort();
}

async function configure(ids: string[]): Promise<void> {
  const endpoint = { baseUrl, apiKey, api: "openai-completions" };
  const config = {
    providers: {
      fixture: { ...endpoint, models: ids.map((id) => ({ id, name: id })) },
      saved: { ...endpoint, models: [{ id: "extra", name: "Extra" }] },
    },
  };
  await writeFile(join(directory, "models.json"), JSON.stringify(config));
}

async function waitFor(what: string, ready: () => boolean, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!ready()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${what}. Models: ${models().join(", ")}`);
    await delay(50);
  }
}

try {
  await mkdir(directory);
  await configure(["original"]);
  await runCauseEffect(providers.start());
  const client = providers.currentClient("pi");
  assert.ok(client, JSON.stringify(providers.status().providers?.find((row) => row.id === "pi")));
  assert.deepEqual(models(), ["fixture/original", "saved/allowed"]);
  const thread = await startThread(client, { cwd: root, model: "fixture/original" });
  assert.match((await runTurn(client, thread, { text: "First", timeoutMs: 15_000 })).reply, /pong/u);

  statusEvents = 0;
  busy = true;
  await configure(["original", "second"]);
  await delay(4500);
  assert.deepEqual(models(), ["fixture/original", "saved/allowed"]);
  busy = false;
  await waitFor("live refresh", () => models().includes("fixture/second"));
  assert.equal(providers.currentClient("pi"), client);
  assert.match(
    (await runTurn(client, thread, { model: "fixture/second", text: "Second", timeoutMs: 15_000 })).reply,
    /pong/u,
  );

  idleRelease.afterMs = 100;
  await waitFor("idle release", () => providers.wakesAfterIdleStop("pi"));
  const before = endpointReads;
  await configure(["original", "second", "draft"]);
  await waitFor("discovery to start", () => endpointReads > before);
  await configure(["original", "second", "third"]);
  await waitFor("idle refresh", () => models().includes("fixture/third"));
  assert.deepEqual(models(), ["fixture/original", "fixture/second", "fixture/third", "saved/allowed"]);
  assert.equal(providers.currentClient("pi"), null);
  assert.ok(providers.wakesAfterIdleStop("pi"));
  const beforeRewrite = endpointReads;
  await configure(["original", "second", "third"]);
  await waitFor("unchanged list to be read", () => endpointReads > beforeRewrite);
  await delay(3000);
  assert.equal(statusEvents, 2);
  assert.equal(updates.length, 2);
  assert.ok(providers.wakesAfterIdleStop("pi"));

  await writeFile(failureSwitch, "1");
  await configure(["original", "second", "third", "failed"]);
  const statusBeforeFailure = statusEvents;
  const updatesBeforeFailure = updates.length;
  await waitFor(
    "failed listing retries",
    () => {
      try {
        return Number(readFileSync(failureCount, "utf8")) >= 3;
      } catch {
        return false;
      }
    },
    40_000,
  );
  await delay(1_000);
  assert.deepEqual(models(), ["fixture/original", "fixture/second", "fixture/third", "saved/allowed"]);
  assert.equal(statusEvents, statusBeforeFailure);
  assert.equal(updates.length, updatesBeforeFailure);
  await rm(failureSwitch, { force: true });
  await configure(["original", "second", "third", "recovered"]);
  await waitFor("listing after failed retries", () => models().includes("fixture/recovered"));
  assert.equal(Number(readFileSync(failureCount, "utf8")), 3);

  idleRelease.afterMs = 60_000;
  await runCauseEffect(providers.ensureProvider("pi"));
  const resumed = providers.currentClient("pi");
  assert.ok(resumed);
  const result = await runCauseEffect(
    resumed.request("thread/resume", { threadId: thread, cwd: root, model: "fixture/third" }, (value) => value),
  );
  assert.equal(getString(getRecord(result, "thread"), "id"), thread);
  assert.match(
    (await runTurn(resumed, thread, { model: "fixture/third", text: "Third", timeoutMs: 15_000 })).reply,
    /pong/u,
  );

  const confined = new PiAgentClient(
    { executable: piExecutable, version: "fixture" },
    {
      requestTimeoutMs: 10_000,
      confine: (target) => target,
      providerStateDirectory: join(root, "confined-state"),
      extraEnv: () => ({ PI_CODING_AGENT_DIR: directory, PI_OFFLINE: "1" }),
    },
  );
  confined.start();
  try {
    const confinedThread = await startThread(confined, { cwd: root, model: "fixture/original" });
    const beforeConfined = history.length;
    assert.match(
      (await runTurn(confined, confinedThread, { text: "Confined first", timeoutMs: 15_000 })).reply,
      /pong/u,
    );
    await configure(["original", "second", "third", "recovered", "confined"]);
    assert.match(
      (
        await runTurn(confined, confinedThread, {
          model: "fixture/confined",
          text: "Confined second",
          timeoutMs: 15_000,
        })
      ).reply,
      /pong/u,
    );
    assert.deepEqual(history.slice(beforeConfined), [0, 1]);
  } finally {
    await runCauseEffect(confined.stop());
  }
  assert.deepEqual(turns, ["original", "second", "third", "original", "confined"]);
  assert.deepEqual(history, [0, 1, 2, 0, 1]);
  passed = true;
} finally {
  await stopClients(await runCauseEffect(providers.dispose()));
  server.close();
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), `${JSON.stringify({ passed, turns, history, updates }, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
