import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const cwd = resolve(import.meta.dirname, "..");
const quickJs = ["quickjs-emscripten-core", "@jitl/quickjs-wasmfile-release-sync"];

export function fixtureOption(name: string) {
  const prefix = `--${name}=`;
  for (const arg of process.argv) {
    if (arg.startsWith(prefix)) return arg.substring(prefix.length);
  }
  return undefined;
}

export function dockStoryOptions() {
  const storybook = fixtureOption("storybook");
  assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");
  return { storybook, browserExecutable: fixtureOption("browser-executable") };
}

async function capture(command: string, args: string[], failure: string) {
  const process = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });
  const chunks: Buffer[] = [];
  process.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  const [code] = await once(process, "close");
  if (code !== 0) throw new Error(failure);
  return Buffer.concat(chunks).toString().trim();
}

export function sourceRevision(message = "Unable to read fixture source SHA.") {
  return capture("git", ["rev-parse", "HEAD"], message);
}

class DeadlineExceeded extends Error {}

interface ProcessPolicy {
  timeoutMs?: number;
  timeoutMessage?: string;
  timeoutSignal?: "SIGTERM" | "SIGKILL";
  failure: (code: number | null, signal: NodeJS.Signals | null, executable: string) => string;
}

export function browserLauncher(policy: ProcessPolicy) {
  async function invoke(executable: string, args: string[], env: NodeJS.ProcessEnv) {
    const child = spawn(executable, args, { cwd, env, stdio: "inherit" });
    let expired = false;
    let escalation: NodeJS.Timeout | undefined;
    function terminate() {
      expired = true;
      const signal = policy.timeoutSignal ?? "SIGTERM";
      child.kill(signal);
      if (signal === "SIGTERM") escalation = setTimeout(() => child.kill("SIGKILL"), 3000);
    }
    const deadline = policy.timeoutMs === undefined ? undefined : setTimeout(terminate, policy.timeoutMs);
    try {
      const [code, signal] = await once(child, "exit");
      if (expired && policy.timeoutMessage) throw new DeadlineExceeded(policy.timeoutMessage);
      if (code !== 0 || signal !== null) throw new Error(policy.failure(code, signal, executable));
    } finally {
      clearTimeout(deadline);
      clearTimeout(escalation);
    }
  }

  async function bundle(file: string, output: string, mode: "cjs" | "esm", flags: string[]) {
    const options = ["--target=node", `--format=${mode}`, "--external=electron", ...flags, `--outfile=${output}`];
    await invoke(process.execPath, ["build", join(cwd, file), ...options], process.env);
    return output;
  }

  return {
    entry(name: string, directory: string, externalQuickJs = false) {
      const flags = externalQuickJs ? quickJs.map((id) => `--external=${id}`) : [];
      return bundle(`scripts/${name}-electron.ts`, join(directory, `${name}.mjs`), "esm", flags);
    },
    preload(directory: string, arm = false) {
      const output = join(directory, arm ? "browserPageArm64.cjs" : "browserPage.cjs");
      return bundle("src/preload/browser-page.ts", output, "cjs", arm ? ['--define=process.arch="arm64"'] : []);
    },
    launch(entry: string, args: string[], linuxFlags: string[] = []) {
      const argv = [entry, ...args];
      if (process.platform === "linux") argv.unshift("--no-sandbox", ...linuxFlags);
      return invoke(join(cwd, "node_modules", ".bin", "electron"), argv, withoutElectronRuntimeFlags(process.env));
    },
  };
}

interface BrowserCheck {
  name: string;
  title: string;
  cases: { exact: number } | { minimum: number };
  scratch?: string;
  smoke?: boolean;
  quickJs?: boolean;
  fingerprint?: boolean;
  pagePreload?: boolean;
}

async function readReport<T>(path: string, schema: z.ZodType<T>) {
  const json = await readFile(path, "utf8");
  return schema.parse(JSON.parse(json));
}

