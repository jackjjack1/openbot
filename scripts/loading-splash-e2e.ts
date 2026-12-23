import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import type { CDPSession, Page } from "playwright-core";
import { argument, WAIT_MS } from "./channel-e2e-support";
import { type AutomationSession, assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { type DevInstanceRecord, readDevInstanceRecords } from "./dev-automation/instance-registry";

const NAME = "loading-splash";
const ROOT = resolve(import.meta.dirname, "..");
const POLL_MS = 100;
const COVER_WAIT_MS = 30_000;
const COVER_TRIES = 3;
const COVER_SHOWN = "__splashCoverShown";
const runs = Number(argument("runs") ?? "3");
assert.ok(Number.isInteger(runs) && runs >= 0, "--runs takes a whole number, 0 or more.");
const label = argument("label") ?? "current";
const pauseHostS = Number(argument("pause-host") ?? "0");
assert.ok(Number.isFinite(pauseHostS) && pauseHostS >= 0, "--pause-host takes a number of seconds.");
const pauseOnlineS = Number(argument("pause-host-online") ?? "0");
assert.ok(Number.isFinite(pauseOnlineS) && pauseOnlineS >= 0, "--pause-host-online takes a number of seconds.");
const accountWaitS = Number(argument("account-wait") ?? "6");
assert.ok(Number.isFinite(accountWaitS) && accountWaitS > 0, "--account-wait takes a number of seconds.");
assert.match(label, /^\w[\w.-]*$/, "--label takes a folder name, not a path.");
const OUT = resolve(ROOT, ".openbot-build", NAME, label);
const logger = createOpenBotLogger(NAME);

interface SplashLog {
  screens: { at: number; age: number; where: string; goneAt?: number }[];
  starts: number[];
  states: { at: number; state: string; issue: string | null }[];
  auth: { at: number; status: string }[];
  attachedAt: number;
  splashEndedAtAttach: boolean;
}

interface Cover {
  window: { width: number; height: number };
  share: number;
}

interface RunReport {
  layerStarts: number;
  unseenSplash: boolean;
  attachedAt: number;
  screens: SplashLog["screens"];
  states: SplashLog["states"];
  auth: SplashLog["auth"];
  workspaceReadyMs: number | null;
}

const RECORDER = `(() => {
  if (window.__splashLog) return;
  const log = {
    screens: [],
    starts: [],
    states: [],
    auth: [],
    attachedAt: Math.round(performance.now()),
    splashEndedAtAttach:
      (document.getElementById("root")?.childElementCount ?? 0) > 0 && document.querySelector(".app-loading") === null,
  };
  window.__splashLog = log;
  const seen = new WeakSet();
  const shown = [];
  const scan = () => {
    for (const entry of shown) {
      if (entry.screen.isConnected || entry.log.goneAt !== undefined) continue;
      entry.log.goneAt = Math.round(performance.now());
    }
    for (const screen of document.querySelectorAll('.app-loading[data-scene="layers"]')) {
      if (seen.has(screen)) continue;
      seen.add(screen);
      const mountedAt = Number.parseFloat(screen.style.getPropertyValue("--app-loading-at")) || 0;
      const where = [];
      for (let node = screen.parentElement; node && where.length < 3; node = node.parentElement)
        where.push(node.className || node.tagName.toLowerCase());
      const entry = { at: Math.round(performance.now()), age: Math.round(mountedAt * 1000), where: where.join(" < ") };
      log.screens.push(entry);
      shown.push({ screen, log: entry });
    }
    for (const world of document.querySelectorAll('.app-loading[data-scene="layers"][data-phase="loading"] .app-loading-world')) {
      const start = world.getAnimations()[0]?.startTime;
      if (start === null || start === undefined) continue;
      if (!log.starts.some((known) => Math.abs(known - Number(start)) < 50)) log.starts.push(Math.round(Number(start)));
    }
  };
  let reading = false;
  const readState = async () => {
    if (reading) return;
    reading = true;
    try {
      const remote = (await window.openbot.servers.list()).find((server) => server.kind === "remote");
      const last = log.states[log.states.length - 1];
      const state = remote?.state ?? "none";
      const issue = remote?.issue?.code ?? null;
      if (!last || last.state !== state || last.issue !== issue)
        log.states.push({ at: Math.round(performance.now()), state, issue });
      const status = (await window.openbot.auth.getState()).status;
      if (log.auth[log.auth.length - 1]?.status !== status) log.auth.push({ at: Math.round(performance.now()), status });
    } finally {
      reading = false;
    }
  };
  setInterval(() => void readState().catch(() => undefined), ${POLL_MS});
  scan();
  new MutationObserver(scan).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-phase"] });
  setInterval(scan, ${POLL_MS});
})()`;

const COVER_RECORDER = `(() => {
  const covers = [];
  window.__splashCovers = covers;
  const measure = () => {
    const screen = document.querySelector('.app-loading[data-scene="layers"]');
    if (!screen) return;
    const s = screen.getBoundingClientRect();
    const width = Math.max(0, Math.min(innerWidth, s.right) - Math.max(0, s.left));
    const height = Math.max(0, Math.min(innerHeight, s.bottom) - Math.max(0, s.top));
    covers.push({ window: { width: innerWidth, height: innerHeight }, share: (width * height) / (innerWidth * innerHeight) });
    if (covers.length === 1) void window.${COVER_SHOWN}();
  };
  new MutationObserver((_, observer) => {
    if (covers.length === 0) measure();
    if (covers.length > 0) observer.disconnect();
  }).observe(document, { subtree: true, childList: true });
  addEventListener("resize", () => requestAnimationFrame(measure));
})()`;

function testClient(): DevInstanceRecord {
  const instances = readDevInstanceRecords().filter(
    (record) => record.service === "test-client" && resolve(record.projectRoot) === ROOT,
  );
  assert.equal(
    instances.length,
    1,
    "Start `OPENBOT_DEV_CLIENT_TRANSPORT=webrtc OPENBOT_DEV_RTT_MS=600 bun run dev:test-client` in this worktree first.",
  );
  const [instance] = instances;
  assert.ok(instance);
  return instance;
}

async function poll<T>(what: string, read: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const value = await read().catch((error: unknown) => {
      logger.debug(`${what}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    if (value !== null) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}.`);
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

function hostMainPid(): number {
  const hosts = readDevInstanceRecords().filter(
    (record) => record.service === "app" && resolve(record.projectRoot) === ROOT,
  );
  assert.equal(hosts.length, 1, "Start the dev host of this worktree with `bun run dev:test-client`.");
  const [host] = hosts;
  assert.ok(host);
  let children: string[] = [];
  try {
    children = execFileSync("pgrep", ["-P", String(host.pid)], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  } catch {}
  const main = children.find((pid) =>
    execFileSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).includes("/MacOS/Electron "),
  );
  assert.ok(main, "The dev host has no Electron main process.");
  return Number(main);
}

function accountServiceGroup(): number {
  const output = execFileSync("bun", ["scripts/dev-stack.ts", "status"], { cwd: ROOT, encoding: "utf8" });
  const status: {
    stacks: { projectRoot: string; processes: { name: string; pid: number; state: string }[] }[];
  } = JSON.parse(output.slice(output.indexOf("{")));
  const api = status.stacks
    .filter((stack) => resolve(stack.projectRoot) === ROOT)
    .flatMap((stack) => stack.processes)
    .find((entry) => entry.name === "api" && entry.state === "live");
  assert.ok(api, "This worktree's stack has no account service.");
  return api.pid;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(130));

function pause(name: string, target: number, seconds: number): () => void {
  let paused = true;
  const resume = () => {
    if (!paused) return;
    paused = false;
    clearTimeout(timer);
    process.off("exit", resume);
    process.kill(target, "SIGCONT");
    logger.info(`${name} continues (${target}).`);
  };
  process.kill(target, "SIGSTOP");
  process.on("exit", resume);
  logger.info(`${name} stops for ${seconds} s (${target}).`);
  const timer = setTimeout(resume, seconds * 1000);
  return resume;
}

function connect(instance: DevInstanceRecord): Promise<AutomationSession> {
  return connectToDevApp(instance.remoteDebuggingPort, logger, {
    expectedRendererPort: instance.rendererPort,
    ownerPid: instance.pid,
  });
}

async function selectRemoteServer(instance: DevInstanceRecord): Promise<void> {
  const session = await connect(instance);
  try {
    const selected = await session.page.evaluate(`(async () => {
      const servers = await window.openbot.servers.list();
      const remote = servers.find((server) => server.kind === "remote");
      if (!remote) return null;
      if (!remote.active) await window.openbot.servers.select(remote.id);
      return remote.name;
    })()`);
    assert.ok(selected, "The test client has no remote server. Restart the test client after the host registers.");
    logger.info(`server: ${String(selected)}`);
  } finally {
    await session.close();
  }
}

async function waitForWorkspace(page: Page, what: string): Promise<void> {
  await page
    .waitForFunction(
      () =>
        performance.getEntriesByName("openbot:remote-workspace-ready").length > 0 &&
        document.querySelector(".app-loading") === null,
      undefined,
      { polling: POLL_MS, timeout: WAIT_MS },
    )
    .catch((error: unknown) => {
      throw new Error(`Timed out: ${what}.`, { cause: error });
    });
}

async function growCover(page: Page, cdp: CDPSession, shown: Promise<void>): Promise<Cover[]> {
  const screen = await page.evaluate<{ width: number; height: number }>(
    "({ width: screen.width, height: screen.height })",
  );
  await page.reload({ waitUntil: "commit" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("Timed out: the layers screen shows.")), COVER_WAIT_MS);
  });
  await Promise.race([shown, late]).finally(() => clearTimeout(timer));
  try {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: screen.width,
      height: screen.height,
      deviceScaleFactor: 0,
      mobile: false,
    });
    await page.waitForFunction((width) => innerWidth === width, screen.width);
    await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    await page.screenshot({ path: resolve(OUT, "full-screen.png") });
    return await page.evaluate<Cover[]>("window.__splashCovers");
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride");
  }
}

