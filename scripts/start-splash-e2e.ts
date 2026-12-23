import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { GENERIC_WINDOW } from "@openbot/ui/features/account/window-drawing";
import { chromium, type Page } from "playwright-core";
import { argument, WAIT_MS } from "./channel-e2e-support";
import { assertMutationAllowed, connectToDevApp, withNarrowDevWindow } from "./dev-automation/cdp-client";
import { type DevInstanceRecord, readDevInstanceRecords } from "./dev-automation/instance-registry";
import { signInDevHost } from "./remote-perf-support";

const NAME = "start-splash";
const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".openbot-build", NAME);
const SAVED_WINDOW = "openbot:startup-window";
const FORGET_ONCE = "start-splash-e2e:forget";
const ANIMATION_SETTING = "openbot:startup-animation";
const LARGEST_MISS_PX = 3;
const QUICK_START_MS = 1100;
const NARROW = { width: 380, height: 760 };
const WIDE = { width: 1440, height: 900 };
const surfaces = (argument("surfaces") ?? "desktop,web").split(",");
const REPORT = resolve(OUT, `report-${surfaces.join("-")}.json`);
const pictures = process.argv.includes("--pictures");
const logger = createOpenBotLogger(NAME);

interface ScreenLog {
  scene: string;
  at: number;
  goneAt: number | null;
  phases: string[];
  sheets: number;
  marks: number;
  pictures: number;
  miss: Record<string, number>;
}

interface StartLog {
  screens: ScreenLog[];
  runs: number[];
  bareFrames: number;
  frames: number;
  longestFrameMs: number;
}

interface StartReport extends StartLog {
  name: string;
}

declare global {
  interface Window {
    __startLog?: StartLog;
  }
}

function forgetOnce({ request, saved }: { request: string; saved: string }): void {
  if (sessionStorage.getItem(request) === null) return;
  sessionStorage.removeItem(request);
  localStorage.removeItem(saved);
}

