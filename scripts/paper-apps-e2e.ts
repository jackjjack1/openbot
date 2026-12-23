import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { isPluginAppConfig, type MarketplacePluginApp } from "@openbot/ui/features/settings/marketplace-plugins";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { testMcpServer } from "../src/backend/mcp-probe";
import { McpServerStore } from "../src/backend/mcp-server-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import {
  createPluginAppConfig,
  MARKETPLACE_PLUGINS,
} from "../src/renderer/src/features/settings/marketplace-plugin-catalog";

const OUT = resolve(import.meta.dirname, "../.openbot-build/paper-apps-e2e.json");
const HOME_MARK = "OPENBOT_PAPER_E2E_HOME";

const FAKE_PAPER = `#!${process.execPath}
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\\n")) !== -1) {
    const message = JSON.parse(buffer.slice(0, newline));
    buffer = buffer.slice(newline + 1);
    if (message.id === undefined) continue;
    const result =
      message.method === "initialize"
        ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "paper", version: "1" } }
        : { tools: [{ name: "get_basic_info", inputSchema: { type: "object" } }] };
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n");
  }
});
`;

function listedApp(slug: string): MarketplacePluginApp {
  const app = MARKETPLACE_PLUGINS.find((plugin) => plugin.slug === slug)?.apps[0];
  assert.ok(app, `the catalog lists ${slug}`);
  return app;
}

async function run(home: string) {
  assert.equal(homedir(), home, "the check uses its own home folder");
  const desktop = listedApp("paper");
  const cloud = listedApp("paper-cloud");
  const local = createPluginAppConfig(desktop);
  const remote = createPluginAppConfig(cloud);

  const missing = await runCauseEffect(testMcpServer(local));
  assert.deepEqual(missing, { toolCount: 0, error: sourceText("error.backend.mcpPaperDesktopMissing") });

  const otherCommand = "~/.other/bin/other";
  const other = await runCauseEffect(testMcpServer({ ...local, name: "other", command: otherCommand }));
  assert.equal(other.error, sourceText("error.backend.mcpCommandNotFound", { command: otherCommand }));

  const program = join(home, ".paper/bin/paper");
  await mkdir(join(home, ".paper/bin"), { recursive: true });
  await writeFile(program, FAKE_PAPER);
  await chmod(program, 0o755);
  const found = await runCauseEffect(testMcpServer(local));
  assert.deepEqual(found, { toolCount: 1, error: null });

  const database = new OpenBotDatabase(join(home, "data"));
  await runCauseEffect(database.initialize());
  const store = new McpServerStore(database);
  const savedLocal = store.save(local);
  const savedRemote = store.save(remote);
  assert.ok(isPluginAppConfig(savedLocal, desktop), "the local row stays the Paper app");
  assert.ok(isPluginAppConfig(savedRemote, cloud), "the remote row is the Paper Cloud app");
  assert.ok(!isPluginAppConfig(savedLocal, cloud));
  assert.ok(!isPluginAppConfig(savedRemote, desktop));
  database.close();

  const ownRow = (url: string) => ({ ...remote, name: "paper", url });
  const recognized = {
    withSlash: isPluginAppConfig(ownRow("https://mcp.paper.design/"), cloud),
    withoutSlash: isPluginAppConfig(ownRow("https://mcp.paper.design"), cloud),
    otherPath: isPluginAppConfig(ownRow("https://mcp.paper.design/other"), cloud),
    otherHost: isPluginAppConfig(ownRow("https://paper.example.com/"), cloud),
  };
  assert.deepEqual(recognized, { withSlash: true, withoutSlash: true, otherPath: false, otherHost: false });

  const report = { missing, other, found, saved: [savedLocal.name, savedRemote.name], recognized };
  await mkdir(resolve(OUT, ".."), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\nPASS - ${OUT}\n`);
}

const home = process.env[HOME_MARK];
if (home) await run(home);
else {
  const directory = await mkdtemp(join(tmpdir(), "openbot-paper-apps-"));
  try {
    const child = spawnSync(process.execPath, [import.meta.filename], {
      env: { ...process.env, HOME: directory, USERPROFILE: directory, [HOME_MARK]: directory },
      stdio: "inherit",
      timeout: 60_000,
    });
    process.exitCode = child.status ?? 1;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