async function checkCover(instance: DevInstanceRecord): Promise<{ before: Cover; after: Cover }> {
  const session = await connect(instance);
  try {
    const page = session.page;
    let show: () => void = () => undefined;
    await page.exposeFunction(COVER_SHOWN, () => show());
    await page.addInitScript(COVER_RECORDER);
    const cdp = await page.context().newCDPSession(page);
    mkdirSync(OUT, { recursive: true });
    for (let attempt = 1; attempt <= COVER_TRIES; attempt += 1) {
      const shown = new Promise<void>((done) => {
        show = done;
      });
      const covers = await growCover(page, cdp, shown);
      const [before] = covers;
      const after = covers.at(-1);
      if (before && after && after.window.width > before.window.width) {
        logger.info("cover", JSON.stringify({ before, after }));
        return { before, after };
      }
      logger.info(`The layers screen ended before the window grew (${attempt}/${COVER_TRIES}).`);
      await waitForWorkspace(page, "the workspace shows after the cover check");
    }
    throw new Error("The layers screen ended before the window grew each time.");
  } finally {
    await session.close();
  }
}

async function run(previous: DevInstanceRecord): Promise<RunReport | null> {
  const restart = spawn("bun", ["scripts/dev-stack.ts", "restart-client"], { cwd: ROOT, stdio: "inherit" });
  const restarted = new Promise<void>((done, fail) => {
    restart.once("error", fail);
    restart.once("exit", (code) => (code === 0 ? done() : fail(new Error(`restart-client exited with ${code}.`))));
  });
  restarted.catch(() => undefined);
  const resumes: (() => void)[] = [];
  try {
    const instance = await poll("the test client starts again", async () => {
      const next = testClient();
      return next.pid !== previous.pid ? next : null;
    });
    if (pauseHostS > 0) resumes.push(pause("The dev host", hostMainPid(), pauseHostS));
    const report = await recordStart(instance, resumes);
    await restarted;
    return report;
  } finally {
    for (const resume of resumes) resume();
  }
}

