import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  emptyDay,
  METRIC,
  parsePsOutput,
  providerTrees,
  recordValue,
  resourceEventProperties,
} from "../src/main/resource-summary";

const OUT = resolve(import.meta.dirname, "../.openbot-build/resource-local-server-e2e");
const SAMPLES = 4;
const PARENT = `
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
process.stdout.write(String(child.pid) + "\\n");
process.stdin.on("end", () => { child.kill(); process.exit(0); });
process.stdin.resume();
`;

function startTree() {
  const parent = spawn(process.execPath, ["-e", PARENT], { stdio: ["pipe", "pipe", "inherit"] });
  const ready = new Promise<number>((done, fail) => {
    parent.once("error", fail);
    parent.stdout.once("data", (data: Buffer) => done(Number(data.toString().trim())));
  });
  return { parent, ready };
}

const trees = [startTree(), startTree(), startTree()];
try {
  await Promise.all(trees.map((tree) => tree.ready));
  const [server, codex, unknown] = trees.map((tree) => tree.parent.pid);
  assert.ok(server && codex && unknown);
  const day = emptyDay("2026-12-22");
  let processes: Record<string, number> = {};
  for (let sample = 0; sample < SAMPLES; sample++) {
    const { usage } = providerTrees({
      processes: parsePsOutput(execFileSync("ps", ["-axo", "pid=,ppid=,rss=,time=,comm="], { encoding: "utf8" })),
      rootPid: process.pid,
      excludedPids: new Set(),
      registry: new Map(
        sample === 0
          ? [
              [server, "local_server" as const],
              [codex, "codex" as const],
            ]
          : [[server, "local_server" as const]],
      ),
      previousCpuSeconds: null,
      elapsedSeconds: 0,
    });
    for (const tree of usage) recordValue(day, METRIC.providerRss(tree.provider), tree.rssMb);
    if (sample === 0) processes = Object.fromEntries(usage.map((tree) => [tree.provider, tree.processCount]));
    day.samples += 1;
  }
  const properties = resourceEventProperties(day, {
    ramClass: "16",
    cpuClass: "le8",
    arch: "arm64",
    hostKind: "desktop",
  });
  assert.equal(processes.local_server, 2, "the child of a local server counts with the server");
  assert.equal(processes.codex, 2);
  assert.ok(Number(properties.provider_local_server_rss_mb_p95) > 0);
  assert.equal(properties.provider_local_server_sample_pct, 100);
  assert.equal(properties.provider_codex_sample_pct, 25);
  assert.equal(properties.provider_other_sample_pct, 100);
  assert.equal(properties.provider_claude_sample_pct, undefined);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ processes, properties, passed: true }, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
} finally {
  for (const { parent } of trees) parent.stdin.end();
}
