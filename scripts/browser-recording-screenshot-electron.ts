import assert from "node:assert/strict";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { redactText } from "@openbot/logging";
import { app, type BrowserWindow, nativeImage, type WebContents, webContents } from "electron";
import { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  argument,
  destroyFixture,
  fixturePaths,
  fixtureProgress,
  hiddenFixtureWindow,
  launchFixture,
  listenOnLoopback,
  writeFixtureReport,
} from "./browser-electron-fixture";

if (process.platform === "linux") {
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.commandLine.appendSwitch("use-gl", "angle");
  app.commandLine.appendSwitch("use-angle", "swiftshader");
  app.commandLine.appendSwitch("enable-unsafe-swiftshader");
  app.commandLine.appendSwitch("force-device-scale-factor", "1");
}

const { fixtureRoot, reportPath } = fixturePaths();
const outputDirectory = dirname(reportPath);
const runId = argument("run-id");
const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);
const observed: { gpuCompositing?: string; scenarios: ScenarioObservation[] } = { scenarios: [] };

const quarterPage = `<!doctype html><html><head><style>
html,body{margin:0;overflow:hidden}
div{position:fixed;width:50vw;height:50vh}
#box{left:60vw;top:60vh;width:20vw;height:20vh;background:#f0f}
</style></head><body>
<div style="left:0;top:0;background:#f00"></div><div style="left:50vw;top:0;background:#0f0"></div>
<div style="left:0;top:50vh;background:#00f"></div><div style="left:50vw;top:50vh;background:#ff0"></div>
<div id="box"></div></body></html>`;
let servedVideo: Buffer | undefined;
const pageServer = createServer((request, response) => {
  if (request.url === "/recording.webm" && servedVideo) {
    response.setHeader("content-type", "video/webm");
    response.end(servedVideo);
    return;
  }
  if (request.url === "/video") {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end('<!doctype html><video src="/recording.webm" preload="metadata"></video>');
    return;
  }
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(quarterPage);
});

interface Shot {
  size: Electron.Size;
  corners: string[];
  element: string;
  elementSize: Electron.Size;
}

interface ScenarioObservation {
  name: string;
  before: Shot;
  during: Shot;
  after: Shot;
  video: Electron.Size;
}

interface ToolArguments {
  tabId: string;
  preset?: "custom";
  width?: number;
  height?: number;
  deviceScaleFactor?: number;
}

interface Scenario {
  name: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  zoom?: number;
}

const scenarios: Scenario[] = [
  { name: "phone-scale-2", width: 390, height: 844, deviceScaleFactor: 2 },
  { name: "phone-scale-3", width: 390, height: 844, deviceScaleFactor: 3 },
  { name: "phone-scale-2-zoom", width: 390, height: 844, deviceScaleFactor: 2, zoom: 1.5 },
  { name: "desktop-scale-1", width: 1440, height: 900, deviceScaleFactor: 1 },
];

let browser: BrowserHost | undefined;
let window: BrowserWindow | undefined;
let toolCall = 0;
let recordingSince = 0;

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const port = await listenOnLoopback(pageServer);
    const origin = `http://127.0.0.1:${port}`;
    await app.whenReady();
    phase("electron-ready");
    window = hiddenFixtureWindow(1280, 900);
    browser = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"));
    const host = browser;
    observed.gpuCompositing = app.getGPUFeatureStatus().gpu_compositing;
    for (const scenario of scenarios) {
      phase(scenario.name);
      observed.scenarios.push(await runScenario(host, origin, scenario));
      recordCases(`${scenario.name}-whole-page-during-recording`);
    }
    await writeFixtureReport(reportPath, {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      platform: process.platform,
      cases,
      observed,
      scope:
        "Owned native process and temporary profile. A loopback page with four colored quarters and a marked box. BrowserHost agent tools set_environment, recording_start, recording_stop and screenshot, full page and element target, before, during and after a tab recording. On Linux it draws with SwiftShader GPU compositing on a scale-1 screen. No network and no provider calls.",
    });
  } catch (error) {
    await writeFixtureReport(reportPath, {
      status: "failed",
      runId,
      sourceSha: argument("source-sha"),
      phase: currentPhase(),
      cases,
      observed,
      reason: redactText(String(error)),
    });
    process.exitCode = 1;
  } finally {
    phase("native-cleanup");
    await destroyFixture(browser, window);
    await new Promise<void>((resolve) => pageServer.close(() => resolve()));
    app.exit(Number(process.exitCode ?? 0));
  }
}

