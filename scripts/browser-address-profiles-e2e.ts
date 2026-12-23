import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BrowserTab, BrowserTabLabel } from "@openbot/contracts/ipc";
import solidPlugin from "@solidjs/vite-plugin";
import { chromium } from "playwright-core";
import { build } from "vite";
import type { AddressAction, AddressScene } from "../src/renderer/stories/browser-address-profiles-e2e-scene";

const projectRoot = path.resolve(import.meta.dirname, "..");
const outputDirectory = path.join(projectRoot, ".openbot-build/browser-address-profiles-e2e");
const browserExecutable = process.argv
  .find((argument) => argument.startsWith("--browser-executable="))
  ?.slice("--browser-executable=".length);

const PAGE_URL = "http://localhost/";
const PAGE_HTML = '<!doctype html><html><body></body><script type="module" src="/page.js"></script></html>';
const TEAMS = "https://teams.example.com/v2/";
const TYPED = "teams.example.com";
const HISTORY = [{ url: TEAMS, title: "Teams", visits: 3 }];

function tab(id: string, url: string, ownerAgentId: string): BrowserTab {
  return {
    id,
    url,
    title: url === TEAMS ? "Teams" : "Start",
    loading: false,
    ownerThreadId: `thread-${ownerAgentId}`,
    ownerAgentId,
  };
}

const named = (tabId: string, name: string): BrowserTabLabel => ({ tabId, name, hue: 215 });
const own = (tabId: string): BrowserTabLabel => ({ tabId, name: null, hue: null });

const teams = tab("teams", TEAMS, "agent-a");
const otherAgent = tab("current", "https://start.example.com/", "agent-b");
const sameAgent = tab("current", "https://start.example.com/", "agent-a");
const switchToTeams: AddressAction = { type: "switch", tabId: "teams" };
const openHere: AddressAction = { type: "open", url: TEAMS, tabId: "current" };

interface Case {
  name: string;
  current: BrowserTab | null;
  profiles: BrowserTabLabel[] | null;
  switchRows: number;
  enter: AddressAction;
}

const cases: Case[] = [
  {
    name: "another named profile",
    current: otherAgent,
    profiles: [named("teams", "Work A"), named("current", "Work B")],
    switchRows: 0,
    enter: openHere,
  },
  {
    name: "own profiles of two agents",
    current: otherAgent,
    profiles: [own("teams"), own("current")],
    switchRows: 0,
    enter: openHere,
  },
  {
    name: "own profile and named profile",
    current: otherAgent,
    profiles: [own("teams"), named("current", "Work B")],
    switchRows: 0,
    enter: openHere,
  },
  {
    name: "shared profile from a named profile",
    current: otherAgent,
    profiles: [named("current", "Work B")],
    switchRows: 0,
    enter: openHere,
  },
  {
    name: "named profile from the shared profile",
    current: otherAgent,
    profiles: [named("teams", "Work A")],
    switchRows: 0,
    enter: openHere,
  },
  {
    name: "no current tab with profiles in use",
    current: null,
    profiles: [named("teams", "Work A")],
    switchRows: 0,
    enter: { type: "open", url: TEAMS, tabId: undefined },
  },
  {
    name: "same named profile of two agents",
    current: otherAgent,
    profiles: [named("teams", "Work A"), named("current", "Work A")],
    switchRows: 1,
    enter: switchToTeams,
  },
  {
    name: "own profile of one agent",
    current: sameAgent,
    profiles: [own("teams"), own("current")],
    switchRows: 1,
    enter: switchToTeams,
  },
  { name: "shared profile only", current: otherAgent, profiles: [], switchRows: 1, enter: switchToTeams },
  { name: "host without profiles", current: otherAgent, profiles: null, switchRows: 1, enter: switchToTeams },
  {
    name: "no current tab, shared profile only",
    current: null,
    profiles: [],
    switchRows: 0,
    enter: { type: "open", url: TEAMS, tabId: undefined },
  },
];

async function bundlePage(directory: string): Promise<string> {
  await build({
    configFile: false,
    root: projectRoot,
    logLevel: "warn",
    plugins: [solidPlugin({ performanceTracks: false })],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { dedupe: ["solid-js", "@solidjs/web"] },
    build: {
      outDir: directory,
      emptyOutDir: false,
      minify: false,
      copyPublicDir: false,
      reportCompressedSize: false,
      lib: {
        entry: path.join(projectRoot, "src/renderer/stories/browser-address-profiles-e2e-page.tsx"),
        formats: ["es"],
        fileName: () => "page.js",
      },
    },
  });
  return readFile(path.join(directory, "page.js"), "utf8");
}

const workspace = await mkdtemp(path.join(tmpdir(), "openbot-browser-address-"));
const results: { name: string; switchRows: number; enter: AddressAction[]; passed: boolean }[] = [];
try {
  await mkdir(outputDirectory, { recursive: true });
  const bundle = await bundlePage(workspace);
  const browser = await chromium.launch(
    browserExecutable ? { executablePath: browserExecutable, args: ["--no-sandbox"] } : { channel: "chrome" },
  );
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    page.on("pageerror", (error) => process.stderr.write(`Page error: ${error.message}\n`));
    await page.route(`${PAGE_URL}**`, (route) =>
      route.request().url() === PAGE_URL
        ? route.fulfill({ contentType: "text/html", body: PAGE_HTML })
        : route.fulfill({ contentType: "text/javascript", body: bundle }),
    );
    await page.goto(PAGE_URL);
    for (const { name, current, profiles, switchRows, enter } of cases) {
      const scene: AddressScene = {
        tabs: current ? [teams, current] : [teams],
        activeTabId: current?.id ?? null,
        history: HISTORY,
        profiles,
      };
      await page.evaluate((next) => window.showAddressScene(next), scene);
      const address = page.getByRole("combobox");
      await address.click();
      await page.keyboard.type(TYPED);
      await page.getByRole("option").first().waitFor();
      const shownSwitchRows = await page.getByRole("option", { name: "Switch to tab" }).count();
      await page.keyboard.press("Enter");
      const actions = await page.evaluate(() => window.addressActions);
      const passed =
        shownSwitchRows === switchRows && actions.length === 1 && JSON.stringify(actions[0]) === JSON.stringify(enter);
      results.push({ name, switchRows: shownSwitchRows, enter: actions, passed });
    }
  } finally {
    await browser.close();
  }
} finally {
  await rm(workspace, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.passed).map((result) => result.name);
const report = { status: failed.length === 0 ? "passed" : "failed", results };
await writeFile(path.join(outputDirectory, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
assert.deepEqual(failed, [], "The address bar offered a tab of another profile, or lost a tab of the same profile.");