async function readReport(page: Page): Promise<RunReport | null> {
  const log = await page.evaluate<SplashLog>("window.__splashLog");
  if (log.screens.length === 0) return null;
  const unseenSplash = log.splashEndedAtAttach;
  const ready = await page.evaluate<number | null>(
    `performance.getEntriesByName("openbot:remote-workspace-ready")[0]?.startTime ?? null`,
  );
  return {
    layerStarts: log.starts.length + (unseenSplash ? 1 : 0),
    unseenSplash,
    attachedAt: log.attachedAt,
    screens: log.screens,
    states: log.states,
    auth: log.auth,
    workspaceReadyMs: ready === null ? null : Math.round(ready),
  };
}

async function checkAccountWait(instance: DevInstanceRecord): Promise<RunReport> {
  const session = await connect(instance);
  let resume: (() => void) | undefined;
  try {
    const page = session.page;
    await page.addInitScript(RECORDER);
    await waitForWorkspace(page, "the workspace shows before the account service stops");
    resume = pause("The account service", -accountServiceGroup(), accountWaitS);
    await page.reload({ waitUntil: "commit" });
    await waitForWorkspace(page, "the workspace shows while the account service is stopped");
    const report = await readReport(page);
    assert.ok(report, "The reloaded window showed no loading screen.");
    logger.info("account", JSON.stringify(report));
    return report;
  } finally {
    resume?.();
    await session.close();
  }
}

