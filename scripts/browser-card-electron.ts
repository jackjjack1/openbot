import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { app, type BrowserWindow, type WebContents, type WebFrameMain, webContents } from "electron";
import { z } from "zod";
import { BrowserHost } from "../src/backend/browser-host";
import { type BrowserCardFill, type BrowserCardVault, cardFillKey } from "../src/backend/browser-tool-actions";
import { BROWSER_DYNAMIC_TOOLS } from "../src/backend/browser-tools";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { DynamicToolCallParams, DynamicToolResult } from "../src/backend/protocol";
import type { VaultCardSecret } from "../src/backend/vault-items";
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

const CARD: VaultCardSecret = {
  number: "4242424242424242",
  securityCode: "737",
  expMonth: 3,
  expYear: 2030,
  nameOnCard: "Ada Lovelace",
};
const CARD_ID = "card-fixture";
const CHECKOUT = "https://checkout.openbot.test";
const SCRIPTED = "https://scripted.openbot.test";
const SHOP = "https://shop.openbot.test";
const PAYMENTS = "https://payments.cardfixture.test";

const snapshotSchema = z.object({
  tabId: z.string(),
  revision: z.number(),
  title: z.string(),
  elements: z.array(z.object({ ref: z.string(), name: z.string(), tag: z.string().optional() })),
});
const fillSchema = z.object({
  filled: z.array(z.string()),
  unconfirmed: z.array(z.string()).optional(),
  snapshot: snapshotSchema.omit({ elements: true }),
});

const { cases, phase, recordCases, currentPhase } = fixtureProgress(runId);
const formats: Record<string, string> = {};
let sequence = 0;

function checkoutForm(kind: "selects" | "expiry", method = "post"): string {
  const months = Array.from(
    { length: 12 },
    (_, index) =>
      `<option value="${String(index + 1).padStart(2, "0")}">${String(index + 1).padStart(2, "0")} - ${new Date(Date.UTC(2000, index, 1)).toLocaleString("en", { month: "long", timeZone: "UTC" })}</option>`,
  ).join("");
  const years = Array.from({ length: 10 }, (_, index) => `<option>${2026 + index}</option>`).join("");
  return `<form method="${method}" action="/pay">
    ${kind === "selects" ? '<label>Name on card<input id="name" autocomplete="cc-name"></label>' : ""}
    <label>Card number<input id="number" inputmode="numeric" autocomplete="cc-number"></label>
    <label>Security code<input id="code" inputmode="numeric" autocomplete="cc-csc"></label>
    ${
      kind === "selects"
        ? `<label>Expiry month<select id="month"><option value="">Month</option>${months}</select></label>
    <label>Expiry year<select id="year"><option value="">Year</option>${years}</select></label>`
        : '<label>Expiry date<input id="expiry" placeholder="MM / YY"></label>'
    }
    <button type="button">Pay</button>
  </form>
  <script>
  document.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement) event.target.dataset.trusted = String(event.isTrusted);
    if (event.target.id === 'number') document.title = 'Card ' + event.target.value;
  });
  </script>`;
}

function page(body: string): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><title>Checkout</title></head><body>${body}</body></html>`,
    {
      headers: { "Content-Type": "text/html" },
    },
  );
}

const server = createServer((_request, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<!doctype html><title>Checkout</title>${checkoutForm("selects")}`);
});

let browser: BrowserHost | undefined;
let window: BrowserWindow | undefined;

void launchFixture(fixtureRoot, main);

