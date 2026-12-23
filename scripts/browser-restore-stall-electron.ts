import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { redactText } from "@openbot/logging";
import { app, BrowserWindow, webContents } from "electron";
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

const STEP_DEADLINE_MS = 100_000;
const CLEANUP_WAIT_MS = 10_000;

const { fixtureRoot, reportPath } = fixturePaths();
const runId = argument("run-id");
const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);
const statePath = join(fixtureRoot, "tabs.json");

let savedPageStalls = false;
const stalledResponses: ServerResponse[] = [];
const stallListeners = new Set<() => void>();
const server = createServer((request, response) => {
  if (request.url === "/saved" && savedPageStalls) {
    stalledResponses.push(response);
    for (const listener of stallListeners) listener();
    return;
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<!doctype html><meta charset="utf-8"><title>${request.url}</title><p>${request.url}</p>`);
});

let browser: BrowserHost | undefined;

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const port = await listenOnLoopback(server);
    const page = (name: string) => `http://127.0.0.1:${port}/${name}`;
    await app.whenReady();

    phase("save-tab");
    const first = new BrowserHost(hiddenFixtureWindow(), join(fixtureRoot, "downloads"), statePath);
    browser = first;
    const tab = await runCauseEffect(first.open(page("saved"), "thread-a", "agent-a"));
    await runCauseEffect(first.destroy());
    browser = undefined;

    phase("restore-stalled-page");
    savedPageStalls = true;
    const second = new BrowserHost(hiddenFixtureWindow(), join(fixtureRoot, "downloads"), statePath);
    browser = second;
    await runCauseEffect(second.restore());
    assert(
      second.listTabs().some((candidate) => candidate.id === tab.id),
      "The saved tab did not come back after the restart.",
    );

    await runCauseEffect(second.activate(tab.id));
    const restoreStarted = Date.now();
    await withinDeadline(
      restoreGaveUp(second, tab.id),
      "The tab kept loading the stalled saved page after the restart.",
    );
    const restoreMs = Date.now() - restoreStarted;
    recordCases("restore-requested-stalled-saved-page", "timed-out-restore-stops-saved-page-load");

    await withinDeadline(
      runCauseEffect(second.snapshot(tab.id)),
      "A snapshot waited behind the stalled restore of the saved page.",
    );
    recordCases("snapshot-runs-after-timed-out-restore");

    const started = Date.now();
    await withinDeadline(
      runCauseEffect(second.loadUrl(tab.id, page("after"))),
      "The agent load waited behind the stalled restore of the saved page.",
    );
    const loaded = webContents.getAllWebContents().some((contents) => contents.getURL() === page("after"));
    assert(loaded, "The tab did not show the page that the agent loaded.");
    recordCases("agent-load-runs-after-stalled-restore");

    await writeFixtureReport(reportPath, {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      restoreMs,
      agentLoadMs: Date.now() - started,
      cases,
      scope:
        "Owned hidden native process, temporary profile, and a loopback page that stops answering after the restart. BrowserHost restart from the saved tab file, then an agent load on the restored tab. No provider calls, no agent service, no Team API transport.",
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
    for (const response of stalledResponses) response.destroy();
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

function restoreGaveUp(host: BrowserHost, tabId: string): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      const loading = host.listTabs().find((candidate) => candidate.id === tabId)?.loading;
      if (stalledResponses.length === 0 || loading !== false) return;
      stopListening();
      stallListeners.delete(check);
      resolve();
    };
    const stopListening = host.onChanged(check);
    stallListeners.add(check);
    check();
  });
}

async function withinDeadline<T>(work: Promise<T>, message: string): Promise<T> {
  let deadline: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    deadline = setTimeout(() => reject(new Error(message)), STEP_DEADLINE_MS);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(deadline);
  }
}