async function recordStart(instance: DevInstanceRecord, resumes: (() => void)[]): Promise<RunReport | null> {
  const session = await poll("the new window takes a CDP connection", () => connect(instance));
  try {
    const page = session.page;
    await page.evaluate(RECORDER);
    if (pauseOnlineS > 0) {
      await page.evaluate(`new Promise((done) => {
        const observer = new PerformanceObserver((list) => {
          if (!list.getEntriesByName("openbot:remote-workspace-load").length) return;
          observer.disconnect();
          done(true);
        });
        observer.observe({ type: "mark", buffered: true });
      })`);
      resumes.push(pause("The dev host", hostMainPid(), pauseOnlineS));
    }
    await waitForWorkspace(page, "the workspace shows");
    return await readReport(page);
  } finally {
    await session.close();
  }
}

const instance = testClient();
assertMutationAllowed({
  command: "loading-splash restarts",
  allowMutations: process.argv.includes("--allow-mutations"),
  instanceNamed: true,
  target: instance.instanceId,
});
await selectRemoteServer(instance);
const cover = await checkCover(instance);
const account = await checkAccountWait(instance);
const reports: RunReport[] = [];
let missed = 0;
let current = instance;
while (reports.length < runs) {
  const report = await run(current);
  current = testClient();
  if (report) {
    reports.push(report);
    logger.info(`run ${reports.length}/${runs}`, JSON.stringify(report));
  } else {
    missed += 1;
    logger.info("The splash ended before the attach. The run starts again.");
    assert.ok(missed <= runs * 2, "Too many runs ended before the attach.");
  }
}
mkdirSync(OUT, { recursive: true });
const failures = [
  ...(account.layerStarts === 1 ? [] : [`account: ${account.layerStarts} starts`]),
  ...reports.flatMap((report, index) =>
    report.layerStarts === 1 ? [] : [`run ${index + 1}: ${report.layerStarts} starts`],
  ),
  ...(cover.after.share < 0.999
    ? [`the layers screen covers ${(cover.after.share * 100).toFixed(1)}% of the grown window`]
    : []),
];
writeFileSync(
  resolve(OUT, "report.json"),
  `${JSON.stringify({ label, pauseHostS, pauseOnlineS, accountWaitS, cover, account, runs: reports, missed, failures }, null, 2)}\n`,
);
logger.info(`report: ${resolve(OUT, "report.json")}`);
assert.deepEqual(failures, [], failures.join("; "));