export async function runProxyFixture(name: "github" | "onepassword", title: string, expectedCases: number) {
  const task = `${name}-proxy`;
  const runner = browserLauncher({
    timeoutMs: 120_000,
    timeoutSignal: "SIGKILL",
    failure: (code, signal) => `${title} proxy fixture process failed (${code ?? signal}).`,
  });
  const out = join(cwd, ".openbot-build", `${task}-e2e`);
  const report = join(out, "report.json");
  const runId = randomUUID();
  const work = await mkdtemp(join(tmpdir(), `openbot-${task}-`));
  try {
    await mkdir(out, { recursive: true });
    await rm(report, { force: true });
    const entry = await runner.entry(task, work);
    const revision = await sourceRevision("Unable to read the source SHA.");
    const args = [`--fixture-root=${work}`, `--report-path=${report}`, `--source-sha=${revision}`, `--run-id=${runId}`];
    await runner.launch(entry, args, ["--ozone-platform=headless"]);
    const { status, cases } = await readReport(
      report,
      z.object({
        runId: z.literal(runId),
        sourceSha: z.literal(revision),
        status: z.literal("passed"),
        cases: z.array(z.string()).length(expectedCases),
      }),
    );
    process.stdout.write(JSON.stringify({ status, cases, report }).concat("\n"));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function recordFailure(path: string, id: string, revision: string | undefined, error: unknown) {
  const partial = z.object({
    status: z.string(),
    runId: z.literal(id),
    cases: z.array(z.string()).optional(),
  });
  const report = await readReport(path, partial).catch(() => undefined);
  const timeout = error instanceof DeadlineExceeded;
  if (!timeout && report?.status === "failed") return;
  const failure = {
    status: timeout ? "timed_out" : "failed",
    runId: id,
    sourceSha: revision,
    cases: report?.cases ?? [],
    reason: timeout
      ? "Owned fixture exceeded its 180-second process guard."
      : "Fixture process completion or report verification failed.",
  };
  await writeFile(path, JSON.stringify(failure, null, 2).concat("\n"));
}

export async function runBrowserFixture(config: BrowserCheck) {
  const name = `browser-${config.name}`;
  const output = join(cwd, ".openbot-build", `${name}-${config.smoke ? "smoke" : "e2e"}`);
  const report = join(output, "report.json");
  const title = `Browser ${config.title} fixture`;
  const runner = browserLauncher({
    timeoutMs: 180_000,
    timeoutMessage: `${title} timed out.`,
    failure: (code) => `${title} process failed (${code}).`,
  });
  const id = randomUUID();
  const work = await mkdtemp(join(tmpdir(), `openbot-${config.scratch ?? config.name}-`));
  let revision: string | undefined;
  try {
    await mkdir(output, { recursive: true });
    const flags = [`--fixture-root=${work}`];
    if (config.fingerprint || config.pagePreload) flags.push(`--page-preload=${await runner.preload(output)}`);
    if (config.fingerprint) flags.push(`--arm-page-preload=${await runner.preload(output, true)}`);
    const entry = await runner.entry(name, config.quickJs ? output : work, config.quickJs);
    revision = await sourceRevision();
    const version = await capture(process.execPath, ["--version"], "Unable to read fixture source SHA.");
    flags.push(
      `--report-path=${report}`,
      `--source-sha=${revision}`,
      `--run-id=${id}`,
      `--harness-runtime=${process.version}`,
      `--bun-version=${version}`,
    );
    await runner.launch(entry, flags);
    const list = z.array(z.string());
    const verify = z.object({
      runId: z.literal(id),
      sourceSha: z.literal(revision),
      status: z.literal("passed"),
      cases: "exact" in config.cases ? list.length(config.cases.exact) : list.min(config.cases.minimum),
    });
    const schema = config.fingerprint ? verify.extend({ timings: z.record(z.string(), z.number()) }) : verify;
    const result = await readReport(report, schema);
    const { status, cases } = result;
    const timings = "timings" in result ? result.timings : undefined;
    process.stdout.write(JSON.stringify({ status, cases: cases.length, timings, report }).concat("\n"));
  } catch (error) {
    await recordFailure(report, id, revision, error);
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
