import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setInterval } from "node:timers/promises";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { countCrashDumps } from "../src/main/run-marker";
import { linuxProbeSuite } from "./linux-electron-probe";

const GPU_CRASH_FILE = "gpu-crash.json";
const GPU_START_FILE = "gpu-start.json";

async function until<T>(read: () => T | false | undefined, purpose: string) {
  const end = performance.now() + 30_000;
  for await (const _tick of setInterval(40)) {
    const current = read();
    if (current !== false && current !== undefined) return current;
    if (performance.now() >= end) break;
  }
  throw new Error(`The probe timed out waiting for ${purpose}`);
}

function processArguments(pid: number) {
  return readFileSync(`/proc/${pid}/cmdline`, "utf8").split(/[\0 ]/u);
}

function gpuChild(pid: number, previous?: number): number | undefined {
  const pending = [pid];
  const visited = new Set<number>();
  for (const current of pending) {
    if (visited.has(current)) continue;
    visited.add(current);
    try {
      if (current !== previous && processArguments(current).includes("--type=gpu-process")) return current;
      const task = `/proc/${current}/task`;
      for (const tid of readdirSync(task)) {
        const children = readFileSync(join(task, tid, "children"), "utf8");
        for (const entry of children.trim().split(/\s+/u)) {
          if (Number(entry) > 1) pending.push(Number(entry));
        }
      }
    } catch {}
  }
  return undefined;
}

function readState(value: unknown, childPid: number | undefined) {
  assert(isDynamicRecord(value) && typeof value.pid === "number" && value.pid === childPid);
  assert(typeof value.crashDumps === "string" && typeof value.hardwareAccelerationEnabled === "boolean");
  assert(typeof value.webglRenderer === "string" || value.webglRenderer === null);
  assert(typeof value.gpuCompositing === "string" && isDynamicRecord(value.mode));
  const { reason, hardwareAcceleration } = value.mode;
  assert(typeof reason === "string" && typeof hardwareAcceleration === "boolean");
  return {
    pid: value.pid,
    crashDumps: value.crashDumps,
    hardwareAccelerationEnabled: value.hardwareAccelerationEnabled,
    webglRenderer: value.webglRenderer,
    gpuCompositing: value.gpuCompositing,
    mode: { reason, hardwareAcceleration },
  };
}

