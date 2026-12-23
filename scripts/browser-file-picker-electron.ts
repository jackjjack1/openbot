import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { app, type BrowserWindow, type WebContents, type WebFrameMain, webContents } from "electron";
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
const FIRST = { name: "receipt.pdf", text: "first receipt" };
const SECOND = { name: "invoice.pdf", text: "second receipt" };

const PICK = `async (options) => {
  try {
    const handles = await showOpenFilePicker(options);
    window.handles = handles;
    const files = await Promise.all(handles.map((handle) => handle.getFile()));
    return Promise.all(files.map(async (file) => file.name + ":" + (await file.text())));
  } catch (error) {
    return error.name;
  }
}`;

const PICKER_PAGE = `<!doctype html><meta charset="utf-8"><title>picker</title>
<button onclick="window.result = null; pick().then((result) => { window.result = result; })">Attach a receipt</button>
<label>Standard field <input type="file" id="standard"></label>
<script>window.result = null; window.pick = ${PICK};</script>`;

const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);
let otherOrigin = "";

function site(request: IncomingMessage, response: ServerResponse): void {
  const path = new URL(request.url ?? "/", "http://fixture").pathname;
  const frames = `<!doctype html><title>frames</title><iframe src="/picker"></iframe><iframe src="${otherOrigin}/picker"></iframe>`;
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(path === "/frames" ? frames : PICKER_PAGE);
}

let browser: BrowserHost | undefined;
let window: BrowserWindow | undefined;
let sequence = 0;
const server = createServer(site);

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const port = await listenOnLoopback(server);
    const origin = `http://127.0.0.1:${port}`;
    otherOrigin = `http://localhost:${port}`;
    const firstPath = join(fixtureRoot, FIRST.name);
    const secondPath = join(fixtureRoot, SECOND.name);
    await writeFile(firstPath, FIRST.text);
    await writeFile(secondPath, SECOND.text);
    await app.whenReady();
    phase("electron-ready");
    window = hiddenFixtureWindow(1000, 700);
    browser = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"), {
      pagePreload: argument("page-preload"),
    });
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
          callId: `file-picker-${++sequence}`,
        } satisfies DynamicToolCallParams),
      );
    const openPage = async (path: string) => {
      const url = `${origin}${path}`;
      const tab = await runCauseEffect(host.open(url, THREAD_ID, "fixture-agent"));
      await runCauseEffect(host.activate(tab.id));
      await runCauseEffect(host.setVisible({ visible: true, bounds: { x: 0, y: 0, width: 1000, height: 700 } }));
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === url);
      assert(contents, `The ${path} contents are missing.`);
      await waitUntil(contents, "document.readyState === 'complete'");
      return { tabId: tab.id, contents };
    };
    const upload = async (tabId: string, target: DynamicToolCallParams["arguments"], paths: string[]) => {
      const result = await call("upload_files", { tabId, target, paths });
      const item = result.contentItems.find((content) => content.type === "inputText");
      assert(item?.type === "inputText", "Missing tool result text.");
      assert.equal(result.success, true, item.text);
      const payload = parseBrowserToolText(item.text);
      assert(isDynamicRecord(payload), "The upload result is not an object.");
    };

    const { tabId, contents } = await openPage("/picker");
    const inPage = (expression: string) => contents.executeJavaScript(expression, true);

    phase("agent-upload");
    await upload(tabId, { kind: "role", role: "button", name: "Attach a receipt" }, [firstPath]);
    await waitUntil(contents, "window.result !== null");
    assert.deepEqual(await inPage("window.result"), [`${FIRST.name}:${FIRST.text}`]);
    recordCases("agent-upload-reaches-the-picker-button");

    phase("handle");
    assert.deepEqual(
      await inPage(`(async () => {
        const [handle] = window.handles;
        const refusal = (promise) => promise.then(() => "done", (error) => error.name);
        return [
          handle instanceof FileSystemFileHandle, handle.kind, handle.name,
          await handle.isSameEntry(handle), await handle.queryPermission({ mode: "read" }),
          await handle.requestPermission({ mode: "readwrite" }), await refusal(handle.createWritable()),
        ];
      })()`),
      [true, "file", FIRST.name, true, "granted", "denied", "NotAllowedError"],
    );
    recordCases("handle-reads-and-refuses-to-write");
    assert.equal(
      await inPage(`new Promise((resolve) => {
        const request = indexedDB.open("handles", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("handles");
        request.onsuccess = () => {
          try {
            request.result.transaction("handles", "readwrite").objectStore("handles").put(window.handles[0], "saved");
            resolve("saved");
          } catch (error) {
            resolve(error.name);
          }
        };
      })`),
      "DataCloneError",
    );
    recordCases("site-cannot-save-the-handle");

    phase("chooser");
    const chooser = await interceptChooser(contents);
    const pickIn = async (
      frame: Pick<WebFrameMain, "executeJavaScript">,
      options: string,
      answer: (backendNodeId: number) => Promise<unknown>,
    ) => {
      const opened = chooser.next();
      const result: Promise<unknown> = frame.executeJavaScript(`window.pick(${options})`, true);
      const { backendNodeId, mode } = await opened;
      const accept = await chooser.attribute(backendNodeId, "accept");
      await answer(backendNodeId);
      return { mode, accept, result: await result };
    };
    assert.deepEqual(
      await pickIn(
        contents,
        `{ multiple: true, types: [{ accept: { "application/pdf": [".pdf"], "image/*": ".png" } }, { accept: { "*/*": [".txt"] } }] }`,
        (node) => chooser.select(node, [firstPath, secondPath]),
      ),
      {
        mode: "selectMultiple",
        accept: "application/pdf,.pdf,image/*,.png,.txt",
        result: [`${FIRST.name}:${FIRST.text}`, `${SECOND.name}:${SECOND.text}`],
      },
    );
    recordCases("several-files-and-accepted-types");
    assert.deepEqual(await pickIn(contents, "", (node) => chooser.cancel(node)), {
      mode: "selectSingle",
      accept: "",
      result: "AbortError",
    });
    recordCases("cancel-gives-abort-error");

    phase("native-answers");
    const reopened = await openPage("/picker?no-input");
    await waitUntil(reopened.contents, "!navigator.userActivation.isActive");
    assert.equal(await reopened.contents.executeJavaScript("window.pick()", false), "SecurityError");
    recordCases("no-user-input-keeps-the-native-refusal");
    assert.equal(await inPage(`window.pick({ types: 5 })`), "TypeError");
    recordCases("bad-options-keep-the-native-error");
    assert.deepEqual(await inPage("[showOpenFilePicker.name, Function.prototype.toString.call(showOpenFilePicker)]"), [
      "showOpenFilePicker",
      "function showOpenFilePicker() { [native code] }",
    ]);
    recordCases("picker-reads-as-native-code");

    phase("standard-field");
    await chooser.stop();
    await upload(tabId, { kind: "css", selector: "#standard" }, [secondPath]);
    assert.equal(await inPage("document.querySelector('#standard').files[0].name"), SECOND.name);
    recordCases("standard-field-still-works");

    phase("frames");
    const framed = await openPage("/frames");
    const [sameSite, otherSite] = framed.contents.mainFrame.frames;
    assert(sameSite && otherSite, "The frames are missing.");
    const frameChooser = await interceptChooser(framed.contents);
    const opened = frameChooser.next();
    const framedResult: Promise<unknown> = sameSite.executeJavaScript("window.pick()", true);
    await frameChooser.select((await opened).backendNodeId, [firstPath]);
    assert.deepEqual(await framedResult, [`${FIRST.name}:${FIRST.text}`]);
    assert.equal(await otherSite.executeJavaScript("window.pick()", true), "SecurityError");
    recordCases("same-site-frame-picks-and-other-site-frame-is-refused");

    await writeFixtureReport(reportPath, {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      cases,
      scope: "Owned hidden native process, temporary profile, and loopback pages. No system file window opens.",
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
    await destroyFixture(browser, window);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    app.exit(Number(process.exitCode ?? 0));
  }
}

