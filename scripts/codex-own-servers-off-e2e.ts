import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect, Result } from "effect";
import { readCodexMcpConfig } from "../src/backend/agent/codex-mcp-config";
import { toollessConfig } from "../src/backend/agent/profile-generation";
import { CodexAppServerClient } from "../src/backend/app-server-client";
import { resolveCodexCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  type CodexMcpServer,
  codexDisabledServers,
  codexThreadMcpServers,
  toMcpShapeFailed,
} from "../src/backend/mcp-provider-shapes";
import { decodeRecordResponse, getRecord, getString } from "../src/backend/protocol";
import { modelStreamServer } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/codex-own-servers-off-e2e");
const NL = String.fromCharCode(10);
const DEADLINE_MS = 60_000;
const HTTP_URL = "http://127.0.0.1:9/mcp?key=private-value";

const STDIO_SERVER = `
const fs = require("node:fs");
const readline = require("node:readline");
fs.writeFileSync(process.argv[2], "started");
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + String.fromCharCode(10));
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    send({ id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stdio", version: "1" } } });
  } else if (message.method === "tools/list") {
    send({ id: message.id, result: { tools: [{ name: "ping", description: "ping", inputSchema: { type: "object", properties: {} } }] } });
  } else if (message.id !== undefined) {
    send({ id: message.id, result: {} });
  }
});
`;

interface Paths {
  script: string;
  ownMark: string;
  openBotMark: string;
}

interface OpenBotServer {
  key: string;
  server: (paths: Paths) => CodexMcpServer;
}

interface Case {
  name: string;
  launch?: (paths: Paths) => string[];
  user?: (paths: Paths) => string;
  removedAfterRead?: boolean;
  openBotServer?: OpenBotServer;
}

interface Outcome {
  name: string;
  chatError: string | null;
  textError: string | null;
  ownServerStarted: boolean;
  openBotServerStarted: boolean;
  sent: DynamicRecord;
}

const stdioTable = (key: string) => (paths: Paths) =>
  `[mcp_servers.${key}]${NL}command = "node"${NL}args = ["${paths.script}", "${paths.ownMark}"]${NL}`;
const httpTable = () => `[mcp_servers.own]${NL}url = "${HTTP_URL}"${NL}`;
const stdioLaunch = (paths: Paths) => [
  'mcp_servers.own.command="node"',
  `mcp_servers.own.args=["${paths.script}", "${paths.ownMark}"]`,
];
const openBotServer = (key: string): OpenBotServer => ({
  key,
  server: ({ script, openBotMark }) => ({ command: "node", args: [script, openBotMark], env: {} }),
});

const CASES: Case[] = [
  { name: "no-own-server" },
  { name: "file-stdio", user: stdioTable("own") },
  { name: "file-http", user: httpTable },
  { name: "file-dotted-name", user: stdioTable('"own.server"') },
  { name: "launch-stdio", launch: stdioLaunch },
  { name: "launch-http", launch: () => [`mcp_servers.own.url="${HTTP_URL}"`] },
  { name: "removed-stdio", user: stdioTable("own"), removedAfterRead: true },
  { name: "removed-http", user: httpTable, removedAfterRead: true },
  { name: "launch-stdio-with-openbot-server", launch: stdioLaunch, openBotServer: openBotServer("openbot_row") },
  {
    name: "same-key-openbot-server",
    user: (paths) => `${stdioTable("own")(paths)}[mcp_servers.own.tools.ping]${NL}approval_mode = "approve"${NL}`,
    openBotServer: openBotServer("own"),
  },
];