async function main(): Promise<void> {
  phase("entry-start");
  try {
    const fixturePort = await listenOnLoopback(server);
    const httpOrigin = `http://127.0.0.1:${fixturePort}`;
    await app.whenReady();
    window = hiddenFixtureWindow();
    browser = new BrowserHost(window, join(fixtureRoot, "downloads"), join(fixtureRoot, "tabs.json"));
    const host = browser;

    phase("https-fixtures");
    const seed = await runCauseEffect(host.open(`${httpOrigin}/seed`, "card-thread", "card-agent"));
    const seedContents = webContents.getAllWebContents().find((contents) => contents.getURL() === seed.url);
    assert(seedContents, "Missing fixture session.");
    const protocol = seedContents.session.protocol;
    protocol.handle("https", (request) => {
      const url = new URL(request.url);
      if (url.origin === PAYMENTS) return page(checkoutForm("expiry"));
      if (url.origin !== CHECKOUT && url.origin !== SCRIPTED && url.origin !== SHOP)
        return new Response("Not found", { status: 404 });
      if (url.pathname === "/framed")
        return page(
          `<label>Name on card<input id="name" autocomplete="cc-name"></label><iframe title="Card frame" src="${PAYMENTS}/fields" width="500" height="300"></iframe>`,
        );
      if (url.pathname === "/get") return page(checkoutForm("selects", "get"));
      if (url.pathname === "/next") return page("<h1>Order placed</h1>");
      return page(checkoutForm("selects"));
    });
    await runCauseEffect(host.close(seed.id));

    const params = (tool: string, args: DynamicToolCallParams["arguments"]): DynamicToolCallParams => ({
      namespace: "openbot_browser",
      tool,
      arguments: args,
      ownerAgentId: "card-agent",
      threadId: "card-thread",
      turnId: "card-turn",
      callId: `card-${++sequence}`,
    });
    const approvedSites = new Map<string, Set<string>>();
    const approvals: Array<{ page: string; frames: readonly string[] }> = [];
    const charges: Array<{ amountCents: number | null; item: string }> = [];
    const notices: string[] = [];
    let ownerAnswer = true;
    let limitCents = 0;
    let approvedFill: string | null = null;
    const cardVault: BrowserCardVault = {
      secret: (cardId) => (cardId === CARD_ID ? CARD : null),
      allow: (fill: BrowserCardFill, alreadyCharged) =>
        Effect.sync(() => {
          if (!fill.frames.every((frame) => approvedSites.get(fill.page)?.has(frame))) return false;
          if (alreadyCharged) return true;
          const withinLimit = fill.amountCents !== null && fill.amountCents <= limitCents;
          if (!withinLimit && approvedFill !== cardFillKey(fill)) return false;
          approvedFill = null;
          charges.push({ amountCents: fill.amountCents, item: fill.item });
          return true;
        }),
      charged: ({ item }) => notices.push(item),
      approve: (fill) =>
        Effect.sync(() => {
          const { page, frames } = fill;
          approvals.push({ page, frames });
          if (!ownerAnswer) return false;
          approvedSites.set(page, new Set([...(approvedSites.get(page) ?? []), ...frames]));
          approvedFill = cardFillKey(fill);
          return true;
        }),
    };
    const call = (tool: string, args: DynamicToolCallParams["arguments"]) =>
      runCauseEffect(host.handleDynamicTool(params(tool, args), { cardVault }));
    const text = (result: DynamicToolResult) =>
      result.contentItems.map((item) => (item.type === "inputText" ? item.text : "")).join("\n");
    const failure = (result: DynamicToolResult) => {
      assert(!result.success, "The call succeeded where a refusal was expected.");
      return text(result);
    };
    const assertHidden = (value: string, where: string) => {
      assert(!/4242[\s.-]*4242[\s.-]*4242[\s.-]*4242/u.test(value), `The card number is in ${where}.`);
      assert(!/(?<![0-9])737(?![0-9])/u.test(value), `The security code is in ${where}.`);
    };
    const contentsOf = (url: string) => {
      const contents = webContents.getAllWebContents().find((item) => !item.isDestroyed() && item.getURL() === url);
      assert(contents, "Missing fixture contents.");
      return contents;
    };
    const loaded = async (contents: WebContents, frames = 1) => {
      for (;;) {
        const ready = await Promise.all(
          contents.mainFrame.framesInSubtree.map((frame) =>
            frame.executeJavaScript("document.readyState === 'complete'").catch(() => false),
          ),
        );
        if (ready.length >= frames && ready.every(Boolean)) return;
        await new Promise<void>((resolve) => contents.once("did-frame-finish-load", () => resolve()));
      }
    };
    const open = async (url: string, frames = 1) => {
      const opened = await call("open", { url: `${url}${url.includes("?") ? "&" : "?"}n=${++sequence}` });
      assert(opened.success, "Fixture tab did not open.");
      const tab = z.object({ tabId: z.string(), url: z.string() }).parse(JSON.parse(text(opened)));
      const contents = contentsOf(tab.url);
      await loaded(contents, frames);
      return { tabId: tab.tabId, contents };
    };
    const snapshot = async (tabId: string) => {
      const result = await call("snapshot", { tabId, image: "never", full: true });
      assert(result.success, "Fixture snapshot failed.");
      assertHidden(text(result), "a snapshot");
      return snapshotSchema.parse(parseBrowserToolText(text(result)));
    };
    const ref = (current: z.infer<typeof snapshotSchema>, name: string) => {
      const element = current.elements.find((item) => item.name === name);
      assert(element, `The ${name} field is not in the snapshot.`);
      return { kind: "ref", ref: element.ref, revision: current.revision };
    };
    const fieldValues = z.record(z.string(), z.object({ value: z.string(), trusted: z.string().nullable() }));
    const values = async (frame: WebContents | WebFrameMain) =>
      fieldValues.parse(
        await frame.executeJavaScript(
          "Object.fromEntries([...document.querySelectorAll('input, select')].map((field) => [field.id, { value: field.value, trusted: field.dataset.trusted ?? null }]))",
        ),
      );

    assert(
      BROWSER_DYNAMIC_TOOLS.some((namespace) =>
        ["fill_card", "list_vault_items"].every((name) => namespace.tools.some((tool) => tool.name === name)),
      ),
      "The tool catalog lacks fill_card or list_vault_items.",
    );
    recordCases("catalog");

    phase("main-frame-fill");
    const main = await open(`${CHECKOUT}/checkout`);
    const before = await snapshot(main.tabId);
    const mainTargets = {
      number: ref(before, "Card number"),
      securityCode: ref(before, "Security code"),
      expMonth: ref(before, "Expiry month"),
      expYear: ref(before, "Expiry year"),
      nameOnCard: ref(before, "Name on card"),
    };
    const recording = await call("recording_start", { tabId: main.tabId });
    assert(recording.success, `Recording did not start: ${text(recording)}`);
    ownerAnswer = false;
    const declined = await call("fill_card", { tabId: main.tabId, cardId: CARD_ID, targets: mainTargets });
    assert(failure(declined).includes("did not approve"), "A declined fill was not refused.");
    assert.equal((await values(main.contents)).number?.value, "", "A declined fill typed the number.");
    const kept = await call("recording_stop", { tabId: main.tabId });
    assert(!text(kept).includes("not being recorded"), "A declined fill discarded the recording.");
    assert.deepEqual(approvals, [{ page: CHECKOUT, frames: [CHECKOUT] }], "The approval did not name the page.");
    ownerAnswer = true;
    const mainFill = await call("fill_card", { tabId: main.tabId, cardId: CARD_ID, targets: mainTargets });
    assert(mainFill.success, `Main-frame fill failed: ${redactText(text(mainFill))}`);
    assert.equal(approvals.length, 2, "The approved fill did not ask the owner once.");
    assertHidden(text(mainFill), "the fill result");
    const mainResult = fillSchema.parse(parseBrowserToolText(text(mainFill)));
    assert.deepEqual(
      [...mainResult.filled].sort(),
      ["expMonth", "expYear", "nameOnCard", "number", "securityCode"],
      "The fill result does not name each field.",
    );
    assert.equal(mainResult.unconfirmed, undefined, "A main-frame field did not hold its value.");
    const mainValues = await values(main.contents);
    assert.equal(mainValues.number?.value, CARD.number, "The number did not arrive.");
    assert.equal(mainValues.code?.value, CARD.securityCode, "The security code did not arrive.");
    assert.equal(mainValues.name?.value, CARD.nameOnCard, "The name did not arrive.");
    assert.equal(mainValues.month?.value, "03", "The month option is wrong.");
    assert.equal(mainValues.year?.value, "2030", "The year option is wrong.");
    assert.equal(mainValues.number?.trusted, "true", "The number input was not native.");
    formats.selects = `${mainValues.month?.value}/${mainValues.year?.value}`;
    recordCases(
      "approval-declined-types-nothing",
      "approval-declined-keeps-recording",
      "approval-names-page",
      "main-frame-fill",
      "result-names-fields-only",
      "native-input",
      "select-month-year",
    );

    phase("scrub");
    const after = await snapshot(main.tabId);
    assert(after.title.includes("•••• 4242"), "The snapshot title was not scrubbed.");
    const tabs = await call("list_tabs", {});
    assertHidden(text(tabs), "list_tabs");
    const revealing = await call("click", {
      tabId: main.tabId,
      target: { kind: "text", text: CARD.number },
    });
    assert(failure(revealing).includes("cannot name a filled card value"), "A revealing target was not refused.");
    const revealingWait = await call("wait_for", { tabId: main.tabId, text: CARD.securityCode, timeoutMs: 200 });
    assert(failure(revealingWait).includes("filled card value"), "A revealing wait was not refused.");
    recordCases("snapshot-scrub", "list-tabs-scrub", "revealing-target-refused");

    phase("capture-gates");
    assert(failure(await call("screenshot", { tabId: main.tabId })).includes("filled card"), "Screenshot ran.");
    assert(
      failure(await call("snapshot", { tabId: main.tabId, image: "always" })).includes("filled card"),
      "A snapshot image was taken.",
    );
    const auto = await call("snapshot", { tabId: main.tabId, image: "auto" });
    assert(
      auto.success && auto.contentItems.every((item) => item.type !== "inputImage"),
      "An automatic snapshot image was taken.",
    );
    assert(
      failure(await call("evaluate", { tabId: main.tabId, expression: "1" })).includes("unavailable"),
      "Evaluation ran.",
    );
    assert(failure(await call("recording_start", { tabId: main.tabId })).includes("unavailable"), "Recording started.");
    const preview = await runCauseEffect(host.capturePreview(main.tabId)).then(
      () => "captured",
      (error: unknown) => String(error),
    );
    assert(preview.includes("filled card"), "A preview was captured.");
    recordCases(
      "screenshot-refused",
      "snapshot-image-refused",
      "evaluate-refused",
      "recording-refused",
      "preview-refused",
    );

    phase("navigation-clears");
    const navigated = await call("navigate", { tabId: main.tabId, url: `${CHECKOUT}/next` });
    assert(navigated.success, "Navigation failed.");
    const shot = await call("screenshot", { tabId: main.tabId });
    assert(shot.success, "Screenshot stayed blocked after navigation.");
    recordCases("navigation-clears-gates");

    phase("payment-frame-fill");
    const framed = await open(`${SHOP}/framed`, 2);
    const paymentFrame = framed.contents.mainFrame.framesInSubtree.find((frame) => frame.origin === PAYMENTS);
    assert(paymentFrame, "The payment frame did not load.");
    const outOfProcess = paymentFrame.processId !== framed.contents.mainFrame.processId;
    const framedSnapshot = await snapshot(framed.tabId);
    const frameFill = await call("fill_card", {
      tabId: framed.tabId,
      cardId: CARD_ID,
      targets: {
        number: ref(framedSnapshot, "Card number"),
        securityCode: ref(framedSnapshot, "Security code"),
        expiry: ref(framedSnapshot, "Expiry date"),
        nameOnCard: ref(framedSnapshot, "Name on card"),
      },
    });
    assert(frameFill.success, `Payment-frame fill failed: ${redactText(text(frameFill))}`);
    assert.deepEqual(
      approvals.at(-1),
      { page: SHOP, frames: [PAYMENTS, SHOP] },
      "The approval did not name the page and each frame origin.",
    );
    assertHidden(text(frameFill), "the frame fill result");
    const frameValues = await values(paymentFrame);
    assert.equal(frameValues.number?.value, CARD.number, "The number did not reach the payment frame.");
    assert.equal(frameValues.code?.value, CARD.securityCode, "The security code did not reach the payment frame.");
    assert.equal(frameValues.expiry?.value, "03 / 30", "The expiry does not follow the placeholder.");
    assert.equal(frameValues.number?.trusted, "true", "The frame number input was not native.");
    assert.equal((await values(framed.contents)).name?.value, CARD.nameOnCard, "The name did not arrive.");
    formats.placeholder = String(frameValues.expiry?.value);
    const asked = approvals.length;
    const refill = await call("fill_card", {
      tabId: framed.tabId,
      cardId: CARD_ID,
      targets: { number: ref(await snapshot(framed.tabId), "Card number") },
    });
    assert(refill.success, `The approved site was refused: ${redactText(text(refill))}`);
    assert.equal(approvals.length, asked + 1, "A second fill with no amount did not ask the owner.");
    recordCases("payment-frame-fill", "expiry-placeholder-format", "approval-frames-named", "no-amount-refill-asks");
    await runCauseEffect(host.close(framed.tabId));

    phase("card-limit");
    limitCents = 3_890;
    const paid = await open(`${CHECKOUT}/checkout`);
    const pay = async (amountUsd: number, item: string) => {
      const result = await call("fill_card", {
        tabId: paid.tabId,
        cardId: CARD_ID,
        targets: { number: ref(await snapshot(paid.tabId), "Card number") },
        payment: { amountUsd, item },
      });
      assert(result.success, `The payment fill failed: ${redactText(text(result))}`);
    };
    const askedBefore = approvals.length;
    charges.length = 0;
    notices.length = 0;
    await pay(38.9, "Printer paper");
    assert.equal(approvals.length, askedBefore, "A payment within the limit asked the owner.");
    assert.deepEqual(charges, [{ amountCents: 3_890, item: "Printer paper" }], "The amount did not become cents.");
    await pay(38.9, "Printer paper");
    assert.equal(charges.length, 1, "A second fill of the same payment was charged again.");
    assert.deepEqual(notices, ["Printer paper"], "The payment was not told once.");
    await paid.contents.mainFrame.executeJavaScript(
      "(() => { const field = document.getElementById('number'); field.replaceWith(field.cloneNode()); })()",
    );
    await pay(38.9, "Printer paper");
    assert.equal(charges.length, 2, "The same payment in a new form of the page was not charged.");
    const moved = new Promise<void>((resolve) => paid.contents.once("did-navigate-in-page", () => resolve()));
    await paid.contents.mainFrame.executeJavaScript("history.pushState(null, '', '/checkout?order=2')");
    await moved;
    await pay(38.9, "Printer paper");
    assert.equal(charges.length, 3, "The same payment after an address change was not charged.");
    assert.equal(approvals.length, askedBefore, "A new payment within the limit asked the owner.");
    await pay(38.901, "Printer paper, 6 packs");
    assert.equal(approvals.length, askedBefore + 1, "A payment above the limit did not ask the owner.");
    assert.deepEqual(charges.at(-1), { amountCents: 3_891, item: "Printer paper, 6 packs" });
    const noAmount = await call("fill_card", {
      tabId: paid.tabId,
      cardId: CARD_ID,
      targets: { number: ref(await snapshot(paid.tabId), "Card number") },
    });
    assert(noAmount.success, `The fill with no amount failed: ${redactText(text(noAmount))}`);
    assert.equal(approvals.length, askedBefore + 2, "A fill with no amount did not ask the owner.");
    await paid.contents.mainFrame.executeJavaScript(
      "document.getElementById('number').addEventListener('input', () => document.getElementById('code')?.remove(), { once: true })",
    );
    charges.length = 0;
    notices.length = 0;
    const stopped = await snapshot(paid.tabId);
    const interrupted = await call("fill_card", {
      tabId: paid.tabId,
      cardId: CARD_ID,
      targets: { number: ref(stopped, "Card number"), securityCode: ref(stopped, "Security code") },
      payment: { amountUsd: 10, item: "Envelopes" },
    });
    assert(failure(interrupted).includes("Card fill stopped"), "A fill with a removed field did not stop.");
    assert.equal(charges.length, 1, "The stopped fill was not charged.");
    assert.deepEqual(notices, ["Envelopes"], "The charge of a stopped fill was not told.");
    await pay(10, "Envelopes");
    assert.equal(charges.length, 1, "The retry of a stopped fill was charged again.");
    assert.deepEqual(notices, ["Envelopes"], "The retry of a stopped fill was told again.");
    recordCases(
      "stopped-fill-told",
      "limit-no-ask",
      "same-payment-charged-once",
      "new-form-charged-again",
      "new-address-charged-again",
      "over-limit-asks",
      "no-amount-asks",
    );
    await runCauseEffect(host.close(paid.tabId));

    phase("refusals");
    const unknown = await call("fill_card", {
      tabId: main.tabId,
      cardId: "card-missing",
      targets: { number: { kind: "css", selector: "#number" } },
    });
    assert(failure(unknown).includes("No saved card"), "An unknown card was not refused.");
    const plain = await open(`${httpOrigin}/checkout`);
    const plainSnapshot = await snapshot(plain.tabId);
    const insecure = await call("fill_card", {
      tabId: plain.tabId,
      cardId: CARD_ID,
      targets: { number: ref(plainSnapshot, "Card number") },
    });
    assert(failure(insecure).includes("HTTPS"), "An HTTP page was not refused.");
    assert.equal((await values(plain.contents)).number?.value, "", "The HTTP page received the number.");
    const get = await open(`${SHOP}/get`);
    const getSnapshot = await snapshot(get.tabId);
    const getFill = await call("fill_card", {
      tabId: get.tabId,
      cardId: CARD_ID,
      targets: { number: ref(getSnapshot, "Card number") },
    });
    assert(failure(getFill).includes("page address"), "A GET form was not refused.");
    const scripted = await open(`${SCRIPTED}/checkout`);
    assert((await call("evaluate", { tabId: scripted.tabId, expression: "1" })).success, "Evaluation failed.");
    const scriptedSnapshot = await snapshot(scripted.tabId);
    const scriptedFill = await call("fill_card", {
      tabId: scripted.tabId,
      cardId: CARD_ID,
      targets: { number: ref(scriptedSnapshot, "Card number") },
    });
    assert(failure(scriptedFill).includes("evaluate"), "A scripted site was not refused.");
    assert.equal((await values(scripted.contents)).number?.value, "", "The scripted page received the number.");
    recordCases("unknown-card-refused", "http-refused", "get-form-refused", "scripted-origin-refused");

    protocol.unhandle("https");
    const report = {
      status: "passed",
      runId,
      sourceSha: argument("source-sha"),
      harnessRuntime: argument("harness-runtime"),
      bunVersion: argument("bun-version"),
      electron: process.versions.electron,
      cases,
      paymentFrameOutOfProcess: outOfProcess,
      expiryFormats: formats,
      scope: "Owned hidden native process, temporary profile, synthetic HTTPS pages and a test card number.",
    };
    assertHidden(JSON.stringify(report), "the report");
    await writeFixtureReport(reportPath, report);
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
    app.exit(Number(process.exitCode ?? 0));
  }
}
