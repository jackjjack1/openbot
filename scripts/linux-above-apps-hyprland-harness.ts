import assert from "node:assert/strict";
import { appendFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { translateFor } from "@openbot/i18n";
import { Effect } from "effect";
import { app, screen } from "electron";
import { watchHyprlandWorkAreas } from "../src/main/linux-hyprland-overlay";
import {
  keepAboveAppsXWayland,
  restartOnXWaylandForAboveApps,
  takeXWaylandRestartMarker,
} from "../src/main/linux-wayland-output";
import {
  createAgentDockWindow,
  createDynamicIslandWindow,
  createScreenAskWindow,
  createSelectionSpeechWindow,
} from "../src/main/main-window";
import { readX11Titles } from "./linux-x11-title-reader";

const reportFile = process.env.OPENBOT_E2E_REPORT ?? "";

function record(value: unknown): void {
  appendFileSync(reportFile, `${JSON.stringify(value)}\n`);
}

const restartedFor = takeXWaylandRestartMarker(process.env, process.argv);

async function checkRestart(): Promise<void> {
  if (restartedFor !== null) {
    const override = join(app.getPath("userData"), "above-apps-xwayland-over-launcher");
    rmSync(override, { force: true });
    await Effect.runPromise(keepAboveAppsXWayland(app.getPath("userData"), "dynamic-island"));
    record({
      overrideKept: existsSync(override),
      role: "child",
      pid: process.pid,
      reason: restartedFor,
      platform: app.commandLine.getSwitchValue("ozone-platform"),
      argv: process.argv.slice(2),
    });
    app.exit(0);
    return;
  }
  const restarted = await Effect.runPromise(restartOnXWaylandForAboveApps(process.env, app.getPath("userData")));
  record({ role: "parent", restarted, platform: app.commandLine.getSwitchValue("ozone-platform") });
  app.exit(0);
}

function watchWorkAreas(): void {
  const workAreas = watchHyprlandWorkAreas(process.env);
  if (!workAreas) return;
  const overlayScreen = workAreas.screen(screen);
  workAreas.onChange(() => {
    const { bounds, workArea } = overlayScreen.getPrimaryDisplay();
    process.stdout.write(`@@workarea ${JSON.stringify({ bounds, workArea })}\n`);
  });
}

async function showOverlay(): Promise<void> {
  await app.whenReady();
  const bounds = { x: 100, y: 100, width: 320, height: 240 };
  const translate = translateFor("en");
  const windows = [
    createDynamicIslandWindow(bounds, translate),
    createAgentDockWindow(bounds, translate),
    createScreenAskWindow(bounds, translate),
    createSelectionSpeechWindow(bounds, translate),
    createAgentDockWindow(bounds, translateFor("ar")),
    createAgentDockWindow(bounds, translateFor("he")),
  ] as const;
  assert.equal(new Set(windows.map((window) => window.getTitle())).size, windows.length);
  for (const window of windows) {
    const title = window.getTitle();
    await window.loadURL("data:text/html,<title>OpenBot</title>");
    window.showInactive();
    assert.equal(window.getTitle(), title);
  }
  const titles = readX11Titles(windows.map((window) => window.getNativeWindowHandle().readUInt32LE(0)));
  const { width, height } = windows[0].getBounds();
  windows[0].setSize(width + 80, height + 40);
  process.stdout.write(`@@shown ${JSON.stringify({ pid: process.pid, width, height, titles })}\n`);
  const input = createInterface({ input: process.stdin });
  input.on("line", (line) => {
    if (line === "watch") watchWorkAreas();
  });
  input.on("close", () => {
    for (const window of windows) window.destroy();
    app.exit(0);
  });
}

if (process.env.OPENBOT_E2E_SCENARIO === "restart") void checkRestart();
else void showOverlay();