type Snapshot = ReturnType<typeof readState>;
const steps: { step: string; ready: Snapshot; gpuProcess?: number }[] = [];
await linuxProbeSuite("gpu-fallback", { steps }, async (root, spawn) => {
  async function start(
    profile: string,
    confirmation: number,
    environment: NodeJS.ProcessEnv = {},
    flags: string[] = [],
  ) {
    const run = await spawn({ profile, environment, switches: [...flags, `--confirm-ms=${confirmation}`] });
    const ready = readState(await run.reply, run.child.pid);
    assert.equal(ready.hardwareAccelerationEnabled, ready.mode.hardwareAcceleration);
    return { ...run, ready };
  }
  type Launch = Awaited<ReturnType<typeof start>>;
  async function quit(run: Launch) {
    assert(run.child.stdin);
    run.child.stdin.write("quit\n");
    assert.equal(await run.exited, 0, run.log);
  }
  async function interrupt(run: Launch) {
    run.terminate();
    await run.exited;
    assert.equal(run.child.signalCode, "SIGKILL");
  }
  async function stopGpuProcess(run: Launch, before: number) {
    process.kill(before, "SIGKILL");
    return until(() => gpuChild(run.ready.pid, before), "the replacement GPU process");
  }
  const data = join(root, "desktop");
  let launch = await start(data, 3000);
  const marker = join(data, GPU_START_FILE);
  const crash = join(data, GPU_CRASH_FILE);
  assert.equal(launch.ready.mode.reason, "default");
  assert(launch.ready.hardwareAccelerationEnabled && existsSync(marker));
  await until(() => !existsSync(marker), "startup confirmation");
  const gpuProcess = await until(() => gpuChild(launch.ready.pid), "the first GPU process");
  steps.push({ ready: launch.ready, gpuProcess, step: "Hardware acceleration on first start" });
  process.kill(gpuProcess, "SIGSEGV");
  await until(() => existsSync(crash), "the GPU failure record");
  await quit(launch);
  const crashRecord = JSON.parse(readFileSync(crash, "utf8"));
  assert(isDynamicRecord(crashRecord) && crashRecord.version === 2 && typeof crashRecord.chromium === "string");
  launch = await start(data, 1000);
  assert.equal(launch.ready.mode.reason, "gpu-process-crash");
  assert(!launch.ready.hardwareAccelerationEnabled && !existsSync(marker));
  assert(launch.ready.webglRenderer, "The software renderer must support WebGL.");
  steps.push({ ready: launch.ready, step: "Desktop recovery" });
  let softwareGpuProcess = await until(() => gpuChild(launch.ready.pid), "a GPU process");
  for (let exit = 0; exit < 3; exit += 1) softwareGpuProcess = await stopGpuProcess(launch, softwareGpuProcess);
  steps.push({ step: "software start after 3 GPU process exits", ready: launch.ready, gpuProcess: softwareGpuProcess });
  await quit(launch);
  launch = await start(data, 1_000);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: false, reason: "gpu-process-crash" });
  softwareGpuProcess = await until(() => gpuChild(launch.ready.pid), "a GPU process");
  let looping = true;
  void launch.exited.then(() => {
    looping = false;
  });
  while (looping) {
    process.kill(softwareGpuProcess, "SIGKILL");
    const previous = softwareGpuProcess;
    const next = await until(() => !looping || gpuChild(launch.ready.pid, previous), "a new GPU process or the quit");
    if (typeof next === "number") softwareGpuProcess = next;
  }
  assert.equal(await launch.exited, 0, "a GPU process restart loop ends with a clean quit");
  steps.push({ step: "software start with a GPU process restart loop", ready: launch.ready });

  launch = await start(data, 1000, { OPENBOT_DISABLE_GPU: "0" });
  assert(launch.ready.hardwareAccelerationEnabled && launch.ready.mode.reason === "environment-on");
  steps.push({ ready: launch.ready, step: "Force hardware acceleration after a crash" });
  await quit(launch);
  await writeFile(crash, JSON.stringify({ chromium: "0", version: 2 }));
  launch = await start(data, 600000);
  assert.equal(launch.ready.mode.reason, "default");
  await quit(launch);
  assert(!existsSync(marker));
  steps.push({ step: "Ignore a crash record from a different Chromium release", ready: launch.ready });
  const staleRecords = join(root, "stale-records");
  await mkdir(staleRecords, { recursive: true });
  const staleRecord = JSON.stringify({ version: 1, chromium: crashRecord.chromium });
  await writeFile(join(staleRecords, GPU_CRASH_FILE), staleRecord);
  await writeFile(join(staleRecords, GPU_START_FILE), staleRecord);
  launch = await start(staleRecords, 600_000);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "default" });
  assert.equal(launch.ready.hardwareAccelerationEnabled, true);
  await quit(launch);
  steps.push({ step: "records from a version before the false-crash fixes", ready: launch.ready });
  const contextLost = join(root, "context-lost");
  launch = await start(contextLost, 1_000, {}, ["--context-lost"]);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "default" });
  assert.equal(existsSync(join(contextLost, GPU_CRASH_FILE)), false, "a context-loss exit writes no crash file");
  await quit(launch);
  launch = await start(contextLost, 1_000);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "default" });
  steps.push({ step: "after a GPU context loss", ready: launch.ready });
  await quit(launch);

  const killed = join(root, "interrupted");
  for (const reason of ["default", "unfinished-start-retry"]) {
    launch = await start(killed, 600000);
    assert(launch.ready.hardwareAccelerationEnabled && launch.ready.mode.reason === reason);
    steps.push({ ready: launch.ready, step: `Interrupt startup during ${reason}` });
    await interrupt(launch);
    assert(existsSync(join(killed, GPU_START_FILE)));
  }
  launch = await start(killed, 1000);
  assert(!launch.ready.hardwareAccelerationEnabled && launch.ready.mode.reason === "unfinished-start");
  steps.push({ ready: launch.ready, step: "Software recovery after two interruptions" });
  await quit(launch);
  const crashed = join(root, "crashed-start");
  launch = await start(crashed, 600_000);
  launch.child.stdin?.write("crash\n");
  await launch.exited;
  const crashDumps = launch.ready.crashDumps;
  await until(
    () => countCrashDumps(crashDumps, 0, Number.POSITIVE_INFINITY) > 0,
    "the main process crash writes a dump",
  );
  launch = await start(crashed, 1_000);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: false, reason: "unfinished-start" });
  steps.push({ step: "after a crashed start", ready: launch.ready });
  await quit(launch);
  const hung = join(root, "hung-quit");
  launch = await start(hung, 600_000, {}, ["--hang-on-quit"]);
  launch.child.stdin?.write("quit\n");
  await until(() => !existsSync(join(hung, GPU_START_FILE)), "a quit that starts removes the start file");
  await interrupt(launch);
  launch = await start(hung, 1_000);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "default" });
  steps.push({ step: "after a killed teardown", ready: launch.ready });
  await quit(launch);

  const forced = join(root, "disabled");
  launch = await start(forced, 1000, { OPENBOT_DISABLE_GPU: "1" });
  assert.equal(launch.ready.mode.reason, "environment-off");
  assert(!launch.ready.hardwareAccelerationEnabled && !existsSync(join(forced, GPU_START_FILE)));
  assert.equal(launch.ready.webglRenderer, null);
  steps.push({ ready: launch.ready, step: "Disable desktop WebGL" });
  await quit(launch);
  const server = join(root, "server");
  launch = await start(server, 1_000, { OPENBOT_DISABLE_GPU: "0" }, ["--server"]);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "server" });
  assert.equal(launch.ready.gpuCompositing.startsWith("enabled"), false, "a server composites on the CPU");
  assert.notEqual(launch.ready.webglRenderer, null, "a server page gets a WebGL context");
  assert.equal(existsSync(join(server, GPU_START_FILE)), false, "a server writes no start file");
  assert.match(launch.ready.webglRenderer ?? "", /SwiftShader/iu, "a server runs WebGL on SwiftShader");
  const serverGpuProcess = await until(() => gpuChild(launch.ready.pid), "a GPU process");
  assert.equal(
    processArguments(serverGpuProcess).includes("--use-angle=swiftshader-webgl"),
    true,
    "a server starts its GPU process on SwiftShader",
  );
  assert.equal(
    readFileSync(launch.log, "utf8").includes("Exiting GPU process"),
    false,
    "a server GPU process starts with no failed hardware start",
  );
  steps.push({ step: "server", ready: launch.ready, gpuProcess: serverGpuProcess });
  process.kill(serverGpuProcess, "SIGSEGV");
  await until(() => gpuChild(launch.ready.pid, serverGpuProcess), "a new server GPU process after a crash");
  assert.equal(existsSync(join(server, GPU_CRASH_FILE)), false, "a server GPU crash writes no crash file");
  await quit(launch);
  await writeFile(join(server, GPU_CRASH_FILE), JSON.stringify({ version: 2, chromium: crashRecord.chromium }));
  launch = await start(server, 1_000, {}, ["--server"]);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: true, reason: "server" });
  assert.match(launch.ready.webglRenderer ?? "", /SwiftShader/iu, "a server keeps WebGL with an old crash file");
  steps.push({ step: "server with an old crash file", ready: launch.ready });
  let serverLoopGpuProcess = await until(() => gpuChild(launch.ready.pid), "a server GPU process");
  let serverLooping = true;
  void launch.exited.then(() => {
    serverLooping = false;
  });
  while (serverLooping) {
    process.kill(serverLoopGpuProcess, "SIGKILL");
    const previous = serverLoopGpuProcess;
    const next = await until(
      () => !serverLooping || gpuChild(launch.ready.pid, previous),
      "a new server GPU process or the quit",
    );
    if (typeof next === "number") serverLoopGpuProcess = next;
  }
  assert.equal(await launch.exited, 0, "a server GPU process restart loop ends with a clean quit");
  assert(existsSync(join(server, "gpu-restart-loop.json")), "a server GPU process restart loop writes its record");
  launch = await start(server, 1_000, {}, ["--server"]);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: false, reason: "server-gpu-restart-loop" });
  assert.equal(launch.ready.webglRenderer, null, "a server after a GPU process restart loop starts with no WebGL");
  steps.push({ step: "server after a GPU process restart loop", ready: launch.ready });
  await quit(launch);
  launch = await start(join(root, "server-forced-software"), 1_000, { OPENBOT_DISABLE_GPU: "1" }, ["--server"]);
  assert.deepEqual(launch.ready.mode, { hardwareAcceleration: false, reason: "environment-off" });
  steps.push({ step: "server with OPENBOT_DISABLE_GPU=1", ready: launch.ready });
  await quit(launch);
});