function recordStart(): void {
  if (window.__startLog || window.top !== window) return;
  const log: StartLog = { screens: [], runs: [], bareFrames: 0, frames: 0, longestFrameMs: 0 };
  window.__startLog = log;
  const known = new Map<Element, ScreenLog>();
  const real: Record<string, string> = {
    window: ".app-window",
    sidebar: "aside.sidebar",
    chat: ":is(main, .conversation-panel)",
    composer: ".composer",
  };
  const missOf = (screen: Element, name: string, selector: string) => {
    const face = screen.querySelector(`.app-loading-layer[data-name="${name}"] > .app-loading-layer-face`);
    const target = [...document.querySelectorAll(selector)].find(
      (element) => !element.closest(".app-loading") && element.getBoundingClientRect().width >= 20,
    );
    if (!face || !target) return null;
    const one = face.getBoundingClientRect();
    const two = target.getBoundingClientRect();
    return Math.round(
      Math.max(
        Math.abs(one.left - two.left),
        Math.abs(one.top - two.top),
        Math.abs(one.right - two.right),
        Math.abs(one.bottom - two.bottom),
      ),
    );
  };
  let before = performance.now();
  const frame = () => {
    const now = performance.now();
    const shown = [...document.querySelectorAll(".app-loading")];
    if (shown.length > 0) {
      log.frames += 1;
      log.longestFrameMs = Math.max(log.longestFrameMs, Math.round(now - before));
    }
    before = now;
    for (const [element, entry] of known) if (!element.isConnected) entry.goneAt ??= Math.round(now);
    for (const element of shown) {
      if (!(element instanceof HTMLElement)) continue;
      let entry = known.get(element);
      if (!entry) {
        entry = {
          scene: element.dataset.scene ?? "",
          at: Math.round(now),
          goneAt: null,
          phases: [],
          sheets: 0,
          marks: 0,
          pictures: 0,
          miss: {},
        };
        known.set(element, entry);
        log.screens.push(entry);
      }
      const phase = element.dataset.phase ?? "";
      if (entry.phases.at(-1) !== phase) entry.phases.push(phase);
      if (phase === "loading") {
        entry.sheets = element.querySelectorAll(".app-loading-layer").length;
        entry.marks = element.querySelectorAll(".app-loading-layer-mark").length;
        entry.pictures = element.querySelectorAll(".app-loading-layer-mark[data-picture]").length;
      }
      if (phase === "land") {
        for (const [name, selector] of Object.entries(real)) {
          const miss = missOf(element, name, selector);
          if (miss !== null) entry.miss[name] = miss;
        }
      }
      const rise = element.querySelector(".app-loading-world")?.getAnimations()[0];
      if (typeof rise?.startTime === "number") {
        const start = Math.round(rise.startTime);
        if (!log.runs.some((run) => Math.abs(run - start) < 2)) log.runs.push(start);
      }
    }
    const covered = shown.length > 0 || document.querySelector(".app-window, form, .app-loading-shell") !== null;
    if (log.screens.length > 0 && !covered) log.bareFrames += 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const wholeStart = () => {
  const log = window.__startLog;
  return (
    log !== undefined &&
    log.screens.length > 0 &&
    log.screens.every((screen) => screen.goneAt !== null) &&
    document.querySelector(".app-window") !== null
  );
};

async function readStart(page: Page, name: string): Promise<StartReport> {
  await page
    .waitForFunction(wholeStart, undefined, { polling: 100, timeout: WAIT_MS })
    .catch(async (error: unknown) => {
      await page.screenshot({ path: resolve(OUT, `${name}-failure.png`) }).catch(() => undefined);
      throw new Error(`${name}: the window did not open.`, { cause: error });
    });
  const log = await page.evaluate(() => window.__startLog);
  assert.ok(log);
  return { ...log, name };
}

async function takePictures(page: Page, name: string): Promise<void> {
  if (!pictures) return;
  await page.waitForSelector(".app-loading-layer", { timeout: WAIT_MS }).catch(() => undefined);
  for (let nth = 0; nth < 14; nth += 1) {
    if (nth > 0 && (await page.locator(".app-loading").count()) === 0) break;
    await page.screenshot({ path: resolve(OUT, `${name}-${nth}.png`) }).catch(() => undefined);
  }
}

async function start(page: Page, name: string): Promise<StartReport> {
  await page.reload({ waitUntil: "commit" });
  await takePictures(page, name);
  const report = await readStart(page, name);
  logger.info(name, JSON.stringify(report));
  return report;
}

async function remember(page: Page): Promise<void> {
  await page
    .waitForFunction((key) => localStorage.getItem(key) !== null, SAVED_WINDOW, { polling: 100, timeout: 30_000 })
    .catch((error: unknown) => {
      throw new Error("The app did not remember its window.", { cause: error });
    });
}

async function countBlankPictures(page: Page): Promise<number> {
  return page.evaluate(async (key) => {
    const found = localStorage.getItem(key)?.match(/data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+/g) ?? [];
    let blank = 0;
    for (const address of found) {
      const image = new Image();
      image.src = address;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const paper = canvas.getContext("2d");
      paper?.drawImage(image, 0, 0);
      const data = paper?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 0) > 127) painted += 1;
      if (painted < data.length / 40) blank += 1;
    }
    return blank;
  }, SAVED_WINDOW);
}

async function countMissingPictures(page: Page): Promise<number> {
  return page.evaluate((key) => {
    const saved: { sheets: { marks: { name: string; picture?: string }[] }[] } = JSON.parse(
      localStorage.getItem(key) ?? '{"sheets":[]}',
    );
    return saved.sheets.flatMap((sheet) => sheet.marks).filter((mark) => mark.name === "avatar" && !mark.picture)
      .length;
  }, SAVED_WINDOW);
}

