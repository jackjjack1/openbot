import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { redactText } from "@openbot/logging";
import { app, BrowserWindow, type WebContents, webContents } from "electron";
import { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  argument,
  fixturePaths,
  fixtureProgress,
  hiddenFixtureWindow,
  launchFixture,
  listenOnLoopback,
  writeFixtureReport,
} from "./browser-electron-fixture";

const LONGEST_STALL_MS = 1_000;
const TICK_MS = 20;
const CLEANUP_WAIT_MS = 5_000;
const LEAVE_DEADLINE_MS = 30_000;

const { fixtureRoot, reportPath } = fixturePaths();
const runId = argument("run-id");
const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);

const ENDLESS_SCRIPT = `setTimeout(() => {
  const request = new XMLHttpRequest();
  request.open("GET", "/looping", false);
  request.send();
  for (;;);
}, 0); true`;

const looping = Promise.withResolvers<void>();
const server = createServer((request, response) => {
  if (request.url === "/looping") looping.resolve();
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<!doctype html><meta charset="utf-8"><title>${request.url}</title><p>${request.url}</p>`);
});

let browser: BrowserHost | undefined;

void launchFixture(fixtureRoot, main);

function pageContents(url: string): WebContents {
  const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url);
  assert(contents, `No tab shows ${url}.`);
  return contents;
}

function watchMainLoop() {
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last - TICK_MS);
    last = now;
  }, TICK_MS);
  return () => {
    clearInterval(timer);
    return Math.max(longest, performance.now() - last - TICK_MS);
  };
}

async function withinDeadline(work: Promise<void>, message: () => string): Promise<void> {
  let deadline: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    deadline = setTimeout(() => reject(new Error(message())), LEAVE_DEADLINE_MS);
  });
  try {
    await Promise.race([work, expired]);
  } finally {
    clearTimeout(deadline);
  }
}

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const port = await listenOnLoopback(server);
    const page = (name: string) => `http://127.0.0.1:${port}/${name}`;
    await app.whenReady();
    const host = new BrowserHost(hiddenFixtureWindow(), join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"));
    browser = host;

    phase("silence-page");
    const tab = await runCauseEffect(host.open(page("silent"), "thread-a", "agent-a"));
    const contents = pageContents(page("silent"));
    const silentProcess = contents.getOSProcessId();
    let exitReason = "";
    contents.once("render-process-gone", (_event, details) => {
      exitReason = details.reason;
    });
    contents.executeJavaScript(ENDLESS_SCRIPT).catch(() => undefined);
    await withinDeadline(looping.promise, () => "The endless script did not start.");

    phase("leave-silent-page");
    const stopWatch = watchMainLoop();
    const started = performance.now();
    await withinDeadline(
      runCauseEffect(host.loadUrl(tab.id, page("after"))),
      () => `The load did not end. Exit reason: "${exitReason}". Page: ${contents.getURL()}`,
    );
    const leaveMs = performance.now() - started;
    const longestStallMs = stopWatch();
    const next = pageContents(page("after"));
    assert.notEqual(next.getOSProcessId(), silentProcess, "The silent page process still runs the tab.");
    assert.notEqual(exitReason, "", "The silent page process did not end.");
    recordCases("load-replaces-silent-page-process");

    assert(longestStallMs < LONGEST_STALL_MS, `The main process stopped for ${Math.round(longestStallMs)} ms.`);
    recordCases("main-process-runs-while-silent-page-ends");

    phase("use-tab-again");
    const title = await next.executeJavaScript("document.title");
    assert.equal(title, "/after");
    await runCauseEffect(host.snapshot(tab.id));
    recordCases("tab-works-after-silent-page");

    await writeFixtureReport(reportPath, {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      platform: process.platform,
      exitReason,
      leaveMs,
      longestStallMs,
      cases,
      scope:
        "Owned hidden native process, temporary profile, and a loopback page with an endless script. BrowserHost loads another page in the same tab. No provider calls, no agent service, no Team API transport.",
    });
  } catch (error) {
    await writeFixtureReport(reportPath, {
      status: "failed",
      runId,
      sourceSha: argument("source-sha"),
      phase: currentPhase(),
      cases,
      reason: redactText(String(error)),
    });
    process.exitCode = 1;
  } finally {
    phase("native-cleanup");
    if (browser) {
      const destroyed = runCauseEffect(browser.destroy()).catch(() => undefined);
      await Promise.race([destroyed, new Promise((resolve) => setTimeout(resolve, CLEANUP_WAIT_MS))]);
    }
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    app.exit(Number(process.exitCode ?? 0));
  }
}
