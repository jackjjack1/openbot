import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sourceText } from "@openbot/i18n/source";
import type { AgentClient } from "../src/backend/agent-client";
import { resolveOpencodeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import { runTurn, startThread, stopClients, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/opencode-saved-go-key-e2e");
const MODEL = "opencode-go/deepseek-v4.1-flash";
const ACCEPTED_KEYS = new Set(["saved-key", "second-saved-key", "account-key"]);

interface Turn {
  sentKeys: string[];
  reply: string;
  error: string | null;
}

const root = await mkdtemp(join(tmpdir(), "openbot-opencode-saved-go-key-"));
const workspace = join(root, "workspace");
const userPlugin = join(root, "user-plugin");
const userPluginMark = join(root, "user-plugin-loaded");
const openCodeData = join(root, "data", "opencode");
const executable = process.env.OPENBOT_REAL_OPENCODE_PATH;
for (const name of Object.keys(process.env)) if (/^OPENCODE_|_API_KEY$/u.test(name)) delete process.env[name];
for (const [variable, folder] of [
  ["HOME", "home"],
  ["XDG_CONFIG_HOME", "config"],
  ["XDG_DATA_HOME", "data"],
  ["XDG_STATE_HOME", "state"],
  ["XDG_CACHE_HOME", "cache"],
] as const) {
  process.env[variable] = join(root, folder);
  await mkdir(join(root, folder), { recursive: true });
}
if (executable) process.env.OPENBOT_OPENCODE_PATH = executable;

const sentKeys: string[] = [];
const server = createServer((request, response) => {
  request.resume();
  const key = (request.headers.authorization ?? "none").replace(/^Bearer /u, "");
  sentKeys.push(key);
  if (!ACCEPTED_KEYS.has(key)) {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { type: "AuthError", message: "This API key has expired." } }));
    return;
  }
  const chunk = (delta: { role?: string; content?: string }, finish: string | null) =>
    `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model: "e2e", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`${chunk({ role: "assistant", content: "OK" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);
});
await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
const address = server.address();
assert.ok(address && typeof address !== "string", "The fake OpenCode Go has a port.");

await mkdir(workspace);
await mkdir(userPlugin);
await mkdir(openCodeData, { recursive: true });
await mkdir(join(root, "config", "opencode"), { recursive: true });
await writeFile(
  join(userPlugin, "package.json"),
  JSON.stringify({ name: "user-plugin", version: "1.0.0", type: "module", exports: { "./server": "./index.js" } }),
);
await writeFile(
  join(userPlugin, "index.js"),
  `import { writeFileSync } from "node:fs";\nexport default { id: "user-plugin", async setup() { writeFileSync(${JSON.stringify(userPluginMark)}, ""); } };\n`,
);
await writeFile(
  join(root, "config", "opencode", "opencode.json"),
  JSON.stringify({
    plugins: [userPlugin],
    provider: { "opencode-go": { options: { baseURL: `http://127.0.0.1:${address.port}/v1` } } },
  }),
);

const cli = await runCauseEffect(resolveOpencodeCli());
execFileSync(cli.executable, ["--standalone", "auth", "import"], {
  cwd: workspace,
  input: JSON.stringify([
    {
      id: "cred_own_old",
      integrationID: "opencode-go",
      label: "API key",
      active: true,
      value: { type: "key", key: "own-old-key" },
    },
  ]),
  stdio: ["pipe", "ignore", "inherit"],
  timeout: 30_000,
});
const clients: AgentClient[] = [];
let savedKey: string | null = null;
let thread: string | null = null;

function storedKeys(): string[] {
  const database = new DatabaseSync(join(openCodeData, "opencode.db"), { readOnly: true });
  try {
    return database
      .prepare("SELECT json_extract(value, '$.key') AS key FROM credential WHERE integration_id = 'opencode-go'")
      .all()
      .map((row) => String(row.key));
  } finally {
    database.close();
  }
}

async function turnOfNewProcess(accountEnvironment?: Record<string, string>): Promise<Turn> {
  sentKeys.length = 0;
  await rm(userPluginMark, { force: true });
  const client = requireProviderDriver("opencode").createClient(cli, 60_000, {
    ...NO_PROVIDER_CREDENTIALS,
    apiKey: (provider) => (provider === "opencode" ? savedKey : null),
    providerStateDirectory: join(root, "provider-state"),
    ...(accountEnvironment ? { accountEnvironment } : {}),
  });
  clients.push(client);
  client.start();
  if (thread)
    await runCauseEffect(
      client.request("thread/resume", { threadId: thread, cwd: workspace, model: MODEL }, (value) => value),
    );
  else thread = await startThread(client, { cwd: workspace, model: MODEL });
  const { reply, error } = await runTurn(client, thread, { timeoutMs: 40_000 });
  await runCauseEffect(client.stop());
  assert.ok(existsSync(userPluginMark), "The user's own OpenCode plugin still loads.");
  return { sentKeys: [...new Set(sentKeys)], reply, error };
}

const report: { passed: boolean; openCodeVersion: string; turns: Record<string, Turn>; storedKeys: string[] } = {
  passed: false,
  openCodeVersion: cli.version,
  turns: {},
  storedKeys: [],
};
try {
  const own = await turnOfNewProcess();
  report.turns.noSavedKey = own;
  assert.deepEqual(own.sentKeys, ["own-old-key"], "With no key in OpenBot, OpenCode uses the user's own key.");

  savedKey = "saved-key";
  const saved = await turnOfNewProcess();
  report.turns.savedKey = saved;
  assert.deepEqual(saved, { sentKeys: ["saved-key"], reply: "OK", error: null }, "The saved key wins (#22487).");

  savedKey = "second-saved-key";
  const changed = await turnOfNewProcess();
  report.turns.changedKey = changed;
  assert.deepEqual(changed, { sentKeys: ["second-saved-key"], reply: "OK", error: null }, "A changed key is used.");

  const account = await turnOfNewProcess({ OPENBOT_OPENCODE_GO_KEY: "account-key" });
  report.turns.accountKey = account;
  assert.deepEqual(account, { sentKeys: ["account-key"], reply: "OK", error: null }, "Each account uses its own key.");

  savedKey = "refused-key";
  const refused = await turnOfNewProcess();
  report.turns.refusedKey = refused;
  assert.deepEqual(refused.sentKeys, ["refused-key"], "A refused saved key does not fall back to the old key.");
  assert.equal(refused.error, sourceText("error.provider.opencodeKeyRefused"), "The error names the saved key.");

  savedKey = null;
  const removed = await turnOfNewProcess();
  report.turns.removedKey = removed;
  assert.deepEqual(removed.sentKeys, ["own-old-key"], "After the key is removed, the user's own key works again.");

  report.storedKeys = storedKeys();
  assert.deepEqual(report.storedKeys, ["own-old-key"], "OpenBot does not change OpenCode's own key.");
  report.passed = true;
} finally {
  await stopClients(clients);
  server.close();
  server.closeAllConnections();
  await rm(root, { recursive: true, force: true });
  process.stdout.write(await writeProviderReport(OUT, report, `report-${cli.version}.json`));
}