async function setPhoto(page: Page, color: string | null): Promise<string> {
  return page.evaluate(async (fill) => {
    const agents = await window.openbot.agent.listAgents("local");
    const shown = [...document.querySelectorAll<HTMLElement>(".sidebar .agent-row")].map((row) => row.innerText);
    const agent = agents.find((entry) => shown.some((text) => text.includes(entry.name)));
    if (!agent) throw new Error("The agent list is empty.");
    if (fill === null) {
      await window.openbot.agent.setAvatar({ agentId: agent.id, image: null });
      return "";
    }
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 200;
    const paper = canvas.getContext("2d");
    if (!paper) throw new Error("The test photo was not drawn.");
    paper.fillStyle = fill;
    paper.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("The test photo was not made.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const stored = await window.openbot.agent.setAvatar({ agentId: agent.id, image: { mimeType: "image/png", bytes } });
    return stored.avatarUrl ?? "";
  }, color);
}

async function rememberPhoto(page: Page, color: string): Promise<string> {
  const address = await setPhoto(page, color);
  await page.waitForFunction(
    (wanted) =>
      [...document.querySelectorAll<HTMLImageElement>(".agent-row img")].some((image) => image.src === wanted),
    address,
    { polling: 100, timeout: WAIT_MS },
  );
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page
    .waitForFunction(
      ({ key, wanted }) => localStorage.getItem(key)?.includes(wanted) === true,
      { key: SAVED_WINDOW, wanted: address },
      {
        polling: 100,
        timeout: 15_000,
      },
    )
    .catch((error: unknown) => {
      throw new Error("The app did not remember the new photo.", { cause: error });
    });
  return address;
}

async function checkPhoto(page: Page): Promise<string[]> {
  const failures: string[] = [];
  try {
    const first = await rememberPhoto(page, "#d02020");
    const second = await rememberPhoto(page, "#2040d0");
    if (
      await page.evaluate(({ key, old }) => localStorage.getItem(key)?.includes(old), { key: SAVED_WINDOW, old: first })
    )
      failures.push("desktop: the old photo stays in the remembered window");
    await page.reload({ waitUntil: "commit" });
    const mark = page.locator(`.app-loading-layer-mark[style*="${second}"]`).first();
    await mark.waitFor({ state: "attached", timeout: WAIT_MS });
    const shown = await mark.evaluate(async (element, address) => {
      const corner = getComputedStyle(element).borderRadius;
      const image = new Image();
      image.src = address;
      return image.decode().then(
        () => ({ corner, loaded: image.naturalWidth > 0 }),
        () => ({ corner, loaded: false }),
      );
    }, second);
    if (!shown.loaded) failures.push("desktop: the remembered photo does not load");
    if (shown.corner === "0px") failures.push("desktop: the remembered photo has no round corners");
    await page.screenshot({ path: resolve(OUT, "desktop-photo.png") }).catch(() => undefined);
    await readStart(page, "desktop-photo");
  } finally {
    await setPhoto(page, null);
  }
  return failures;
}

const forget = (page: Page) => page.evaluate((key) => sessionStorage.setItem(key, "yes"), FORGET_ONCE);

const lastLayers = (report: StartReport) => report.screens.findLast((screen) => screen.scene === "layers");

function checkLanding(report: StartReport): string[] {
  const failures: string[] = [];
  const last = lastLayers(report);
  if (report.runs.length !== 1) failures.push(`the animation started ${report.runs.length} times`);
  const quick =
    last !== undefined && report.runs[0] !== undefined && (last.goneAt ?? 0) - report.runs[0] < QUICK_START_MS;
  if (!last?.phases.includes("land") && !quick) failures.push("the layers did not land");
  const covered = report.screens.find(
    (screen) => screen.scene === "thinking" && (screen.goneAt ?? 0) > (last?.goneAt ?? 0),
  );
  if (covered) failures.push("the chat still loads after the layers land");
  for (const [name, miss] of Object.entries(last?.miss ?? {})) {
    if (miss > LARGEST_MISS_PX) failures.push(`the ${name} layer ends ${miss} px from its place`);
  }
  if (report.bareFrames > 0) failures.push(`${report.bareFrames} frames show no app and no loading screen`);
  return failures.map((failure) => `${report.name}: ${failure}`);
}

function checkStill(report: StartReport, scene: string): string[] {
  const failures: string[] = [];
  if (!report.screens.some((screen) => screen.scene === scene)) failures.push(`no ${scene} screen shows`);
  if (report.runs.length > 0) failures.push("the layers move");
  if (report.bareFrames > 0) failures.push(`${report.bareFrames} frames show no app and no loading screen`);
  return failures.map((failure) => `${report.name}: ${failure}`);
}

async function checkSurface(page: Page, surface: string, narrow: (check: () => Promise<void>) => Promise<void>) {
  const reports: StartReport[] = [];
  const failures: string[] = [];
  const landing = async (name: string) => {
    const report = await start(page, `${surface}-${name}`);
    reports.push(report);
    failures.push(...checkLanding(report));
    return report;
  };
  await page.emulateMedia({ colorScheme: "dark" });
  await forget(page);
  const generic = await landing("generic");
  const genericMarks = GENERIC_WINDOW.sheets.reduce((count, sheet) => count + sheet.marks.length, 0);
  if (lastLayers(generic)?.marks !== genericMarks) failures.push(`${surface}: the first start was not generic`);
  await remember(page);
  const blank = await countBlankPictures(page);
  const missing = await countMissingPictures(page);
  if (missing > 0) failures.push(`${surface}: ${missing} remembered agents have no picture`);
  if (blank > 0) failures.push(`${surface}: ${blank} remembered pictures are blank`);
  const remembered = await landing("remembered");
  if (!lastLayers(remembered)?.pictures) failures.push(`${surface}: the second start was not remembered`);
  await page.emulateMedia({ colorScheme: "light" });
  await landing("light");
  await narrow(async () => {
    await landing("narrow");
  });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const reduced = await start(page, `${surface}-reduced-motion`);
  reports.push(reduced);
  failures.push(...checkStill(reduced, "layers"));
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
  await page.evaluate((key) => localStorage.setItem(key, "off"), ANIMATION_SETTING);
  try {
    const off = await start(page, `${surface}-animation-off`);
    reports.push(off);
    failures.push(...checkStill(off, "quiet"));
  } finally {
    await page.evaluate((key) => localStorage.removeItem(key), ANIMATION_SETTING);
  }
  return { reports, failures };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 300));
  });
  return errors;
}

