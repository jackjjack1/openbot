import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { chromium, type Page } from "playwright-core";
import { build, type Plugin, preview } from "vite";
import { lazyLanguageCatalogs } from "../packages/i18n/src/vite-plugin";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".openbot-build/server-version-notice-e2e");
const RENDERER = resolve(ROOT, "src/renderer");
const SITE = resolve(OUT, "site");
const RIG_MODULE = "virtual:server-version-notice-rig";
const START_MS = 30_000;
const NOTICE_MS = 15_000;
const SERVER = "rig-server";
const MARKER = "rig-marker";
const STORAGE_KEY = "openbot:server-version-notices:v1";
const english = translateFor("en");
const browserExecutable = process.argv.find((argument) => argument.startsWith("--browser="))?.slice(10);

declare global {
  interface Window {
    blockedNoticeStorage?: number;
    versionRig: {
      emit: (servers: ServerSummary[]) => void;
      base: ServerSummary[];
      holdBrowserPage: () => void;
      releaseBrowserPage: () => void;
    };
  }
}

const BLOCK_NOTICE_STORAGE = `
for (const method of ["getItem", "setItem"]) {
  const original = Storage.prototype[method];
  Storage.prototype[method] = function (key, ...rest) {
    if (this === window.localStorage && key === "${STORAGE_KEY}") {
      window.blockedNoticeStorage = (window.blockedNoticeStorage ?? 0) + 1;
      throw new Error("blocked");
    }
    return original.call(this, key, ...rest);
  };
}
`;

const rigModule = `
import { createComponent, render } from "@solidjs/web";
import "./src/styles.css";
import { App } from "./src/App.tsx";
import { createRemoteChatContent, RemoteChatContentProvider } from "./src/features/servers/remote-chat-content.tsx";
import { WindowBackdropBubbles } from "./src/features/window/backdrop-bubbles.tsx";
import { holdNativeBrowserPage } from "./src/native-browser-page.ts";
import { createMockOpenBot } from "./src/preview/mock-openbot.ts";
const mock = createMockOpenBot();
const base = (await mock.api.servers.list()).filter((server) => server.kind === "local");
let current = JSON.parse(sessionStorage.getItem("rig-servers") ?? "null") ?? base;
const listeners = new Set();
mock.api.servers.list = async () => structuredClone(current);
mock.api.servers.onEvent = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
window.openbot = mock.api;
window.versionRig = {
  base,
  holdBrowserPage: () => {
    window.versionRig.releaseBrowserPage = holdNativeBrowserPage();
  },
  releaseBrowserPage: () => undefined,
  emit: (servers) => {
    current = structuredClone(servers);
    for (const listener of listeners) listener(structuredClone(servers));
  },
};
const chatWindow = new URLSearchParams(location.search).has("chat")
  ? { serverId: "local", agentId: (await mock.api.agent.listAgents())[0].id }
  : null;
const content = createRemoteChatContent(mock.api.hostAdmin);
render(
  () =>
    createComponent(RemoteChatContentProvider, {
      value: content,
      get children() {
        return createComponent(WindowBackdropBubbles, {
          get children() {
            return createComponent(App, { chatWindow });
          },
        });
      },
    }),
  document.getElementById("root"),
);
`;

function rigEntry(): Plugin {
  return {
    name: "server-version-notice-rig",
    resolveId: (id) => (id === RIG_MODULE ? resolve(RENDERER, "server-version-notice-rig.js") : undefined),
    load: (id) => (id.endsWith("/server-version-notice-rig.js") ? rigModule : undefined),
    generateBundle(_options, bundle) {
      const styles = Object.keys(bundle)
        .filter((name) => name.endsWith(".css"))
        .map((name) => `<link rel="stylesheet" href="/${name}">`)
        .join("");
      this.emitFile({
        type: "asset",
        fileName: "index.html",
        source: `<!doctype html><html lang="en"><head>${styles}</head><body><div id="root"></div><script type="module" src="/rig.js"></script></body></html>`,
      });
    },
  };
}

interface Connection {
  id: string;
  name: string;
  state: ServerSummary["state"];
  sequence: number;
  app: string;
  host: string | null;
}

function summary(connection: Connection): ServerSummary {
  const protocol = { minimum: 1, maximum: 10 };
  return {
    id: connection.id,
    name: connection.name,
    kind: "remote",
    state: connection.state,
    apiUrl: null,
    active: false,
    role: "member",
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    remoteDesktopAvailable: false,
    logoUrl: null,
    issue: null,
    connectionSequence: connection.sequence,
    ...(connection.state === "online" && connection.host === null ? { capabilitiesPending: true as const } : {}),
    compatibility: {
      localAppVersion: connection.app,
      hostAppVersion: connection.host,
      localProtocol: protocol,
      hostProtocol: connection.host === null ? null : protocol,
      negotiatedProtocol: connection.host === null ? null : 2,
      capabilities: [],
    },
  };
}