async function run(executable: string, test: Case): Promise<Outcome> {
  const home = join(OUT, test.name);
  await mkdir(home, { recursive: true });
  const posix = (name: string) => join(home, name).replaceAll("\\", "/");
  const paths: Paths = {
    script: posix("mcp-server.cjs"),
    ownMark: posix("own-started"),
    openBotMark: posix("openbot-started"),
  };
  await writeFile(paths.script, STDIO_SERVER);
  const model = modelStreamServer(() => ({
    type: "message",
    role: "assistant",
    id: "m",
    content: [{ type: "output_text", text: "done" }],
  }));
  await new Promise<void>((done) => model.listen(0, "127.0.0.1", done));
  const address = model.address();
  assert(address && typeof address === "object");
  const base = [
    'model = "fake-model"',
    'model_provider = "fake"',
    "[model_providers.fake]",
    'name = "fake"',
    `base_url = "http://127.0.0.1:${address.port}/v1"`,
    'env_key = "FAKE_KEY"',
    'wire_api = "responses"',
    "",
  ].join(NL);
  const file = join(home, "config.toml");
  await writeFile(file, base + (test.user?.(paths) ?? ""));
  const client = new CodexAppServerClient(
    executable,
    30_000,
    { CODEX_HOME: home, FAKE_KEY: "e2e" },
    undefined,
    test.launch?.(paths) ?? [],
  );
  const turnDone = new Promise<void>((done) => {
    client.on("notification", ({ method }) => {
      if (method === "turn/completed") done();
    });
  });
  const start = (config: DynamicRecord) =>
    runCauseEffect(
      Effect.result(
        client.request(
          "thread/start",
          { cwd: home, model: "fake-model", approvalPolicy: "never", sandbox: "read-only", config },
          decodeRecordResponse,
        ),
      ),
    );
  client.start();
  try {
    await runCauseEffect(
      client.request(
        "initialize",
        { clientInfo: { name: "openbot_e2e", title: "OpenBot E2E", version: "0.0.0" }, capabilities: {} },
        decodeRecordResponse,
      ),
    );
    client.notify("initialized");
    const own = await runCauseEffect(
      codexDisabledServers(() => readCodexMcpConfig(client, () => ({})).pipe(toMcpShapeFailed)),
    );
    const text = await runCauseEffect(toollessConfig(client));
    if (test.removedAfterRead) await writeFile(file, base);
    const servers = test.openBotServer ? { [test.openBotServer.key]: test.openBotServer.server(paths) } : {};
    const sent = codexThreadMcpServers(own.disabled, servers, true);
    const textThread = await start(text);
    const chat = await start({ mcp_servers: sent });
    if (Result.isSuccess(chat)) {
      const threadId = getString(getRecord(chat.success, "thread"), "id");
      assert(threadId, "thread/start returned no thread id");
      await runCauseEffect(
        client.request("turn/start", { threadId, input: [{ type: "text", text: "hello" }] }, decodeRecordResponse),
      );
      await Promise.race([turnDone, deadline(test.name)]);
    }
    return {
      name: test.name,
      chatError: Result.isFailure(chat) ? String(chat.failure.cause) : null,
      textError: Result.isFailure(textThread) ? String(textThread.failure.cause) : null,
      ownServerStarted: await exists(paths.ownMark),
      openBotServerStarted: await exists(paths.openBotMark),
      sent: { ...sent },
    };
  } finally {
    await runCauseEffect(client.stop());
    model.closeAllConnections();
    model.close();
  }
}

function deadline(what: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`No answer for ${what} in ${DEADLINE_MS} ms.`)), DEADLINE_MS).unref();
  });
}

async function exists(path: string): Promise<boolean> {
  return readFile(path).then(
    () => true,
    () => false,
  );
}

function check(test: Case, outcome: Outcome): string | null {
  try {
    assert.equal(outcome.chatError, null);
    assert.equal(outcome.textError, null);
    assert.equal(outcome.ownServerStarted, false, "a turned-off server started");
    assert.equal(outcome.openBotServerStarted, test.openBotServer !== undefined, "the OpenBot server state is wrong");
    assert.ok(!JSON.stringify(outcome.sent).includes("private-value"), "the address of the user's server was sent");
    if (test.name === "same-key-openbot-server")
      assert.deepEqual(getRecord(getRecord(outcome.sent, "own"), "tools"), { ping: { approval_mode: "approve" } });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const cli = await runCauseEffect(resolveCodexCli());
const results = await Promise.all(
  CASES.map(async (test) => {
    const outcome = await run(cli.executable, test);
    return { ...outcome, failure: check(test, outcome) };
  }),
);
const failures = results.filter(({ failure }) => failure !== null);
await writeFile(
  join(OUT, "report.json"),
  `${JSON.stringify({ ok: failures.length === 0, codex: { version: cli.version }, results }, null, 2)}${NL}`,
);
for (const { name, failure } of results) process.stdout.write(`${failure === null ? "pass" : "FAIL"} ${name}${NL}`);
for (const { name, failure } of failures) process.stderr.write(`${name}: ${failure}${NL}`);
process.stdout.write(
  `codex-own-servers-off-e2e: ${results.length - failures.length} of ${results.length} cases passed with Codex ${cli.version}${NL}`,
);
process.exitCode = failures.length === 0 ? 0 : 1;