function host(): DevInstanceRecord {
  const instance = readDevInstanceRecords().find(
    (record) => record.service === "app" && resolve(record.projectRoot) === ROOT,
  );
  assert.ok(instance, "Start `bun run dev` in this worktree first.");
  return instance;
}

function accountServicePort(): number {
  const output = execFileSync("bun", ["scripts/dev-stack.ts", "status"], { cwd: ROOT, encoding: "utf8" });
  const status: { stacks: { projectRoot: string; ports: { name: string; port: number }[] }[] } = JSON.parse(
    output.slice(output.indexOf("{")),
  );
  const found = status.stacks
    .filter((stack) => resolve(stack.projectRoot) === ROOT)
    .flatMap((stack) => stack.ports)
    .find((entry) => entry.name === "api");
  assert.ok(found, "This worktree's stack has no account service.");
  return found.port;
}

async function checkDesktop(instance: DevInstanceRecord) {
  const session = await connectToDevApp(instance.remoteDebuggingPort, logger, {
    expectedRendererPort: instance.rendererPort,
    ownerPid: instance.pid,
  });
  const { page } = session;
  const errors = watchErrors(page);
  try {
    await page.addInitScript(forgetOnce, { request: FORGET_ONCE, saved: SAVED_WINDOW });
    await page.addInitScript(recordStart);
    const result = await checkSurface(page, "desktop", (check) => withNarrowDevWindow(page, check));
    result.failures.push(...(await checkPhoto(page)));
    return { ...result, errors };
  } finally {
    await session.close();
  }
}

async function checkWeb() {
  const browser = await chromium.launch({ channel: "chrome", headless: !process.argv.includes("--headed") });
  try {
    const session = argument("session");
    const context = await browser.newContext({
      viewport: WIDE,
      colorScheme: "dark",
      ...(session ? { storageState: resolve(ROOT, session) } : {}),
    });
    await context.addInitScript(forgetOnce, { request: FORGET_ONCE, saved: SAVED_WINDOW });
    await context.addInitScript(recordStart);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(WAIT_MS);
    const errors = watchErrors(page);
    const address = `http://localhost:${accountServicePort()}`;
    await (session ? page.goto(`${address}/app`) : signInDevHost(page, address, OUT));
    await page.locator(".app-window .sidebar .agent-row").first().waitFor({ timeout: WAIT_MS });
    const result = await checkSurface(page, "web", async (check) => {
      await page.setViewportSize(NARROW);
      await check();
      await page.setViewportSize(WIDE);
    });
    return { ...result, errors };
  } finally {
    await browser.close();
  }
}

const instance = host();
assertMutationAllowed({
  command: "start-splash reloads",
  allowMutations: process.argv.includes("--allow-mutations"),
  instanceNamed: true,
  target: instance.instanceId,
});
mkdirSync(OUT, { recursive: true });
const results = [];
if (surfaces.includes("desktop")) results.push(await checkDesktop(instance));
if (surfaces.includes("web")) results.push(await checkWeb());
const failures = results.flatMap((result) => result.failures);
writeFileSync(REPORT, `${JSON.stringify({ surfaces, failures, results }, null, 2)}\n`);
logger.info(`report: ${REPORT}`);
logger.info("console errors", JSON.stringify(results.flatMap((result) => result.errors)));
if (failures.length > 0) logger.error(failures.join("; "));
process.exit(failures.length > 0 ? 1 : 0);