const notice = (page: Page, name: string) =>
  page
    .locator("[data-sonner-toast]")
    .filter({ hasText: english("server.compatibility.versionMismatchTitle", { name }) });

const emit = (page: Page, connections: Connection[]) =>
  page.evaluate((servers) => {
    const list = [...window.versionRig.base, ...servers];
    sessionStorage.setItem("rig-servers", JSON.stringify(list));
    window.versionRig.emit(list);
  }, connections.map(summary));

let markers = 0;

const startScreen = (page: Page) => page.locator("main[role='status']").filter({ hasText: english("app.loading") });

const waitForStart = (page: Page) =>
  page.waitForFunction(
    () =>
      "versionRig" in window &&
      (document.getElementById("root")?.childElementCount ?? 0) > 0 &&
      !document.querySelector("main[role='status']"),
    undefined,
    { timeout: START_MS },
  );

async function connectDuringStart(): Promise<void> {
  const page = await openApp({ duringStart: true });
  await emit(page, [{ id: SERVER, name: "Team server", state: "online", sequence: 1, app: "0.92.0", host: "0.94.0" }]);
  report.steps.duringStartScreen = await notice(page, "Team server").count();
  report.steps.startScreenShown = Number(await startScreen(page).isVisible());
  await notice(page, "Team server").waitFor({ timeout: START_MS });
  report.steps.afterStartScreen = await notice(page, "Team server").count();
  report.steps.startScreenGone = Number(!(await startScreen(page).isVisible()));
  await page.screenshot({ path: resolve(OUT, "notice.png") });
}

async function connect(page: Page, sequence: number, app: string, host: string): Promise<number> {
  markers += 1;
  const server = { id: SERVER, name: "Team server", app };
  const marker = { id: MARKER, name: `Marker ${markers}`, app, sequence, host: `0.1.${markers}` };
  await emit(page, [
    { ...server, state: "offline", sequence: sequence - 1, host: null },
    { ...marker, state: "offline", sequence: sequence - 1, host: null },
  ]);
  await emit(page, [
    { ...server, state: "online", sequence, host: null },
    { ...marker, state: "online", host: null },
  ]);
  await emit(page, [
    { ...server, state: "online", sequence, host },
    { ...marker, state: "online" },
  ]);
  await notice(page, marker.name).waitFor({ timeout: NOTICE_MS });
  return notice(page, server.name).count();
}

async function clearNotices(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const button of document.querySelectorAll<HTMLElement>("[data-sonner-toast] [data-close-button]"))
      button.click();
  });
  await page.waitForFunction(() => !document.querySelector("[data-sonner-toast]"), undefined, { timeout: NOTICE_MS });
}

const report: { steps: Record<string, number | string>; pageErrors: string[]; passed: boolean } = {
  steps: {},
  pageErrors: [],
  passed: false,
};

mkdirSync(OUT, { recursive: true });
await build({
  configFile: false,
  root: RENDERER,
  logLevel: "error",
  define: { __OPENBOT_PERF_PROBES__: "false" },
  plugins: [
    solidPlugin({ performanceTracks: false }),
    tailwindcss({ optimize: false }),
    lazyLanguageCatalogs(),
    rigEntry(),
  ],
  resolve: { dedupe: ["solid-js", "@solidjs/web"] },
  build: {
    outDir: SITE,
    emptyOutDir: true,
    minify: false,
    reportCompressedSize: false,
    rollupOptions: { input: { rig: RIG_MODULE }, output: { entryFileNames: "[name].js" } },
  },
});
const site = await preview({
  configFile: false,
  root: RENDERER,
  logLevel: "error",
  build: { outDir: SITE },
  preview: { port: 0, host: "127.0.0.1" },
});
const address = site.httpServer.address();
assert.ok(address && typeof address === "object", "The preview server has no port.");
const url = `http://127.0.0.1:${address.port}/`;
const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);

async function openApp({ blockStorage = false, search = "", duringStart = false } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1200, height: 820 } });
  if (blockStorage) await context.addInitScript({ content: BLOCK_NOTICE_STORAGE });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  await page.goto(url + search, { timeout: START_MS });
  await page.waitForFunction(() => "versionRig" in window, undefined, { timeout: START_MS });
  if (duringStart) await startScreen(page).waitFor({ timeout: START_MS });
  else await waitForStart(page);
  return page;
}

