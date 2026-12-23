import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { BrowserTab } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { app, type BrowserWindow, type WebContents, webContents } from "electron";
import { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { DynamicToolCallParams, DynamicToolResult } from "../src/backend/protocol";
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
import { parseBrowserToolText } from "./browser-snapshot-text";

const { fixtureRoot, reportPath } = fixturePaths();
const runId = argument("run-id");
const THREAD_ID = "fixture-thread";
const MARK = "aria-hidden:true";
const LABEL = "Dialog marked aria-hidden:";
const SECRET = "fixture-dialog-secret-4417";

const STYLE = `<style>body{margin:0;font:16px sans-serif} header{padding:16px} .layer{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.4)} .panel{background:#fff;padding:24px;width:320px} .panel input,.panel button{display:block;margin:8px 0;width:100%}</style>`;

const PAGES: Record<string, string> = {
  "/faulty": `<!doctype html><meta charset="utf-8"><title>faulty</title>${STYLE}
<header><a href="/home">Home</a><button>Search</button><p>Latest offers</p></header>
<div class="layer" role="dialog" aria-modal="true" aria-hidden="true">
  <div class="panel">
    <h2>Sign in to continue</h2>
    <input id="email" aria-label="Email">
    <input type="password" aria-label="Password">
    <button onclick="window.signedIn = document.getElementById('email').value">Sign in</button>
  </div>
</div>
<script>window.signedIn = null;</script>`,
  "/correct": `<!doctype html><meta charset="utf-8"><title>correct</title>${STYLE}
<div id="app" aria-hidden="true"><header><button>Background</button><p>Background text</p></header></div>
<div class="layer" role="dialog" aria-modal="true"><div class="panel"><p>Accept the terms</p><button>Continue</button></div></div>`,
  "/closed": `<!doctype html><meta charset="utf-8"><title>closed</title>${STYLE}
<header><button>Open</button><p>Closed page</p></header>
<div class="layer" role="dialog" aria-hidden="true" style="display:none"><div class="panel"><button>Hidden sign in</button></div></div>
<div class="layer" role="dialog" aria-hidden="true"><div class="panel"><button>Covered sign in</button></div></div>
<div style="position:fixed;inset:0;z-index:5;background:#fff"></div>`,
  "/sheet": `<!doctype html><meta charset="utf-8"><title>sheet</title>${STYLE}
<header><button>Page action</button><p>Sheet page</p></header>
<div role="dialog" aria-hidden="true" style="position:fixed;inset:0;pointer-events:none">
  <div style="position:absolute;left:0;right:0;bottom:0;height:35%;background:#fff;pointer-events:auto"><button>Sheet action</button></div>
</div>`,
  "/hidden-main": `<!doctype html><meta charset="utf-8"><title>hidden-main</title>${STYLE}
<main aria-hidden="true"><p>Main text</p><button>Main button</button></main>`,
};

const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);