async function interceptChooser(contents: WebContents) {
  const client = contents.debugger;
  if (!client.isAttached()) client.attach("1.3");
  await client.sendCommand("Page.enable");
  await client.sendCommand("Page.setInterceptFileChooserDialog", { enabled: true });
  const callOnInput = async (backendNodeId: number, functionDeclaration: string): Promise<string | null> => {
    const { object } = await client.sendCommand("DOM.resolveNode", { backendNodeId });
    const answer = await client.sendCommand("Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration,
      returnByValue: true,
    });
    return typeof answer.result.value === "string" ? answer.result.value : null;
  };
  return {
    next: () =>
      new Promise<{ backendNodeId: number; mode: string }>((resolve) => {
        const listener = (_event: Electron.Event, method: string, params: { backendNodeId: number; mode: string }) => {
          if (method !== "Page.fileChooserOpened") return;
          client.removeListener("message", listener);
          resolve(params);
        };
        client.on("message", listener);
      }),
    attribute: (backendNodeId: number, name: string) =>
      callOnInput(backendNodeId, `function() { return this.getAttribute(${JSON.stringify(name)}); }`),
    select: (backendNodeId: number, files: string[]) =>
      client.sendCommand("DOM.setFileInputFiles", { backendNodeId, files }),
    cancel: (backendNodeId: number) =>
      callOnInput(backendNodeId, "function() { this.dispatchEvent(new Event('cancel')); }"),
    stop: () => client.sendCommand("Page.setInterceptFileChooserDialog", { enabled: false }),
  };
}

async function waitUntil(contents: WebContents, expression: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!(await contents.executeJavaScript(expression))) {
    if (Date.now() > deadline) throw new Error(`State did not change in phase ${currentPhase()}.`);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