async function savedNotice(page: Page): Promise<void> {
  report.steps.firstConnection = await connect(page, 1, "0.92.0", "0.94.0");
  report.steps.text = (await notice(page, "Team server").allTextContents()).join("\n");
  await clearNotices(page);
  report.steps.reconnect = await connect(page, 2, "0.92.0", "0.94.0");
  await clearNotices(page);
  await page.reload();
  await waitForStart(page);
  report.steps.restart = await connect(page, 1, "0.92.0", "0.94.0");
  await clearNotices(page);
  report.steps.newServerVersion = await connect(page, 2, "0.92.0", "0.95.0");
  await clearNotices(page);
  report.steps.sameVersion = await connect(page, 3, "0.95.0", "0.95.0");
  await clearNotices(page);
  report.steps.olderServer = await connect(page, 4, "0.96.0", "0.95.0");
}

async function blockedStorage(): Promise<void> {
  const page = await openApp({ blockStorage: true });
  report.steps.blockedStorageFirst = await connect(page, 1, "0.92.0", "0.94.0");
  await clearNotices(page);
  report.steps.blockedStorageReconnect = await connect(page, 2, "0.92.0", "0.94.0");
  report.steps.blockedStorageCalls = await page.evaluate(() => window.blockedNoticeStorage ?? 0);
}

async function connectBehindBrowserPage(): Promise<void> {
  const page = await openApp();
  await page.evaluate(() => window.versionRig.holdBrowserPage());
  await emit(page, [{ id: SERVER, name: "Team server", state: "online", sequence: 1, app: "0.92.0", host: "0.94.0" }]);
  report.steps.behindBrowserPage = await notice(page, "Team server").count();
  report.steps.behindBrowserPageSaved = await page.evaluate(
    (key) => Number(localStorage.getItem(key) !== null),
    STORAGE_KEY,
  );
  await page.evaluate(() => window.versionRig.releaseBrowserPage());
  await notice(page, "Team server").waitFor({ timeout: NOTICE_MS });
  report.steps.afterBrowserPage = await notice(page, "Team server").count();
}

async function chatWindow(): Promise<void> {
  const page = await openApp({ search: "?chat" });
  await emit(page, [{ id: SERVER, name: "Team server", state: "online", sequence: 1, app: "0.92.0", host: "0.94.0" }]);
  report.steps.chatWindow = await notice(page, "Team server").count();
  report.steps.chatWindowSaved = await page.evaluate((key) => Number(localStorage.getItem(key) !== null), STORAGE_KEY);
}

try {
  const page = await openApp();
  await Promise.all([
    savedNotice(page),
    blockedStorage(),
    chatWindow(),
    connectDuringStart(),
    connectBehindBrowserPage(),
  ]);

  assert.equal(report.steps.firstConnection, 1, "A normal connection showed no version notice.");
  assert.ok(String(report.steps.text).includes("Update this OpenBot app"), "The notice names the wrong side.");
  assert.equal(report.steps.startScreenShown, 1, "The start screen was gone before the server connected.");
  assert.equal(report.steps.duringStartScreen, 0, "The notice showed behind the start screen.");
  assert.equal(report.steps.afterStartScreen, 1, "The notice did not show after the start screen.");
  assert.equal(report.steps.startScreenGone, 1, "The start screen still covered the notice.");
  assert.equal(report.steps.behindBrowserPage, 0, "The notice showed behind a browser page.");
  assert.equal(report.steps.behindBrowserPageSaved, 0, "A browser page used up the notice.");
  assert.equal(report.steps.afterBrowserPage, 1, "The notice did not show after the browser page closed.");
  assert.equal(report.steps.reconnect, 0, "A reconnect repeated the notice.");
  assert.equal(report.steps.restart, 0, "A restart repeated the notice.");
  assert.equal(report.steps.newServerVersion, 1, "A new server version showed no notice.");
  assert.equal(report.steps.sameVersion, 0, "Equal versions showed a notice.");
  assert.equal(report.steps.olderServer, 1, "An older server showed no notice.");
  assert.equal(report.steps.blockedStorageFirst, 1, "Blocked storage hid the notice.");
  assert.equal(report.steps.blockedStorageReconnect, 0, "Blocked storage repeated the notice.");
  assert.ok(Number(report.steps.blockedStorageCalls) > 0, "The storage was not blocked.");
  assert.equal(report.steps.chatWindowSaved, 0, "A chat window used up the notice of the main window.");
  assert.equal(report.steps.chatWindow, 0, "A chat window showed the notice of the main window.");
  assert.deepEqual(report.pageErrors, []);
  report.passed = true;
} finally {
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
  await site.close();
}