function site(request: IncomingMessage, response: ServerResponse): void {
  const page = PAGES[new URL(request.url ?? "/", "http://fixture").pathname];
  response.writeHead(page ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
  response.end(page ?? "<!doctype html><title>missing</title>");
}

let browser: BrowserHost | undefined;
let window: BrowserWindow | undefined;
let sequence = 0;
const server = createServer(site);
const snapshots: Record<string, DynamicRecord> = {};

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const origin = `http://127.0.0.1:${await listenOnLoopback(server)}`;
    await app.whenReady();
    phase("electron-ready");
    window = hiddenFixtureWindow(1000, 700);
    browser = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"));
    const host = browser;

    const call = (tool: string, args: DynamicToolCallParams["arguments"]): Promise<DynamicToolResult> =>
      Effect.runPromise(
        host.handleDynamicTool({
          namespace: "openbot_browser",
          tool,
          arguments: args,
          ownerAgentId: "fixture-agent",
          threadId: THREAD_ID,
          turnId: "fixture-turn",
          callId: `hidden-dialog-${++sequence}`,
        } satisfies DynamicToolCallParams),
      );
    const text = (result: DynamicToolResult): string => {
      const item = result.contentItems.find((content) => content.type === "inputText");
      assert(item?.type === "inputText", "Missing tool result text.");
      return item.text;
    };
    const loaded = (tabId: string, title: string) =>
      new Promise<void>((resolve) => {
        const done = (tab: BrowserTab | undefined) => tab !== undefined && !tab.loading && tab.title === title;
        if (done(host.listTabs().find((tab) => tab.id === tabId))) {
          resolve();
          return;
        }
        const stop = host.onChanged(() => {
          if (!done(host.listTabs().find((tab) => tab.id === tabId))) return;
          stop();
          resolve();
        });
      });
    const openPage = async (path: string) => {
      const url = `${origin}${path}`;
      const tab = await runCauseEffect(host.open(url, THREAD_ID, "fixture-agent"));
      await loaded(tab.id, path.slice(1));
      await runCauseEffect(host.activate(tab.id));
      await runCauseEffect(host.setVisible({ visible: true, bounds: { x: 0, y: 0, width: 1000, height: 700 } }));
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === url);
      assert(contents, `The ${path} contents are missing.`);
      return { tabId: tab.id, contents };
    };
    const snapshot = async (tabId: string, key: string) => {
      const result = await call("snapshot", { tabId, image: "never" });
      assert.equal(result.success, true, text(result));
      const payload = parseBrowserToolText(text(result));
      assert(isDynamicRecord(payload), "The snapshot is not an object.");
      snapshots[key] = payload;
      const elements = Array.isArray(payload.elements)
        ? payload.elements.flatMap((element) => (isDynamicRecord(element) ? [element] : []))
        : [];
      return { payload, elements, pageText: String(payload.text ?? "") };
    };
    const named = (elements: DynamicRecord[], name: string) => elements.find((element) => element.name === name);
    const marked = (element: DynamicRecord | undefined) =>
      Array.isArray(element?.states) && element.states.includes(MARK);

    phase("cases");
    const faulty = await openPage("/faulty");
    const first = await snapshot(faulty.tabId, "faulty");
    for (const name of ["Email", "Password", "Sign in"]) {
      assert(
        marked(named(first.elements, name)),
        `${name} is missing or not marked: ${JSON.stringify(first.elements)}`,
      );
    }
    for (const name of ["Home", "Search"]) {
      const element = named(first.elements, name);
      assert(element, `${name} is missing.`);
      assert(!marked(element), `${name} is marked.`);
    }
    recordCases("hidden-dialog-controls-listed-and-marked");

    assert.match(first.pageText, /Dialog marked aria-hidden: Sign in to continue/u);
    assert.match(first.pageText, /Latest offers/u);
    recordCases("hidden-dialog-text-labeled-with-page-text");

    const order = first.elements.map((element) => element.name);
    assert(order.indexOf("Sign in") < order.indexOf("Home"), `Dialog controls are not first: ${order.join(", ")}`);
    recordCases("dialog-controls-come-before-page-controls");

    assert.equal(first.payload.elementsNote, undefined);
    recordCases("no-elements-note");

    const revision = Number(first.payload.revision);
    const email = named(first.elements, "Email");
    const signIn = named(first.elements, "Sign in");
    const typed = await call("type", {
      tabId: faulty.tabId,
      target: { kind: "ref", ref: String(email?.ref), revision },
      text: "user@example.com",
    });
    assert.equal(typed.success, true, text(typed));
    const clicked = await call("click", {
      tabId: faulty.tabId,
      target: { kind: "ref", ref: String(signIn?.ref), revision },
    });
    assert.equal(clicked.success, true, text(clicked));
    await waitUntil(faulty.contents, "window.signedIn === 'user@example.com'");
    recordCases("refs-type-and-click-in-hidden-dialog");

    await faulty.contents.executeJavaScript(
      `document.querySelector('input[type=password]').value = ${JSON.stringify(SECRET)}; true`,
      true,
    );
    const filled = await call("snapshot", { tabId: faulty.tabId, image: "never" });
    assert.equal(filled.success, true, text(filled));
    assert(!text(filled).includes(SECRET), "The snapshot shows the dialog password.");
    recordCases("dialog-password-value-not-shown");

    const correct = await openPage("/correct");
    const modal = await snapshot(correct.tabId, "correct");
    const proceed = named(modal.elements, "Continue");
    assert(proceed && !marked(proceed), `Continue is missing or marked: ${JSON.stringify(modal.elements)}`);
    assert.equal(named(modal.elements, "Background"), undefined);
    assert.doesNotMatch(modal.pageText, /Background text|Dialog marked/u);
    recordCases("correct-modal-snapshot-unchanged");

    const closed = await openPage("/closed");
    const covered = await snapshot(closed.tabId, "closed");
    assert(named(covered.elements, "Open"));
    assert.equal(named(covered.elements, "Hidden sign in"), undefined);
    assert.equal(named(covered.elements, "Covered sign in"), undefined);
    assert(!covered.pageText.includes(LABEL), covered.pageText);
    recordCases("closed-or-covered-dialogs-skipped");

    const sheet = await openPage("/sheet");
    const bottom = await snapshot(sheet.tabId, "sheet");
    assert(marked(named(bottom.elements, "Sheet action")), JSON.stringify(bottom.elements));
    assert(named(bottom.elements, "Page action"));
    recordCases("bottom-sheet-with-pass-through-root-listed");

    const hiddenMain = await openPage("/hidden-main");
    const fallback = await snapshot(hiddenMain.tabId, "hidden-main");
    assert(named(fallback.elements, "Main button"), JSON.stringify(fallback.elements));
    assert.match(fallback.pageText, /Main text/u);
    recordCases("hidden-main-page-still-read");

    await writeFixtureReport(reportPath, {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      cases,
      snapshots,
      scope:
        "Owned hidden native process, temporary profile, and loopback pages. BrowserHost tool calls only. No provider calls.",
    });
  } catch (error) {
    await writeFixtureReport(reportPath, {
      status: "failed",
      runId,
      sourceSha: argument("source-sha"),
      phase: currentPhase(),
      cases,
      snapshots,
      reason: redactText(String(error)),
    });
    process.exitCode = 1;
  } finally {
    phase("native-cleanup");
    await destroyFixture(browser, window);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    app.exit(Number(process.exitCode ?? 0));
  }
}

async function waitUntil(contents: WebContents, expression: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!(await contents.executeJavaScript(expression, true))) {
    if (Date.now() > deadline) throw new Error(`State did not change in phase ${currentPhase()}.`);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
