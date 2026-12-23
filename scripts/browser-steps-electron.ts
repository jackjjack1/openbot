import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { redactText } from "@openbot/logging";
import { Effect, Fiber } from "effect";
import { app, type BrowserWindow, webContents } from "electron";
import { z } from "zod";
import { BrowserHost } from "../src/backend/browser-host";
import { BROWSER_DYNAMIC_TOOLS, BROWSER_SCRIPT_MAX_STEPS } from "../src/backend/browser-tools";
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

const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);
const measurements: Record<string, number | boolean> = {};
const snapshotSchema = z.object({ tabId: z.string(), revision: z.number(), url: z.string() });
const scriptSchema = z.object({
  tabId: z.string(),
  status: z.enum(["completed", "failed", "timeout", "step_limit", "user_control", "tab_closed", "page_crashed"]),
  value: z.unknown().optional(),
  error: z.string().optional(),
  steps: z.number(),
  log: z.array(z.string()).optional(),
  url: z.string().optional(),
  snapshot: snapshotSchema.optional(),
});

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  if (url.pathname === "/stalled-image" || url.pathname === "/never-commit") return;
  if (url.pathname === "/late-rows.js") {
    response.setHeader("Content-Type", "text/javascript; charset=utf-8");
    setTimeout(() => response.end(`document.querySelector("main").innerHTML = '<p id="rows">Order 1</p>';`), 5_000);
    return;
  }
  if (url.pathname === "/slow-instances") {
    setTimeout(() => response.end("Instances: vm-1, vm-2"), 2_500);
    return;
  }
  if (url.pathname === "/list") response.end(listPage(Number(url.searchParams.get("page") ?? "1")));
  else if (url.pathname in PAGES) response.end(PAGES[url.pathname]);
  else response.end(formPage());
});

