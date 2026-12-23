import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { createFormat, translateFor } from "@openbot/i18n";
import { Effect } from "effect";
import { app, BrowserWindow, ipcMain } from "electron";
import { createRendererForwarders } from "../src/main/renderer-forwarders";
import { type UpdateAdapter, type UpdateCheckOutcome, UpdateService } from "../src/main/update-service";
import { until } from "./desktop-probe";
import { configureProbeProfile } from "./electron-probe-profile";

const { argument, userDataPath } = configureProbeProfile();
const PAGE = `<!doctype html><body><script>
window.phases = [];
probe.onStatus((status) => { phases.push(status.phase); document.title = status.phase; });
probe.getStatus().then((status) => { document.title = status.phase; });
</script><img src="/held-picture"></body>`;

const PRELOAD = `const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("probe", {
  getStatus: () => ipcRenderer.invoke(${JSON.stringify(IPC_ENDPOINTS.update.getStatus.channel)}),
  onStatus: (listener) => {
    ipcRenderer.on(${JSON.stringify(IPC_ENDPOINTS.update.event.channel)}, (_event, status) => listener(status));
  },
});`;

const steps: string[] = [];
const windows: BrowserWindow[] = [];
const heldPictures: ServerResponse[] = [];
const heldChecks: ((outcome: UpdateCheckOutcome) => void)[] = [];

const adapter: UpdateAdapter = {
  allowPrerelease: false,
  autoDownload: false,
  autoInstallOnAppQuit: false,
  checkForUpdates: () => new Promise((resolve) => heldChecks.push(resolve)),
  downloadUpdate: async () => [],
  quitAndInstall: () => undefined,
  on: () => undefined,
};
const updater = new UpdateService(adapter, {
  currentVersion: "1.0.0",
  enabled: true,
  autoDownload: false,
  beforeInstall: async () => undefined,
});

const forwarders = createRendererForwarders({
  getMainWindow: () => windows[0] ?? null,
  getSecondaryWindows: () => windows.slice(1),
  chatWindowTarget: () => null,
  getAgentService: () => null,
  getHostService: () => null,
  getHostAnalytics: () => null,
  getRemoteServerManager: () => null,
  showMainWindow: () => undefined,
  getTranslate: () => translateFor("en"),
  getFormat: () => createFormat("en"),
  desktopNotificationsEnabled: () => false,
  notificationPreviewEnabled: () => false,
  ownAgentNotificationLevels: () => new Map(),
  ownNotificationRules: () => null,
});
updater.on("status", forwarders.forwardUpdateStatus);

const everyTitleIs = (phase: string) => windows.every((window) => window.webContents.getTitle() === phase);
const readPhases = (window: BrowserWindow) => window.webContents.executeJavaScript("phases");

function finishCheck(): void {
  const finish = heldChecks.shift();
  assert.ok(finish, "a check runs");
  finish({ isUpdateAvailable: false, updateInfo: { version: "1.0.0" } });
}

async function verify(): Promise<void> {
  const server = createServer((request, response) => {
    if (request.url === "/held-picture") {
      heldPictures.push(response);
      return;
    }
    response.setHeader("content-type", "text/html");
    response.end(request.url === "/" ? PAGE : "<!doctype html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const preload = join(userDataPath, "preload.cjs");
  writeFileSync(preload, PRELOAD);
  ipcMain.handle(IPC_ENDPOINTS.update.getStatus.channel, () => updater.getStatus());

  const lostCheck = Effect.runPromise(updater.checkForUpdates());
  for (let index = 0; index < 2; index += 1) {
    const window = new BrowserWindow({ show: false, webPreferences: { preload } });
    windows.push(window);
    void window.loadURL(`http://127.0.0.1:${address.port}/`);
  }
  await until(() => everyTitleIs("checking") && heldPictures.length === 2, "both windows show the running check");
  finishCheck();
  await lostCheck;
  assert.equal(updater.getStatus().phase, "up-to-date");
  assert.ok(windows.every((window) => window.webContents.isLoadingMainFrame()));
  assert.ok(everyTitleIs("checking"), "a window that loads does not get the event");
  for (const picture of heldPictures.splice(0)) picture.end();
  await until(() => everyTitleIs("up-to-date"), "both windows show the finished check after the load", 5_000);
  steps.push("The main window and a chat window show a check that finished while they loaded.");

  for (const window of windows) {
    assert.deepEqual(await readPhases(window), ["up-to-date"]);
    const stopped = new Promise<void>((resolve) => window.webContents.once("did-stop-loading", resolve));
    await window.webContents.executeJavaScript(
      "document.body.append(Object.assign(document.createElement('iframe'), { src: '/embedded' })); 0",
    );
    await stopped;
    assert.deepEqual(await readPhases(window), ["up-to-date"]);
  }
  steps.push("An embedded page that loads later sends no status again.");

  const nextCheck = Effect.runPromise(updater.checkForUpdates());
  await until(() => everyTitleIs("checking"), "both windows show the next check");
  finishCheck();
  await nextCheck;
  await until(() => everyTitleIs("up-to-date"), "both windows show the next result");
  for (const window of windows) assert.deepEqual(await readPhases(window), ["up-to-date", "checking", "up-to-date"]);
  steps.push("A check in a loaded window sends each status once.");
  server.closeAllConnections();
  server.close();
}

void app.whenReady().then(async () => {
  let error: string | undefined;
  try {
    await verify();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  await Effect.runPromise(updater.stop());
  writeFileSync(argument("ready-file"), JSON.stringify({ steps, error }));
  app.quit();
});