async function runScenario(host: BrowserHost, origin: string, scenario: Scenario): Promise<ScenarioObservation> {
  const tab = await runCauseEffect(host.open(`${origin}/`, "recording-thread"));
  await runCauseEffect(host.setVisible({ visible: true, bounds: { x: 0, y: 0, width: 600, height: 700 } }));
  await expectTool(host, "set_environment", {
    tabId: tab.id,
    preset: "custom",
    width: scenario.width,
    height: scenario.height,
    deviceScaleFactor: scenario.deviceScaleFactor,
  });
  tabContents(origin).setZoomFactor(scenario.zoom ?? 1);
  const before = await captureBoth(host, tab.id, scenario.name, "before");
  recordingSince = Date.now();
  await expectTool(host, "recording_start", { tabId: tab.id });
  await waitForRecordedVideo(join(fixtureRoot, "downloads"));
  const during = await captureBoth(host, tab.id, scenario.name, "during");
  const stopped = await expectTool(host, "recording_stop", { tabId: tab.id });
  const after = await captureBoth(host, tab.id, scenario.name, "after");
  const videoPath = /"path":"([^"]+\.webm)"/u.exec(stopped)?.[1];
  assert(videoPath, `${scenario.name}: recording_stop gave no video path: ${stopped.slice(0, 200)}`);
  const video = await videoSize(origin, videoPath);
  const expectedVideo = {
    width: Math.round(scenario.width * scenario.deviceScaleFactor),
    height: Math.round(scenario.height * scenario.deviceScaleFactor),
  };
  for (const [label, shot] of Object.entries({ before, during, after })) {
    assert.deepEqual(
      shot.corners,
      ["red", "green", "blue", "yellow"],
      `${scenario.name}: the ${label} screenshot does not show the whole page: ${JSON.stringify(shot)}`,
    );
    assert.equal(shot.element, "magenta", `${scenario.name}: the ${label} element screenshot misses the box.`);
    assert(sameSize(shot.elementSize, before.elementSize), `${scenario.name}: the ${label} element size changed.`);
    assert(sameSize(shot.size, before.size), `${scenario.name}: the ${label} screenshot size changed.`);
  }
  assert.deepEqual(video, expectedVideo, `${scenario.name}: the video size changed.`);
  await runCauseEffect(host.close(tab.id));
  return { name: scenario.name, before, during, after, video };
}

async function expectTool(host: BrowserHost, tool: string, args: ToolArguments): Promise<string> {
  toolCall += 1;
  const result = await runCauseEffect(
    host.handleDynamicTool({
      threadId: "recording-thread",
      turnId: `recording-turn-${toolCall}`,
      callId: `recording-call-${toolCall}`,
      ownerAgentId: "recording-agent",
      namespace: "openbot_browser",
      tool,
      arguments: args,
    }),
  );
  const text = result.contentItems.find((item) => item.type === "inputText");
  const message = text?.type === "inputText" ? text.text : "";
  assert(result.success, `${tool} failed: ${message.slice(0, 300)}`);
  return message;
}

async function waitForRecordedVideo(downloads: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const names = await readdir(downloads).catch(() => []);
    const sizes = await Promise.all(
      names
        .filter((name) => name.endsWith(".webm"))
        .map((name) => stat(join(downloads, name)).then((file) => (file.mtimeMs >= recordingSince ? file.size : 0))),
    );
    if (sizes.some((size) => size > 0)) return;
    assert(Date.now() < deadline, "The recording saved no video data.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function tabContents(origin: string): WebContents {
  const pages = webContents
    .getAllWebContents()
    .filter((candidate) => !candidate.isDestroyed() && candidate.getURL() === `${origin}/`);
  const newest = pages.reduce<WebContents | undefined>(
    (latest, candidate) => (latest === undefined || candidate.id > latest.id ? candidate : latest),
    undefined,
  );
  assert(newest, "The page of the tab is missing.");
  return newest;
}

async function captureBoth(host: BrowserHost, tabId: string, scenario: string, label: string): Promise<Shot> {
  const full = nativeImage.createFromDataURL(await runCauseEffect(host.screenshot(tabId)));
  const box = nativeImage.createFromDataURL(
    await runCauseEffect(host.screenshot(tabId, { kind: "css", selector: "#box" })),
  );
  await writeFile(join(outputDirectory, `${scenario}-${label}.png`), full.toPNG());
  const size = full.getSize();
  const bitmap = full.toBitmap();
  const elementSize = box.getSize();
  return {
    size,
    corners: [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.1, 0.9],
      [0.9, 0.9],
    ].map(([x = 0, y = 0]) => colorAt(bitmap, size.width, size.width * x, size.height * y)),
    element: colorAt(box.toBitmap(), elementSize.width, elementSize.width / 2, elementSize.height / 2),
    elementSize,
  };
}

function sameSize(size: Electron.Size, reference: Electron.Size): boolean {
  return Math.abs(size.width - reference.width) <= 1 && Math.abs(size.height - reference.height) <= 1;
}

function colorAt(bitmap: Buffer, width: number, x: number, y: number): string {
  const index = (Math.floor(y) * width + Math.floor(x)) * 4;
  const blue = bitmap[index] ?? 0;
  const green = bitmap[index + 1] ?? 0;
  const red = bitmap[index + 2] ?? 0;
  if (red > 128 && green > 128) return "yellow";
  if (red > 128 && blue > 128) return "magenta";
  if (red > 128) return "red";
  if (green > 128) return "green";
  if (blue > 128) return "blue";
  return `rgb(${red},${green},${blue})`;
}

async function videoSize(origin: string, path: string): Promise<Electron.Size> {
  servedVideo = await readFile(path);
  const viewer = hiddenFixtureWindow(320, 240);
  try {
    await viewer.loadURL(`${origin}/video`);
    const size = String(
      await viewer.webContents.executeJavaScript(
        `new Promise((resolve, reject) => {
          const video = document.querySelector("video");
          if (!video) return reject(new Error("The video could not load."));
          const read = () => resolve(video.videoWidth + "x" + video.videoHeight);
          if (video.readyState >= 1) read();
          else video.addEventListener("loadedmetadata", read, { once: true });
        })`,
        true,
      ),
    );
    const match = /^(\d+)x(\d+)$/u.exec(size);
    assert(match, `The video has no size: ${size}`);
    return { width: Number(match[1]), height: Number(match[2]) };
  } finally {
    viewer.destroy();
  }
}