let browser: BrowserHost | undefined;
let window: BrowserWindow | undefined;
let sequence = 0;

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const fixturePort = await listenOnLoopback(server);
    const origin = `http://127.0.0.1:${fixturePort}`;
    await app.whenReady();
    phase("electron-ready");
    window = hiddenFixtureWindow();
    const siteMemoryReads: { agentId: string; hostname: string }[] = [];
    let siteMemoriesOn = false;
    browser = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"), {
      siteMemories: (agentId, hostname) => {
        if (!siteMemoriesOn) return [];
        siteMemoryReads.push({ agentId, hostname });
        return [{ id: "memory-site", site: hostname, text: "Search with the Search button, not Enter." }];
      },
    });
    const host = browser;
    let turnId = "fixture-turn";
    const params = (tool: string, args: DynamicToolCallParams["arguments"]): DynamicToolCallParams => ({
      namespace: "openbot_browser",
      tool,
      arguments: args,
      ownerAgentId: "fixture-agent",
      threadId: "fixture-thread",
      turnId,
      callId: `steps-${++sequence}`,
    });
    const call = (tool: string, args: DynamicToolCallParams["arguments"]) =>
      runCauseEffect(host.handleDynamicTool(params(tool, args)));
    const text = (result: DynamicToolResult) => {
      const item = result.contentItems.find((content) => content.type === "inputText");
      assert(item?.type === "inputText", "Missing fixture tool text.");
      return item.text;
    };
    const open = async (path: string) => {
      const tab = await runCauseEffect(host.open(`${origin}${path}`, "fixture-thread", "fixture-agent"));
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === tab.url);
      assert(contents, "Missing owned fixture contents.");
      const first = snapshotSchema.parse(
        parseBrowserToolText(text(await call("snapshot", { tabId: tab.id, image: "never" }))),
      );
      return { tab, contents, revision: first.revision };
    };
    const runScript = async (args: DynamicToolCallParams["arguments"]) => {
      const result = await call("run_script", args);
      return { result, outcome: scriptSchema.parse(parseBrowserToolText(text(result))) };
    };
    const close = (id: string) => runCauseEffect(host.close(id));

    const tools: string[] = BROWSER_DYNAMIC_TOOLS.flatMap((namespace) => namespace.tools.map((tool) => tool.name));
    assert(tools.includes("run_script") && !tools.includes("run_steps"), "The catalog lacks run_script alone.");
    recordCases("catalog-lists-run-script");

    phase("close-during-wait");
    for (const wait of ["load", "url"]) {
      const { tab, contents } = await open("/form");
      if (wait === "load") {
        const loading = await call("navigate", { tabId: tab.id, url: `${origin}/slow-console`, timeoutMs: 1_000 });
        assert(loading.success && contents.isLoading(), text(loading));
      }
      const events: NodeJS.EventEmitter = contents;
      const closeWhenWaiting = (event: string | symbol) => {
        if (event !== "did-navigate-in-page") return;
        events.off("newListener", closeWhenWaiting);
        setImmediate(() => contents.close());
      };
      events.on("newListener", closeWhenWaiting);
      const condition = wait === "url" ? { url: "/never-commit" } : { state: "load" };
      const result = await call("wait_for", { tabId: tab.id, ...condition });
      assert.equal(result.success, false);
      assert.match(text(result), /Browser tab was closed\./u);
      recordCases(`closed-tab-ends-${wait}-wait`);
    }

    const replacement = await open("/form");
    const ready = await call("wait_for", { tabId: replacement.tab.id, url: "/form", state: "load" });
    assert.equal(ready.success, true, text(ready));
    await close(replacement.tab.id);
    recordCases("wait-succeeds-on-new-tab");

    phase("script-sequence");
    const form = await open("/form");
    const searched = await runScript({
      tabId: form.tab.id,
      script: `
        await type("#query", "openbot");
        await click(role("button", "Search"));
        await waitFor("Result: openbot");
        return await evaluate("document.querySelector('#out').textContent");
      `,
    });
    assert.equal(searched.result.success, true, searched.outcome.error);
    assert.equal(searched.outcome.status, "completed");
    assert.equal(searched.outcome.steps, 4);
    assert.equal(searched.outcome.value, "Result: openbot");
    assert.equal(searched.outcome.snapshot?.revision, form.revision + 1, "Script steps took snapshots of their own.");
    recordCases("script-runs-steps-in-order", "script-takes-one-final-snapshot");

    const quiet = await runScript({
      tabId: form.tab.id,
      finalSnapshot: false,
      script: `return [await evaluate("1 + 1"), await step({ action: "evaluate", expression: "document.title" })];`,
    });
    assert.equal(quiet.outcome.snapshot, undefined, "finalSnapshot=false returned a snapshot.");
    assert.deepEqual(quiet.outcome.value, [2, "Form"]);
    recordCases("script-without-final-snapshot", "script-runs-named-step");

    const stopped = await runScript({
      tabId: form.tab.id,
      script: `await evaluate("void (window.before = 1)"); await click("#missing", { timeoutMs: 500 }); await evaluate("void (window.after = 1)");`,
    });
    assert.equal(stopped.result.success, false);
    assert.equal(stopped.outcome.status, "failed");
    assert.deepEqual(await form.contents.executeJavaScript("[window.before, window.after]"), [1, undefined]);
    assert(stopped.outcome.snapshot, "A failed script lost its final snapshot.");
    recordCases("script-stops-at-failed-step");

    const postback = await open("/postback");
    const posted = await runScript({
      tabId: postback.tab.id,
      script: `
        await selectOption("#country", "Germany");
        return await evaluate("document.querySelector('#posted').textContent");
      `,
    });
    assert.equal(posted.result.success, true, posted.outcome.error);
    assert.equal(posted.outcome.status, "completed", posted.outcome.error);
    assert.equal(posted.outcome.value, "Posted de");
    recordCases("script-select-follows-postback");

    for (const [wanted, value] of [
      ["Germany", "de"],
      ["Chile", "cl"],
    ]) {
      const menu = await open("/jump-menu");
      const jumped = await runScript({
        tabId: menu.tab.id,
        script: `
          await selectOption("#jump", ${JSON.stringify(wanted)});
          return await evaluate("location.search");
        `,
      });
      if (wanted === "Germany" || jumped.outcome.status === "completed") {
        assert.equal(jumped.outcome.status, "completed", jumped.outcome.error);
        assert.equal(jumped.outcome.value, `?to=${value}`, "A script continued on the page of another option.");
      } else assert.match(jumped.outcome.error ?? "", /The page reloaded before select_option reached/u);
    }
    recordCases("script-select-stops-on-another-page");

    const navigated = await runScript({
      tabId: form.tab.id,
      script: `
        await navigate(${JSON.stringify(`${origin}/list?page=2`)});
        await click(text("Next"));
        await waitFor({ url: ${JSON.stringify(`${origin}/list?page=3`)} });
        return await evaluate("document.querySelectorAll('li').length");
      `,
    });
    assert.equal(navigated.outcome.status, "completed", navigated.outcome.error);
    assert.equal(navigated.outcome.value, 3);
    assert.equal(navigated.outcome.snapshot?.url, `${origin}/list?page=3`);
    recordCases("script-crosses-navigation");

    phase("user-control");
    const held = await open("/form");
    const holding = runScript({
      tabId: held.tab.id,
      script: `
        await evaluate("new Promise((resolve) => { window.fixtureFinish = resolve; })");
        await click(role("button", "Search"));
      `,
    });
    await held.contents.executeJavaScript(
      "new Promise((resolve) => { const ready = () => (window.fixtureFinish ? resolve() : requestAnimationFrame(ready)); ready(); })",
    );
    const take = Effect.runFork(host.takeUserControl(held.tab.id, { kind: "local" }));
    await held.contents.executeJavaScript("window.fixtureFinish('done')");
    const heldOutcome = await holding;
    await runCauseEffect(Fiber.join(take));
    assert.equal(heldOutcome.outcome.status, "user_control");
    assert.equal(heldOutcome.outcome.snapshot, undefined, "A held tab returned a snapshot.");
    assert.equal(await held.contents.executeJavaScript("window.clicks"), 0, "A step acted on a held tab.");
    host.releaseUserControl(held.tab.id);
    recordCases("script-stops-at-user-control");

    await held.contents.executeJavaScript("delete window.fixtureFinish");
    const late = runScript({
      tabId: held.tab.id,
      script: `
        const value = await evaluate("new Promise((resolve) => { window.fixtureFinish = resolve; })");
        return { value };
      `,
    });
    await held.contents.executeJavaScript(
      "new Promise((resolve) => { const ready = () => (window.fixtureFinish ? resolve() : requestAnimationFrame(ready)); ready(); })",
    );
    const lateTake = Effect.runFork(host.takeUserControl(held.tab.id, { kind: "local" }));
    await held.contents.executeJavaScript("window.fixtureFinish('late')");
    const lateOutcome = await late;
    await runCauseEffect(Fiber.join(lateTake));
    assert.equal(lateOutcome.outcome.status, "user_control");
    assert.deepEqual(lateOutcome.outcome.value, { value: "late" }, "The script result was lost.");
    assert.equal(lateOutcome.outcome.steps, 1);
    assert.equal(lateOutcome.outcome.snapshot, undefined, "A held tab returned a snapshot.");
    host.releaseUserControl(held.tab.id);
    recordCases("script-keeps-result-when-snapshot-refused");

    phase("secret-protection");
    const seed = await open("/form");
    await seed.contents.session.protocol.handle(
      "https",
      () =>
        new Response("<label>Password<input id='password' type='password'></label>", {
          headers: { "Content-Type": "text/html" },
        }),
    );
    const protectedTab = await runCauseEffect(
      host.open("https://steps-protection.openbot.test/", "fixture-thread", "fixture-agent"),
    );
    const protectedSnapshot = z
      .object({ revision: z.number(), elements: z.array(z.object({ ref: z.string(), name: z.string() })) })
      .parse(parseBrowserToolText(text(await call("snapshot", { tabId: protectedTab.id, image: "never" }))));
    const passwordRef = protectedSnapshot.elements.find((element) => element.name === "Password")?.ref;
    assert(passwordRef, "Protection fixture ref missing.");
    const target = { kind: "ref", revision: protectedSnapshot.revision, ref: passwordRef };
    const prepare = params("submit_secret", {
      targets: [target],
      submission: "on_input",
      method: "password",
      tabId: protectedTab.id,
    });
    const pending = await runCauseEffect(host.prepareSecret(prepare));
    try {
      const refusal = await call("run_script", { tabId: protectedTab.id, script: "return 1;" });
      assert.equal(refusal.success, false, "A protected tab ran a script.");
    } finally {
      pending.cancel();
      await close(protectedTab.id);
      await seed.contents.session.protocol.unhandle("https");
      await close(seed.tab.id);
    }
    recordCases("script-refuses-protected-tab");

    phase("run-script");
    const list = await open("/list?page=1");
    const looped = await runScript({
      tabId: list.tab.id,
      script: `
        const items = [];
        for (;;) {
          items.push(...(await evaluate(() => [...document.querySelectorAll("li")].map((item) => item.textContent))));
          const hasNext = await evaluate("Boolean(document.querySelector('a.next'))");
          if (!hasNext) break;
          await click("a.next");
          log("page", items.length);
        }
        return items;
      `,
    });
    assert.equal(looped.result.success, true, looped.outcome.error);
    assert.deepEqual(
      looped.outcome.value,
      [1, 2, 3].flatMap((page) => [1, 2, 3].map((item) => `item-${page}-${item}`)),
    );
    assert.equal(looped.outcome.log?.length, 2);
    assert.equal(looped.outcome.snapshot?.revision, list.revision + 3, "Script steps took snapshots.");
    recordCases("script-loops-across-pages", "script-returns-value", "script-keeps-log", "script-one-final-snapshot");

    const caught = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `try { await click("#missing", { timeoutMs: 300 }); return "no"; } catch (error) { return "caught"; }`,
    });
    assert.equal(caught.outcome.value, "caught", "A failed helper did not throw into the script.");
    recordCases("script-catches-step-error");

    const isolated = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: "return [typeof process, typeof require, typeof fetch, typeof XMLHttpRequest];",
    });
    assert.deepEqual(isolated.outcome.value, ["undefined", "undefined", "undefined", "undefined"]);
    recordCases("script-has-no-host-access");

    const slept = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `
        const started = Date.now();
        await sleep(300);
        await new Promise((resolve) => setTimeout(resolve, 200));
        const cancelled = setTimeout(() => log("cancelled timer ran"), 0);
        clearTimeout(cancelled);
        await waitFor(100);
        return Date.now() - started;
      `,
    });
    assert.equal(slept.outcome.status, "completed", slept.outcome.error);
    assert(Number(slept.outcome.value) >= 600, `The script slept ${slept.outcome.value} ms.`);
    assert.equal(slept.outcome.log, undefined, "A cleared timer ran.");
    recordCases("script-sleeps-on-host");

    const waited = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `
        const started = await evaluate("void setTimeout(() => { window.ready = 'yes'; }, 200)");
        await waitFor(() => window.ready === "yes");
        let timedOut = false;
        try { await waitFor(() => false, { timeoutMs: 300 }); } catch { timedOut = true; }
        return [started, await evaluate(() => window.ready), timedOut];
      `,
    });
    assert.deepEqual(waited.outcome.value, [null, "yes", true], waited.outcome.error);
    recordCases("script-evaluate-undefined-is-null", "script-waits-for-page-function");

    const guessed = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `
        await waitFor("text", "item-3-1");
        await waitFor("selector", "ul");
        await waitFor({ selector: "ul" }, { timeout: 2000 });
        await waitFor({ target: "ul", state: "visible" });
        await waitFor({ target: "ul" }, { state: "visible" });
        await waitFor({ state: "networkidle" }, 5000);
        await waitFor("item-3-1", 2000);
        await waitFor(() => true, 2000);
        await waitFor("item-3-1", "page");
        await waitFor("item-3-1", "load");
        await waitFor(".absent-spinner", "hidden");
        await waitFor(() => true, "present");
        let refused = "";
        try { await waitFor("visible", "li"); } catch (error) { refused = error.message; }
        return [
          refused,
          role("button", { name: "Search", exact: true }),
          [css("li").nth(2), css("li", 1), css("li").first(), text("Next", { exact: true, nth: 1 }), role("link", "Next", { nth: 0 })],
        ];
      `,
    });
    assert.equal(guessed.outcome.status, "completed", guessed.outcome.error);
    const [refused, roleTarget, picks] = z.tuple([z.string(), z.unknown(), z.unknown()]).parse(guessed.outcome.value);
    assert.match(refused, /waitFor takes/u);
    assert.deepEqual(roleTarget, { kind: "role", role: "button", name: "Search", exact: true });
    assert.deepEqual(picks, [
      { kind: "css", selector: "li", nth: 2 },
      { kind: "css", selector: "li", nth: 1 },
      { kind: "css", selector: "li", nth: 0 },
      { kind: "text", text: "Next", exact: true, nth: 1 },
      { kind: "role", role: "link", name: "Next", nth: 0 },
    ]);
    recordCases("script-accepts-guessed-wait-forms", "script-targets-take-nth");

    const presence = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `
        await evaluate("void setTimeout(() => document.body.append(Object.assign(document.createElement('div'), { id: 'late-results', textContent: 'Loaded' })), 200)");
        await waitFor("#late-results", "present", { timeoutMs: 3000 });
        await waitFor("item-3-1", "appears", { timeoutMs: 3000 });
        return await evaluate(() => Boolean(document.querySelector("#late-results")));
      `,
    });
    assert.equal(presence.outcome.value, true, presence.outcome.error);
    recordCases("script-waits-for-present-selector");

    const pageGlobal = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: "return document.title;",
    });
    assert.equal(pageGlobal.outcome.status, "failed");
    assert.match(pageGlobal.outcome.error ?? "", /runs in a sandbox, not in the page/u);
    const snakeHelper = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: "await wait_for({ text: 'Next' });",
    });
    assert.equal(snakeHelper.outcome.status, "failed");
    assert.match(snakeHelper.outcome.error ?? "", /helpers use camelCase: waitFor/u);
    recordCases("script-names-the-sandbox-for-page-globals", "script-names-camel-case-helpers");

    const resolved = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: [
        "const next = new URL('../b?x=1&x=2#h', 'https://example.com/a/c');",
        "next.searchParams.set('page', '2');",
        "const moved = new URL('/list?page=1', location.href);",
        "moved.search = '?page=2';",
        "await navigate(moved);",
        "let assigned = 'assigned';",
        "try { location.href = '/elsewhere'; } catch (error) { assigned = error.message; }",
        "return [next.href, next.pathname, next.searchParams.getAll('x'), next.origin, URL.canParse('no scheme'),",
        "  String(new URLSearchParams({ q: 'a b&c' })), location.href, location.search, String(location), assigned,",
        "  await evaluate(() => location.href)];",
      ].join("\n"),
    });
    assert.equal(resolved.outcome.status, "completed", resolved.outcome.error);
    assert.deepEqual(resolved.outcome.value, [
      "https://example.com/b?x=1&x=2&page=2#h",
      "/b",
      ["1", "2"],
      "https://example.com",
      false,
      "q=a+b%26c",
      `${origin}/list?page=2`,
      "?page=2",
      `${origin}/list?page=2`,
      "location is read-only in the script: call await navigate(url).",
      `${origin}/list?page=2`,
    ]);
    recordCases("script-resolves-urls", "script-reads-tab-location");

    const waitedForMany = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      timeoutMs: 10_000,
      script: "await waitFor(css('li')); await waitFor(text('Next', { exact: true })); return 'present';",
    });
    assert.equal(waitedForMany.outcome.status, "completed", waitedForMany.outcome.error);
    recordCases("wait-for-target-with-several-matches");

    const leftOff = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `await navigate(${JSON.stringify(`${origin}/list?page=2`)}); throw new Error("stop");`,
    });
    assert.equal(leftOff.outcome.status, "failed");
    assert.equal(leftOff.outcome.url, `${origin}/list?page=2`, "A failed script did not say where it left the tab.");
    recordCases("script-failure-reports-url");

    const spinning = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      timeoutMs: 1_000,
      script: "for (;;) {}",
    });
    assert.equal(spinning.outcome.status, "timeout");
    assert.equal(spinning.result.success, false);
    recordCases("script-cpu-deadline");

    const capped = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: "for (;;) await evaluate('1');",
    });
    assert.equal(capped.outcome.status, "step_limit");
    assert.equal(capped.outcome.steps, BROWSER_SCRIPT_MAX_STEPS);
    recordCases("script-step-cap");

    const stuck = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: "await new Promise(() => {});",
    });
    assert.equal(stuck.outcome.status, "failed");
    const broken = await runScript({ tabId: list.tab.id, finalSnapshot: false, script: "return (" });
    assert.equal(broken.outcome.status, "failed");
    const large = await runScript({ tabId: list.tab.id, finalSnapshot: false, script: "return 'x'.repeat(70000);" });
    assert.equal(large.outcome.status, "failed");
    const invalidStep = await runScript({
      tabId: list.tab.id,
      finalSnapshot: false,
      script: `try { await step({ action: "upload_files" }); } catch (error) { return error.message; }`,
    });
    assert.match(String(invalidStep.outcome.value), /Invalid browser step/u);
    recordCases("script-stuck-await", "script-syntax-error", "script-result-limit", "script-validates-steps");
    await close(list.tab.id);
    await close(form.tab.id);
    await close(held.tab.id);

    phase("open-snapshot");
    const opened = parseBrowserToolText(text(await call("open", { url: `${origin}/form` })));
    const openedPage = snapshotSchema.extend({ elements: z.array(z.object({ name: z.string() })) }).parse(opened);
    assert(
      openedPage.elements.some((element) => element.name === "Search"),
      "open returned no snapshot of the page.",
    );
    recordCases("open-returns-snapshot");
    await close(openedPage.tabId);

    phase("page-settle");
    const pageSchema = z.object({
      tabId: z.string(),
      url: z.string(),
      elements: z.array(z.object({ name: z.string() })),
      diagnostics: z.array(z.object({ message: z.string() })).optional(),
      challenge: z.object({ vendor: z.string(), status: z.string(), waitedMs: z.number() }).optional(),
    });
    const readPage = async (tool: string, args: DynamicToolCallParams["arguments"]) => {
      const started = Date.now();
      const result = await call(tool, args);
      const parsed = parseBrowserToolText(text(result));
      const page = pageSchema.parse(
        tool === "run_script" ? z.object({ snapshot: z.unknown() }).parse(parsed).snapshot : parsed,
      );
      return { page, ms: Date.now() - started, raw: parsed };
    };
    const names = (page: z.infer<typeof pageSchema>) => page.elements.map((element) => element.name);
    const settleTab = await runCauseEffect(host.open(`${origin}/form`, "fixture-thread", "fixture-agent"));
    const skeleton = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/skeleton` });
    assert(names(skeleton.page).includes("Loaded"), `The snapshot showed the skeleton: ${names(skeleton.page)}`);
    measurements.skeletonNavigateMs = skeleton.ms;
    recordCases("snapshot-waits-for-skeleton");
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/stuck-skeleton` });
    const stuckAgain = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert(stuckAgain.ms < 1_500, `A page that keeps its skeleton waited again: ${stuckAgain.ms} ms.`);
    measurements.stuckSkeletonSecondSnapshotMs = stuckAgain.ms;
    recordCases("snapshot-waits-once-per-document");

    phase("challenge");
    const interstitial = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/challenge` });
    assert.equal(interstitial.page.url, `${origin}/form`, "The snapshot did not wait for the interstitial.");
    assert.equal(interstitial.page.challenge?.status, "cleared");
    measurements.interstitialNavigateMs = interstitial.ms;
    recordCases("snapshot-waits-for-interstitial");
    const longInterstitial = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/long-challenge` });
    assert.equal(longInterstitial.page.url, `${origin}/form`, "The snapshot did not wait for a long interstitial.");
    assert.equal(longInterstitial.page.challenge?.status, "cleared");
    recordCases("snapshot-waits-for-long-interstitial");
    const akamaiCheck = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/akamai-challenge` });
    assert.equal(akamaiCheck.page.url, `${origin}/form`, "The snapshot did not wait for a visible Akamai check.");
    assert.equal(akamaiCheck.page.challenge?.status, "cleared");
    const akamaiLeftover = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/akamai-leftover` });
    assert.equal(akamaiLeftover.page.challenge, undefined, "Hidden Akamai check elements read as a check.");
    assert(akamaiLeftover.ms < 5_000, `A page with hidden Akamai check elements waited: ${akamaiLeftover.ms} ms.`);
    recordCases("snapshot-waits-for-visible-akamai-check", "snapshot-ignores-hidden-akamai-elements");
    const redirected = await readPage("open", { url: `${origin}/redirect-during-read` });
    assert.equal(redirected.page.url, `${origin}/form`, "`open` did not read the page after the redirect.");
    await call("close_tab", { tabId: redirected.page.tabId });
    recordCases("open-reads-again-after-redirect");
    const captcha = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/captcha` });
    assert.equal(captcha.page.challenge?.status, "needs-user");
    assert(captcha.ms < 5_000, `An interactive check waited: ${captcha.ms} ms.`);
    assert.equal(host.untriedCheckHost(settleTab.id), "127.0.0.1", "A check that nobody tried was not reported.");
    await call("click", { tabId: settleTab.id, target: { kind: "point", x: 20, y: 60 } });
    await call("snapshot", { tabId: settleTab.id, image: "never" });
    assert.equal(host.untriedCheckHost(settleTab.id), undefined, "A check that the agent tried read as untried.");
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/form` });
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/captcha` });
    assert.equal(host.untriedCheckHost(settleTab.id), "127.0.0.1", "A new check read as tried.");
    await runScript({ tabId: settleTab.id, script: 'await click({ kind: "point", x: 20, y: 60 });' });
    assert.equal(host.untriedCheckHost(settleTab.id), undefined, "A check that a script tried read as untried.");
    recordCases("check-is-untried-until-an-action", "script-action-marks-a-check-as-tried");
    const ordinary = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/article` });
    assert.equal(ordinary.page.challenge, undefined, "A long page that mentions a captcha read as a check.");
    const accessDenied = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/access-denied` });
    assert.equal(
      accessDenied.page.challenge,
      undefined,
      "A permission page with an Access denied title read as a block.",
    );
    recordCases("snapshot-reports-interactive-check", "snapshot-ignores-long-page", "snapshot-ignores-permission-page");
    const stuckCheck = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/stuck-challenge` });
    assert.equal(stuckCheck.page.challenge?.status, "checking", "A check with wait time left asked for a person.");
    const stuckCheckRest = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert.equal(stuckCheckRest.page.challenge?.status, "needs-user", "A check that stayed did not ask for a person.");
    assert(
      stuckCheck.ms + stuckCheckRest.ms < 20_000,
      `The reads of one check waited more than once: ${stuckCheck.ms} + ${stuckCheckRest.ms} ms.`,
    );
    const stuckCheckAgain = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert.equal(stuckCheckAgain.page.challenge?.status, "needs-user");
    assert(stuckCheckAgain.ms < 3_000, `A check that stayed waited again: ${stuckCheckAgain.ms} ms.`);
    measurements.stuckChallengeSecondSnapshotMs = stuckCheckAgain.ms;
    recordCases("snapshot-waits-for-check-once-per-document");
    const offerSchema = z.object({
      challenge: z.object({ target: z.object({ kind: z.literal("point"), x: z.number(), y: z.number() }) }),
    });
    const offer = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/checkbox-captcha` });
    assert.equal(offer.page.challenge?.status, "click-once", "A checkbox check did not offer its click.");
    await call("click", { tabId: settleTab.id, target: offerSchema.parse(offer.raw).challenge.target });
    const passed = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert(
      passed.page.challenge === undefined || passed.page.challenge.status === "cleared",
      `The clicked checkbox did not pass the check: ${passed.page.challenge?.status}`,
    );
    measurements.checkboxPassedSnapshotMs = passed.ms;
    recordCases("challenge-offers-one-click", "challenge-click-passes");
    const shadowOffer = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/shadow-checkbox-captcha` });
    assert.equal(
      shadowOffer.page.challenge?.status,
      "click-once",
      "A Turnstile frame in a closed shadow root did not offer its click.",
    );
    await call("click", { tabId: settleTab.id, target: offerSchema.parse(shadowOffer.raw).challenge.target });
    const shadowPassed = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert(
      shadowPassed.page.challenge === undefined || shadowPassed.page.challenge.status === "cleared",
      `The clicked checkbox in a closed shadow root did not pass the check: ${shadowPassed.page.challenge?.status}`,
    );
    recordCases("challenge-click-in-closed-shadow-root");
    const selfPass = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/self-passing-turnstile` });
    assert(
      selfPass.page.challenge === undefined || selfPass.page.challenge.status === "cleared",
      `A Turnstile that passes by itself offered its click: ${selfPass.page.challenge?.status}`,
    );
    measurements.selfPassingTurnstileMs = selfPass.ms;
    recordCases("turnstile-passes-without-click");
    const stuckOffer = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/stuck-checkbox-captcha` });
    assert.equal(stuckOffer.page.challenge?.status, "click-once");
    await call("click", { tabId: settleTab.id, target: offerSchema.parse(stuckOffer.raw).challenge.target });
    const stuckClick = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert.equal(
      stuckClick.page.challenge?.status,
      "needs-user",
      "A check that stayed after its click did not ask for a person.",
    );
    assert(stuckClick.ms < 10_000, `The read after the click waited too long: ${stuckClick.ms} ms.`);
    const stuckClickAgain = await readPage("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert.equal(stuckClickAgain.page.challenge?.status, "needs-user", "A document offered its click twice.");
    assert(stuckClickAgain.ms < 3_000, `A check that stayed after its click waited again: ${stuckClickAgain.ms} ms.`);
    measurements.stuckCheckboxSecondSnapshotMs = stuckClickAgain.ms;
    recordCases("challenge-click-once-per-document");

    phase("modal");
    const modal = await readPage("navigate", { tabId: settleTab.id, url: `${origin}/modal` });
    measurements.modalOutsideButtonInSnapshot = names(modal.page).includes("Outside");
    assert(names(modal.page).includes("Inside"), "The modal button is missing.");
    recordCases("snapshot-reads-modal");

    phase("evaluate-while-loading");
    const stillLoading = await readPage("navigate", {
      tabId: settleTab.id,
      url: `${origin}/pending-script`,
      timeoutMs: 1_000,
    });
    assert.equal(z.object({ loading: z.literal(true) }).safeParse(stillLoading.raw).success, true);
    const loadingEvaluateStarted = Date.now();
    const loadingEvaluate = await call("evaluate", {
      tabId: settleTab.id,
      expression: "(window.evaluations = (window.evaluations ?? 0) + 1, document.title)",
      timeoutMs: 3_000,
    });
    const loadingEvaluateMs = Date.now() - loadingEvaluateStarted;
    measurements.loadingEvaluateMs = loadingEvaluateMs;
    assert.equal(loadingEvaluate.success, true, `The evaluate on a loading page failed: ${text(loadingEvaluate)}`);
    assert.equal(JSON.parse(text(loadingEvaluate)), "Console");
    assert(
      loadingEvaluate.contentItems.some((item) => item.type === "inputText" && item.text.includes("still loading")),
      "The evaluate on a loading page did not say that the page still loads.",
    );
    assert(loadingEvaluateMs < 8_000, `The evaluate waited for the page: ${loadingEvaluateMs} ms.`);
    const keptStarted = Date.now();
    const kept = JSON.parse(
      text(await call("evaluate", { tabId: settleTab.id, expression: "[window.evaluations, document.readyState]" })),
    );
    const keptEvaluateMs = Date.now() - keptStarted;
    measurements.keptEvaluateMs = keptEvaluateMs;
    assert.deepEqual(kept, [1, "interactive"], "The evaluate stopped the page load or ran twice.");
    assert(keptEvaluateMs < 2_500, `A later evaluate waited for the same load again: ${keptEvaluateMs} ms.`);
    const loadingScript = await runScript({
      tabId: settleTab.id,
      finalSnapshot: false,
      script: `return await evaluate("document.title")`,
    });
    assert.equal(
      loadingScript.outcome.status,
      "completed",
      `The script evaluate failed: ${loadingScript.outcome.error}`,
    );
    assert.equal(loadingScript.outcome.value, "Console");
    assert(
      loadingScript.result.contentItems.some(
        (item) => item.type === "inputText" && item.text.includes("still loading"),
      ),
      "The script on a loading page did not say that the page still loads.",
    );
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/pending-script`, timeoutMs: 1_000 });
    const moving = await call("evaluate", {
      tabId: settleTab.id,
      expression: '(setTimeout(() => (location.href = "/slow-instances"), 1500), document.title)',
      timeoutMs: 6_000,
    });
    assert.equal(moving.success, true, `An evaluate that starts a slow navigation failed: ${text(moving)}`);
    const moved = JSON.parse(text(await call("evaluate", { tabId: settleTab.id, expression: "location.pathname" })));
    assert.equal(moved, "/slow-instances", "The wait for a loading page stopped the navigation that the page started.");
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/form` });
    const followed = await runScript({
      tabId: settleTab.id,
      finalSnapshot: false,
      script: `await evaluate(() => { location.href = "/late-rows"; return true; });
        return await evaluate(() => document.querySelector("#rows").textContent);`,
    });
    assert.equal(followed.outcome.value, "Order 1", `A script step read an unfinished page: ${followed.outcome.error}`);
    await readPage("navigate", { tabId: settleTab.id, url: `${origin}/form` });
    const leaving = await call("evaluate", {
      tabId: settleTab.id,
      expression: '(location.href = "/never-commit", document.title)',
      timeoutMs: 4_000,
    });
    assert.equal(leaving.success, false, `A navigation that did not arrive looked like a success: ${text(leaving)}`);
    assert.match(text(leaving), /the page that it opened did not arrive in time/u);
    const afterLeaving = await readPage("snapshot", { tabId: settleTab.id, image: "never" });
    assert.equal(afterLeaving.page.url, `${origin}/form`, "The stuck navigation left the page.");
    assert.equal(
      z.object({ loading: z.literal(false) }).safeParse(afterLeaving.raw).success,
      true,
      "The evaluate kept a navigation that never commits.",
    );
    const lastMoment = await call("evaluate", {
      tabId: settleTab.id,
      expression: `(() => {
        const end = performance.now() + 800;
        while (performance.now() < end);
        setTimeout(() => (location.href = "/never-commit"), 50);
        return document.title;
      })()`,
      timeoutMs: 900,
    });
    assert.equal(lastMoment.success, false, "A navigation in the last moment of an evaluate looked like a success.");
    const strayed = await runScript({
      tabId: settleTab.id,
      finalSnapshot: false,
      script: `await evaluate('(location.href = "/never-commit", true)', { timeoutMs: 2000 });
        return await evaluate("document.title");`,
    });
    assert.equal(
      strayed.outcome.status,
      "failed",
      "A script read the previous page after a navigation did not arrive.",
    );
    assert.equal(strayed.outcome.steps, 1);
    assert.match(String(strayed.outcome.error), /the page that it opened did not arrive in time/u);
    recordCases(
      "evaluate-returns-value-while-page-loads",
      "evaluate-keeps-page-loading",
      "evaluate-waits-once-per-loading-document",
      "evaluate-keeps-navigation-started-while-loading",
      "evaluate-waits-for-the-page-that-it-opens",
      "evaluate-reports-a-navigation-that-does-not-arrive",
      "evaluate-reports-a-navigation-in-its-last-moment",
      "script-stops-when-a-navigation-does-not-arrive",
      "script-evaluate-while-page-loads",
    );

    phase("site-memories");
    const siteSchema = z.object({
      siteMemories: z.array(z.object({ id: z.string(), site: z.string(), text: z.string() })).optional(),
    });
    const siteMemoriesOf = async (tool: string, args: DynamicToolCallParams["arguments"]) =>
      siteSchema.parse((await readPage(tool, args)).raw).siteMemories;
    siteMemoriesOn = true;
    turnId = "site-turn-1";
    const recalled = await siteMemoriesOf("navigate", { tabId: settleTab.id, url: `${origin}/form` });
    assert.deepEqual(
      recalled,
      [{ id: "memory-site", site: "127.0.0.1", text: "Search with the Search button, not Enter." }],
      "The snapshot did not show the memories of its site.",
    );
    assert.deepEqual(siteMemoryReads, [{ agentId: "fixture-agent", hostname: "127.0.0.1" }]);
    recordCases("snapshot-shows-site-memories");
    const again = await siteMemoriesOf("navigate", { tabId: settleTab.id, url: `${origin}/article` });
    assert.equal(again, undefined, "A second page of the same site showed its memories again in one turn.");
    recordCases("site-memories-once-per-turn");
    turnId = "site-turn-2";
    const nextTurn = await siteMemoriesOf("snapshot", { tabId: settleTab.id, image: "never", full: true });
    assert.equal(nextTurn?.length, 1, "A new turn did not show the site memories.");
    recordCases("site-memories-again-next-turn");
    siteMemoriesOn = false;
    turnId = "fixture-turn";
    await close(settleTab.id);

    phase("page-crash");
    const crashing = await open("/form");
    const gone = new Promise<void>((resolve) => crashing.contents.once("render-process-gone", () => resolve()));
    crashing.contents.forcefullyCrashRenderer();
    await gone;
    const recovered = await readPage("snapshot", { tabId: crashing.tab.id, image: "never", full: true });
    assert.equal(recovered.page.url, `${origin}/form`);
    assert(names(recovered.page).includes("Search"), "The crashed page did not load again.");
    assert(
      recovered.page.diagnostics?.some((item) => item.message.includes("The page crashed")),
      "The snapshot did not report the crash.",
    );
    recordCases("crashed-tab-reloads-on-next-call");

    await crashing.contents.executeJavaScript("delete window.fixtureFinish");
    const crashStarted = Date.now();
    const crashScript = runScript({
      tabId: crashing.tab.id,
      script: `
        await evaluate("new Promise((resolve) => { window.fixtureFinish = resolve; })");
        await click(role("button", "Search"));
      `,
    });
    await crashing.contents.executeJavaScript(
      "new Promise((resolve) => { const ready = () => (window.fixtureFinish ? resolve() : requestAnimationFrame(ready)); ready(); })",
    );
    crashing.contents.forcefullyCrashRenderer();
    const crashOutcome = await crashScript;
    assert.equal(crashOutcome.outcome.status, "page_crashed", crashOutcome.outcome.error);
    assert(crashOutcome.outcome.snapshot, "A crashed script returned no fresh snapshot.");
    assert.equal(await crashing.contents.executeJavaScript("window.clicks"), 0, "A step acted after the crash.");
    measurements.crashedScriptMs = Date.now() - crashStarted;
    assert(measurements.crashedScriptMs < 15_000, "A crashed script waited for its deadline.");
    recordCases("crashed-script-stops");

    const toolCrashStarted = Date.now();
    const pendingEvaluate = call("evaluate", {
      tabId: crashing.tab.id,
      expression: "new Promise((resolve) => { window.fixtureEvaluate = resolve; })",
      awaitPromise: true,
    });
    await crashing.contents.executeJavaScript(
      "new Promise((resolve) => { const ready = () => (window.fixtureEvaluate ? resolve() : requestAnimationFrame(ready)); ready(); })",
    );
    crashing.contents.forcefullyCrashRenderer();
    const crashedEvaluate = await pendingEvaluate;
    measurements.crashedToolMs = Date.now() - toolCrashStarted;
    assert.equal(crashedEvaluate.success, false, "A tool call on a crashed page did not fail.");
    assert(text(crashedEvaluate).includes("The page crashed"), text(crashedEvaluate));
    assert(measurements.crashedToolMs < 15_000, "A tool call on a crashed page waited for its deadline.");
    recordCases("crashed-tool-call-stops");
    await close(crashing.tab.id);

    phase("busy-page-after-navigation");
    const busy = await open("/form");
    const busyStarted = Date.now();
    const busyNavigate = await call("navigate", {
      tabId: busy.tab.id,
      url: `${origin}/busy-on-load`,
      timeoutMs: 3_000,
    });
    measurements.busyNavigateMs = Date.now() - busyStarted;
    assert.equal(busyNavigate.success, false, "A navigation to a page that never answers did not fail.");
    assert(text(busyNavigate).includes("OpenBot stopped the page"), text(busyNavigate));
    assert(busy.contents.isCrashed(), "The page that never answers kept its renderer.");
    assert(measurements.busyNavigateMs < 30_000, "Stopping the page that never answers took too long.");
    const afterBusy = await readPage("navigate", { tabId: busy.tab.id, url: `${origin}/form` });
    assert(names(afterBusy.page).includes("Search"), "The tab did not load a page after the stopped page.");
    recordCases("navigation-timeout-stops-busy-page", "tab-loads-after-busy-page-stops");
    await close(busy.tab.id);

    phase("slow-committed-page");
    const slow = await open("/form");
    const slowNavigate = await call("navigate", {
      tabId: slow.tab.id,
      url: `${origin}/slow-console`,
      timeoutMs: 1_000,
    });
    assert.equal(slowNavigate.success, true, text(slowNavigate));
    const slowPage = z
      .object({ url: z.string(), loading: z.boolean() })
      .parse(parseBrowserToolText(text(slowNavigate)));
    assert.equal(slowPage.url, `${origin}/slow-console`);
    assert.equal(slowPage.loading, true, "A committed page that still loads did not report loading.");
    const listed = await call("wait_for", { tabId: slow.tab.id, text: "Instances: vm-1", timeoutMs: 10_000 });
    assert.equal(listed.success, true, text(listed));
    recordCases("navigate-keeps-committed-page-loading", "committed-page-finishes-its-requests");
    const neverCommits = await call("navigate", {
      tabId: slow.tab.id,
      url: `${origin}/never-commit`,
      timeoutMs: 1_000,
    });
    assert.equal(neverCommits.success, false, "A navigation that never committed did not fail.");
    assert.equal(slow.contents.isLoading(), false, "A navigation that never committed kept loading.");
    recordCases("navigate-stops-uncommitted-page");
    await close(slow.tab.id);

    phase("tab-sleep");
    await runCauseEffect(host.destroy());
    const sleepy = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "sleep-tabs.json"), {
      tabSleep: { sweepMs: 50, awakeGraceMs: 0 },
    });
    browser = sleepy;
    const unloaded = (contents: Electron.WebContents) =>
      contents.isDestroyed()
        ? Promise.resolve()
        : new Promise<void>((resolve) => contents.once("destroyed", () => resolve()));
    const loaded: Electron.WebContents[] = [];
    let firstTabId: string | undefined;
    await runCauseEffect(sleepy.setVisible({ visible: true, bounds: { x: 0, y: 0, width: 800, height: 600 } }));
    for (const index of [1, 2, 3, 4, 5]) {
      const url = `${origin}/form?tab=${index}`;
      const tab = await runCauseEffect(sleepy.open(url, "fixture-thread", "fixture-agent"));
      firstTabId ??= tab.id;
      const contents = webContents.getAllWebContents().find((item) => !item.isDestroyed() && item.getURL() === url);
      assert(contents, `Missing contents of sleep tab ${index}.`);
      loaded.push(contents);
    }
    const [first, second, ...newest] = loaded;
    assert(first && second, "Missing sleep tabs.");
    await unloaded(first);
    assert(!second.isDestroyed() && newest.every((item) => !item.isDestroyed()), "A tab within the cap slept.");
    recordCases("idle-tabs-past-cap-sleep");

    assert(firstTabId, "Missing the first sleep tab.");
    const wokenResult = await runCauseEffect(
      sleepy.handleDynamicTool(params("snapshot", { tabId: firstTabId, image: "never" })),
    );
    const woken = snapshotSchema.parse(parseBrowserToolText(text(wokenResult)));
    assert.equal(woken.url, `${origin}/form?tab=1`, "A slept tab did not load its page again.");
    const unloadNote = (result: DynamicToolResult) =>
      result.contentItems.some((item) => item.type === "inputText" && item.text.includes("unloaded to free memory"));
    assert(unloadNote(wokenResult), "A woken tab did not tell the agent that its page was unloaded.");
    assert(
      !unloadNote(
        await runCauseEffect(sleepy.handleDynamicTool(params("snapshot", { tabId: firstTabId, image: "never" }))),
      ),
      "The unload note came again on the next call.",
    );
    recordCases("slept-tab-tells-agent-once");
    await unloaded(second);
    assert(
      newest.every((item) => !item.isDestroyed()),
      "A tab within the cap slept after another tab woke.",
    );
    recordCases("slept-tab-wakes-on-next-call");

    const openSleepTab = async (path: string) => {
      const url = `${origin}${path}`;
      const tab = await runCauseEffect(sleepy.open(url, "fixture-thread", "fixture-agent"));
      const contents = webContents.getAllWebContents().find((item) => !item.isDestroyed() && item.getURL() === url);
      assert(contents, `Missing contents of ${path}.`);
      return { tab, contents };
    };
    const draft = await openSleepTab("/draft");
    const typedDraft = await runCauseEffect(
      sleepy.handleDynamicTool(
        params("type", { tabId: draft.tab.id, target: { kind: "css", selector: "#draft" }, text: "Unsent post" }),
      ),
    );
    assert.equal(typedDraft.success, true, text(typedDraft));
    const typedQuery = await runCauseEffect(
      sleepy.handleDynamicTool(
        params("type", { tabId: draft.tab.id, target: { kind: "css", selector: "#query" }, text: "group rules" }),
      ),
    );
    assert.equal(typedQuery.success, true, text(typedQuery));
    const later: Electron.WebContents[] = [];
    for (const index of [1, 2, 3, 4, 5, 6]) later.push((await openSleepTab(`/form?later=${index}`)).contents);
    const [firstLater, secondLater] = later;
    assert(firstLater && secondLater, "Missing later sleep tabs.");
    await unloaded(firstLater);
    await unloaded(secondLater);
    assert(!draft.contents.isDestroyed(), "A tab with unsent text slept.");
    assert.equal(
      await draft.contents.executeJavaScript("document.querySelector('#draft').textContent"),
      "Unsent post",
      "A tab with unsent text lost its text.",
    );
    assert.equal(
      await draft.contents.executeJavaScript(
        "Object.getOwnPropertyNames(globalThis).some((name) => name.toLowerCase().includes('openbot'))",
      ),
      false,
      "The page can see the edit watcher.",
    );
    recordCases("tab-with-unsent-text-stays-loaded", "page-cannot-see-the-edit-watcher");
    await draft.contents.executeJavaScript("document.querySelector('#draft').textContent = ''");
    await unloaded(draft.contents);
    recordCases("tab-sleeps-after-its-text-is-cleared", "search-text-does-not-keep-a-tab-loaded");

    const report = {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      cases,
      measurements,
      scope:
        "Owned hidden native process, temporary profile, and loopback pages. BrowserHost.handleDynamicTool for run_script. No provider calls.",
    };
    await writeFixtureReport(reportPath, report);
  } catch (error) {
    process.stderr.write(`Browser steps fixture failed in ${currentPhase()}: ${redactText(String(error))}\n`);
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

const PAGES: Record<string, string> = {
  "/jump-menu": `<!doctype html><meta charset="utf-8"><title>Jump menu</title>
    <select id="jump" aria-label="Jump" onchange="location.assign('/jump-target?to=' + this.value)">
      <option value="">Pick</option><option value="ca">Canada</option><option value="cl">Chile</option><option value="de">Germany</option>
    </select>`,
  "/jump-target": `<!doctype html><meta charset="utf-8"><title>Jump target</title><h1>Jump target</h1>`,
  "/draft": `<!doctype html><meta charset="utf-8"><title>Draft</title>
    <form role="search"><input id="query" aria-label="Search"></form>
    <div id="draft" contenteditable="true" role="textbox" aria-label="Post"></div>`,
  "/busy-on-load": `<!doctype html><meta charset="utf-8"><title>Busy</title><script>for (;;) {}</script>`,
  "/postback": `<!doctype html><meta charset="utf-8"><title>Postback</title>
    <form action="/postback"><label>Country <select id="country" name="country" onchange="setTimeout(() => this.form.submit(), 0)">
      <option value="">Pick a country</option><option value="ca">Canada</option><option value="de">Germany</option>
    </select></label></form>
    <p id="posted"></p>
    <script>
      const chosen = new URLSearchParams(location.search).get("country") ?? "";
      document.querySelector("#country").value = chosen;
      document.querySelector("#posted").textContent = "Posted " + chosen;
    </script>`,
  "/skeleton": `<!doctype html><meta charset="utf-8"><title>Skeleton</title>
    <main><div class="skeleton" aria-busy="true" style="width:240px;height:40px;background:#ddd"></div></main>
    <script>
      setTimeout(() => {
        document.querySelector("main").innerHTML = "<button type='button'>Loaded</button>";
      }, 1200);
    </script>`,
  "/late-rows": `<!doctype html><meta charset="utf-8"><title>Orders</title>
    <main>Starting</main><script defer src="/late-rows.js"></script>`,
  "/pending-script": `<!doctype html><meta charset="utf-8"><title>Console</title>
    <main>New message</main><script defer src="/stalled-image"></script>`,
  "/slow-console": `<!doctype html><meta charset="utf-8"><title>Console</title>
    <header>Console header</header><main id="list">Loading instances</main>
    <img src="/stalled-image" alt="">
    <script>
      fetch("/slow-instances")
        .then((response) => response.text())
        .then((list) => (document.querySelector("#list").textContent = list))
        .catch(() => (document.querySelector("#list").textContent = "Instances failed"));
    </script>`,
  "/stuck-skeleton": `<!doctype html><meta charset="utf-8"><title>Stuck</title>
    <div class="skeleton" style="width:240px;height:40px;background:#ddd"></div><button type="button">Stay</button>`,
  "/challenge": `<!doctype html><meta charset="utf-8"><title>Just a moment...</title>
    <div id="challenge-running">Checking your browser before accessing the site.</div>
    <script>setTimeout(() => location.replace("/form"), 3000);</script>`,
  "/long-challenge": `<!doctype html><meta charset="utf-8"><title>Just a moment...</title>
    <script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=fixture"></script>
    <p>Verifying the security of your connection.</p>
    <div role="dialog"><p>${"This site uses cookies to improve your experience. ".repeat(200)}</p></div>
    <script>setTimeout(() => location.replace("/form"), 3000);</script>`,
  "/akamai-challenge": `<!doctype html><meta charset="utf-8"><title>Challenge Validation</title>
    <div class="sec-container"><div id="sec-if-cpt-container"><p>Your request is being processed.</p>
    <iframe id="sec-cpt-if" style="width:400px;height:240px;border:0"></iframe></div></div>
    <script>setTimeout(() => location.replace("/form"), 3000);</script>`,
  "/akamai-leftover": `<!doctype html><meta charset="utf-8"><title>Mail</title>
    <nav>Inbox Sent Drafts</nav><label>Search<input value="Construcenter"></label>
    <p>No messages match your search.</p>
    <div id="sec-container" style="display:none"><div id="sec-if-cpt-container"><iframe id="sec-cpt-if"></iframe></div></div>`,
  "/redirect-during-read": `<!doctype html><meta charset="utf-8"><title>Redirect</title><p>One moment.</p>
    <script>setTimeout(() => location.replace("/form"), 100);</script>`,
  "/stuck-challenge": `<!doctype html><meta charset="utf-8"><title>Just a moment...</title>
    <div id="challenge-running">Checking your browser before accessing the site.</div>`,
  "/captcha": `<!doctype html><meta charset="utf-8"><title>Security check</title>
    <p>Please complete the security check to continue.</p>
    <iframe src="/hcaptcha.com/checkbox" style="width:300px;height:80px"></iframe>`,
  "/access-denied": `<!doctype html><meta charset="utf-8"><title>Access denied</title>
    <h1>You need access</h1><p>Request access, or switch to an account with access.</p>
    <button type="button">Request access</button>`,
  "/hcaptcha.com/checkbox": `<!doctype html><meta charset="utf-8"><label><input type="checkbox">I am human</label>`,
  "/checkbox-captcha": checkboxCaptchaPage(true),
  "/stuck-checkbox-captcha": checkboxCaptchaPage(false),
  "/shadow-checkbox-captcha": checkboxCaptchaPage(true, true),
  "/self-passing-turnstile": checkboxCaptchaPage(false, false, true),
  "/challenges.cloudflare.com/turnstile": `<!doctype html><meta charset="utf-8">
    <body style="margin:0"><label style="display:block;height:65px;padding-left:16px">
    <input type="checkbox" style="margin-top:20px">Verify you are human</label>
    <script>document.addEventListener("click", () => parent.postMessage("turnstile-click", "*"));</script></body>`,
  "/article": `<!doctype html><meta charset="utf-8"><title>Article</title><h1>Article</h1>
    <p>${"This article explains how a captcha asks you to verify you are human. ".repeat(40)}</p>`,
  "/modal": `<!doctype html><meta charset="utf-8"><title>Modal</title>
    <button type="button">Outside</button>
    <dialog><p>Confirm</p><button type="button">Inside</button></dialog>
    <script>document.querySelector("dialog").showModal();</script>`,
};

function checkboxCaptchaPage(passes: boolean, shadow = false, selfPass = false): string {
  const frame = `<iframe src="/challenges.cloudflare.com/turnstile" style="width:300px;height:65px;border:0"></iframe>`;
  return `<!doctype html><meta charset="utf-8"><title>Security check</title>
    <p>Verify you are human to continue.</p>
    <form><div><div id="widget">${shadow ? "" : frame}</div>
    <input type="hidden" name="cf-turnstile-response" value=""></div></form>
    <script>
      if (${shadow}) document.querySelector("#widget").attachShadow({ mode: "closed" }).innerHTML = ${JSON.stringify(frame)};
      if (${selfPass})
        setTimeout(() => (document.querySelector("[name=cf-turnstile-response]").value = "fixture-token"), 1500);
      addEventListener("message", (event) => {
        if (${passes} && event.data === "turnstile-click")
          document.querySelector("[name=cf-turnstile-response]").value = "fixture-token";
      });
    </script>`;
}

function formPage(): string {
  return `<!doctype html><meta charset="utf-8"><title>Form</title>
    <label>Query<input id="query"></label><button type="button">Search</button><div id="out"></div>
    <script>
      window.clicks = 0;
      document.querySelector("button").addEventListener("click", () => {
        window.clicks += 1;
        document.querySelector("#out").textContent = "Result: " + document.querySelector("#query").value;
      });
    </script>`;
}

function listPage(page: number): string {
  const items = [1, 2, 3].map((item) => `<li>item-${page}-${item}</li>`).join("");
  const next = page < 3 ? `<a class="next" href="/list?page=${page + 1}">Next</a>` : "";
  return `<!doctype html><meta charset="utf-8"><title>List ${page}</title><ul>${items}</ul>${next}`;
}
