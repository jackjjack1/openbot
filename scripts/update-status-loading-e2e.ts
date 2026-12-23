import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { buildDesktopProbe, reportDesktopProbe, startDesktopProbe, until } from "./desktop-probe";

const OUT = resolve(import.meta.dirname, "../.openbot-build/update-status-loading-e2e");
const probeResult = z.object({ steps: z.array(z.string()), error: z.string().optional() });

await mkdir(OUT, { recursive: true });
const root = await mkdtemp(join(tmpdir(), "openbot-update-status-loading-"));
const bundle = join(root, "update-status-loading-electron.mjs");
const readyFile = join(root, "result.json");
let child: ChildProcess | undefined;
let steps: string[] = [];
let error: string | undefined;

try {
  buildDesktopProbe("update-status-loading", bundle);
  const probe = startDesktopProbe({
    bundle,
    userData: join(root, "user-data"),
    readyFile,
    log: join(OUT, "electron.log"),
  });
  child = probe.child;
  await until(() => existsSync(readyFile) || probe.child.exitCode !== null, "the result of the probe", 60_000);
  assert.ok(existsSync(readyFile), `Electron stopped with no result: see ${OUT}`);
  await probe.exited;
  const result = probeResult.parse(JSON.parse(readFileSync(readyFile, "utf8")));
  steps = result.steps;
  error = result.error;
} catch (cause) {
  error = cause instanceof Error ? cause.message : String(cause);
} finally {
  if (child?.pid !== undefined && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  await rm(root, { recursive: true, force: true });
  await reportDesktopProbe(OUT, { passed: error === undefined, steps, error });
}
