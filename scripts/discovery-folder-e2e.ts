import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { Effect } from "effect";
import { withStartModels } from "../src/backend/acp-client";
import type { AgentCliInfo } from "../src/backend/cli";
import { decodeModelListResponse } from "../src/backend/protocol";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import { installFakeAgent, readJsonl, stopClients, writeProviderReport } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/discovery-folder-e2e");
const START_ARGUMENT = "--start-with";

interface Report {
  passed: boolean;
  repeatedStart?: { first: string; second: string; roots: string[]; trusted: string[] };
  leftoverFile?: { used: string; kept: boolean; roots: string[] };
  links?: { agent: string; root: string; outside: string[] };
  afterCleanup?: string;
}

const startedExecutable = process.argv[2] === START_ARGUMENT ? process.argv[3] : undefined;
if (startedExecutable) await listCursorModels(startedExecutable);
else await checkDiscoveryFolder();

async function listCursorModels(executable: string): Promise<void> {
  const cli: AgentCliInfo = { executable, version: "2026.12.14-b001b4d", source: "system" };
  const client = requireProviderDriver("cursor").createClient(cli, 10_000, NO_PROVIDER_CREDENTIALS);
  try {
    client.start();
    await Effect.runPromise(client.request("model/list", withStartModels({}), decodeModelListResponse));
  } finally {
    await stopClients([client]);
  }
}

async function checkDiscoveryFolder(): Promise<void> {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "openbot-e2e-discovery-")));
  const report: Report = { passed: false };
  const temp = join(root, "temp");
  const cursorData = join(root, "cursor-data");
  const sessionLog = join(root, "sessions.jsonl");
  const executable = join(root, "bin", "cursor-agent");

  const startOpenBot = async (): Promise<string> => {
    await rm(sessionLog, { force: true });
    await promisify(execFile)(process.execPath, [import.meta.filename, START_ARGUMENT, executable], {
      env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp, CURSOR_DATA_DIR: cursorData },
    });
    const folders = new Set((await readJsonl<{ cwd: string }>(sessionLog)).map((entry) => entry.cwd));
    assert.equal(folders.size, 1, "Cursor lists its models in one folder.");
    return [...folders].join("");
  };
  const discoveryRoots = () => readdirSync(temp).filter((name) => name.startsWith("openbot-"));
  const trustedFolders = () => readdirSync(join(cursorData, "projects"));

  try {
    await mkdir(temp, { recursive: true });
    await installFakeAgent(executable, "cursor-workspace-trust", { FAKE_CURSOR_SESSION_LOG: sessionLog });

    const first = await startOpenBot();
    const second = await startOpenBot();
    report.repeatedStart = { first, second, roots: discoveryRoots(), trusted: trustedFolders() };
    assert.equal(second, first, "Each start uses the same discovery folder.");
    assert.equal(discoveryRoots().length, 1, "Two starts leave one folder in the temp folder.");
    assert.equal(trustedFolders().length, 1, "Two starts leave one trusted folder in the Cursor data.");

    const planted = join(first, ".cursor", "mcp.json");
    await mkdir(join(first, ".cursor"));
    await writeFile(planted, "{}");
    const afterLeftover = await startOpenBot();
    report.leftoverFile = { used: afterLeftover, kept: existsSync(planted), roots: discoveryRoots() };
    assert.notEqual(afterLeftover, first, "OpenBot does not use a folder that has files of another process.");
    assert.ok(existsSync(planted), "OpenBot does not delete the files of another process.");
    assert.equal(discoveryRoots().length, 1, "OpenBot removes its private folder when it exits.");

    const outside = join(root, "outside");
    await mkdir(outside);
    await rm(first, { recursive: true });
    await symlink(outside, first, "junction");
    const afterAgentLink = await startOpenBot();
    assert.notEqual(afterAgentLink, first, "OpenBot does not use an agent folder that is a link.");

    const sharedRoot = resolve(first, "..");
    await rm(sharedRoot, { recursive: true });
    await symlink(outside, sharedRoot, "junction");
    const afterRootLink = await startOpenBot();
    assert.notEqual(afterRootLink, first, "OpenBot does not use a shared folder that is a link.");
    report.links = { agent: afterAgentLink, root: afterRootLink, outside: readdirSync(outside) };
    assert.deepEqual(readdirSync(outside), [], "OpenBot writes nothing behind a link.");

    await rm(sharedRoot);
    report.afterCleanup = await startOpenBot();
    assert.equal(report.afterCleanup, first, "OpenBot uses the shared folder again when it is clean.");

    report.passed = true;
  } finally {
    process.stdout.write(await writeProviderReport(OUT, report));
    await rm(root, { recursive: true, force: true });
  }
}
