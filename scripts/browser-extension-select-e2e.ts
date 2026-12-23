import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import {
  CLIENT_BROWSER_CAPABILITY,
  CLIENT_BROWSER_ROUTES,
  type ClientBrowserCommand,
} from "@openbot/contracts/team-protocol/client-browser-v1";
import { chromium, type Worker } from "playwright-core";
import { decodeAsks } from "../apps/browser-extension/src/client-browser-messages";

const NAME = "browser-extension-select-e2e";
const OUT = resolve(import.meta.dirname, `../.openbot-build/${NAME}`);
const EXTENSION = resolve(OUT, "extension");
const SOURCE = resolve(import.meta.dirname, "../apps/browser-extension/src");
const run = crypto.randomUUID().slice(0, 6);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(EXTENSION, { recursive: true });

const entry = resolve(OUT, "entry.ts");
writeFileSync(
  entry,
  `import { runCommand } from ${JSON.stringify(resolve(SOURCE, "client-browser-executor.ts"))};
import { startClientBrowser } from ${JSON.stringify(resolve(SOURCE, "client-browser-worker.ts"))};
startClientBrowser({
  panelOpen: () => true,
  panelWindows: () => [],
  ensureOffscreen: async () => undefined,
  closeOffscreenIfIdle: async () => undefined,
});
const asks = [];
Object.assign(globalThis, {
  asks,
  run: (command) =>
    runCommand(command, {
      groupId: null,
      allow: async (kind, url, detail) => { asks.push({ kind, url, detail, action: command.kind }); },
      addToGroup: async () => undefined,
      watchDownloads: async (_url, _allowed, action) => ({ value: await action(), downloads: [] }),
      labels: { working: "Select test", takeOver: "Take over", userControl: "You control this page", done: "Done" },
    }),
});
`,
);
const define = { "import.meta.env": "{}" };
const built = await Bun.build({
  entrypoints: [entry],
  outdir: EXTENSION,
  naming: "background.js",
  target: "browser",
  define,
});
assert.ok(built.success, built.logs.map(String).join("\n"));
const linkEntry = resolve(OUT, "link.ts");
writeFileSync(
  linkEntry,
  `import { createClientBrowserLink } from ${JSON.stringify(resolve(SOURCE, "client-browser-link.ts"))};
createClientBrowserLink({
  capabilities: [${JSON.stringify(CLIENT_BROWSER_CAPABILITY)}],
  request: async (_method, route, _decode, body) => {
    const posted = document.createElement("pre");
    posted.textContent = JSON.stringify({ route, body });
    document.body.append(posted);
  },
});
`,
);
const linkBuilt = await Bun.build({
  entrypoints: [linkEntry],
  outdir: EXTENSION,
  naming: "link.js",
  target: "browser",
  define,
  conditions: ["browser"],
});
assert.ok(linkBuilt.success, linkBuilt.logs.map(String).join("\n"));
writeFileSync(resolve(EXTENSION, "link.html"), '<!doctype html><script type="module" src="link.js"></script>');
writeFileSync(
  resolve(EXTENSION, "manifest.json"),
  JSON.stringify({
    manifest_version: 3,
    name: "OpenBot select test",
    version: "1.0.0",
    permissions: ["debugger", "tabs", "tabGroups", "storage", "downloads", "notifications"],
    action: {},
    background: { service_worker: "background.js", type: "module" },
  }),
);

const html = (body: string) =>
  new Response(`<!doctype html><meta charset="utf-8">${body}`, { headers: { "content-type": "text/html" } });
const framed = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () =>
    html(
      `<label>Shipping <select id="shipping"><option value="">Choose</option><option value="fast">Express</option></select></label>`,
    ),
});
const framedOrigin = `http://localhost:${framed.port}`;
const top = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (request) =>
    new URL(request.url).pathname === "/next"
      ? html(`<title>Next ${run}</title><p>Next page</p>`)
      : html(`<title>Form ${run}</title>
<script>
  window.seen = [];
  addEventListener("input", (event) => seen.push("input:" + event.target.id + ":" + event.target.value));
  addEventListener("change", (event) => seen.push("change:" + event.target.id + ":" + event.target.value));
</script>
<input id="name" aria-label="Name">
<label for="company">Company</label>
<select id="company"><option value="">Select…</option><option value="empresario-ia">Empresário IA (empresario-ia)</option><option value="outra">Outra</option></select>
<select id="tags" aria-label="Tags" multiple><option selected>Red</option><option>Green</option><option>Blue</option></select>
<select id="twins" aria-label="Twins"><option>None</option><option value="a">Same</option><option value="b">Same</option><option value="c" disabled>Closed</option><optgroup label="Off" disabled><option value="d">Grouped</option></optgroup></select>
<select id="shifted" aria-label="Shifted"><option value="0">1</option><option value="1">2</option></select>
<select id="repeated" aria-label="Repeated"><option value="">None</option><option value="US">United States</option><option value="CA">Canada</option><option value="US">United States</option></select>
<select id="wordy" aria-label="Wordy"><option>Short</option><option value="w">${"Very long delivery option ".repeat(8)}</option></select>
<label for="country">Country</label><select id="country"><option>Canada</option><option>United States</option><option>Georgia</option></select>
<label for="state">State</label><select id="state"><option>Alabama</option><option>Georgia</option></select>
<label>Billing country <select id="wrapped-country"><option>Canada</option><option>United Provinces</option><option>Georgia</option></select></label>
<label>Province <select id="wrapped-province"><option>Alberta</option><option>Georgia</option></select></label>
<select id="unnamed"><option>Region one</option><option>Region two</option></select>
<label>Region <select id="region"><option>North</option><option>South</option></select></label>
<label>Card year <select id="year" autocomplete="cc-exp-year"><option>2027</option><option>2028</option></select></label>
<label for="dial">Mobile number</label><select id="dial"><option>+48</option><option>+55</option></select><input id="mobile" placeholder="Mobile number">
<label>Postcode <input id="postcode"></label><label for="postcode-type">Postcode</label><select id="postcode-type"><option>Home</option></select>
<button type="button" id="first-reply" onfocus="this.dataset.focused=1">Reply</button><button type="button" id="last-reply" onfocus="this.dataset.focused=1">Reply</button>
<a href="#help">Currency</a><label for="currency">Currency</label><select id="currency"><option>EUR</option></select>
<p>Tell us your timezone here.</p><input id="zone-code" placeholder="Timezone code"><select id="zone" aria-label="Timezone"><option>UTC</option></select>
<select id="reach" aria-label="Reach"><option>By phone or letter</option></select>
<label>Phone <input id="phone"></label><label>Phone type <select id="phone-type"><option>Mobile</option><option>Desk</option></select></label>
<select id="off" aria-label="Off" disabled><option>One</option><option>Two</option></select>
<select id="menu" aria-label="Menu" onchange="this.selectedIndex = 0"><option>Add…</option><option>Page</option></select>
<select id="month" aria-label="Month" autocomplete="cc-exp-month"><option>01</option><option selected>07</option><option>02</option></select>
<select id="long" aria-label="Long">${Array.from({ length: 45 }, (_, index) => `<option>Item ${index + 1}</option>`).join("")}</select>
<select id="go" aria-label="Go" onchange="location.href = this.value"><option value="">Stay</option><option value="/next">Next page</option></select>
<button type="button">Plain button</button>
<iframe src="${framedOrigin}/" style="width:400px;height:80px"></iframe>`),
});
const topUrl = `http://127.0.0.1:${top.port}/`;

const profile = resolve(tmpdir(), `${NAME}-${run}`);
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`, "--site-per-process"],
});
const report: {
  posted?: unknown;
  run: string;
  snapshot: string;
  steps: Record<string, string>;
  asks: unknown;
  passed: boolean;
} = {
  run,
  snapshot: "",
  steps: {},
  asks: [],
  passed: false,
};
try {
  const worker: Worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const page = await context.newPage();
  await page.goto(topUrl);
  await page.frameLocator("iframe").getByText("Shipping").waitFor();
  const tabId = await worker.evaluate<unknown>(
    `chrome.tabs.query({ url: ${JSON.stringify(topUrl)} }).then(([tab]) => String(tab?.id))`,
  );
  assert.ok(isString(tabId));
  const command = async (name: string, value: ClientBrowserCommand): Promise<string> => {
    const answer = await worker.evaluate<unknown>(
      `globalThis.run(${JSON.stringify(value)}).catch((error) => ({ text: "Error: " + error.message }))`,
    );
    assert.ok(isDynamicRecord(answer) && isString(answer.text), `${name} gave no text.`);
    report.steps[name] = answer.text;
    return answer.text;
  };
  const select = (name: string, css: string, ...values: string[]) =>
    command(name, { kind: "select", tabId, target: { css }, values });
  const valuesOf = (css: string) =>
    page
      .locator(css)
      .evaluate((element) =>
        element instanceof HTMLSelectElement ? [...element.selectedOptions].map((option) => option.value) : [],
      );
  const takeSeen = () => page.evaluate<unknown>("window.seen.splice(0)");

  const linkPage = await context.newPage();
  await linkPage.goto(`chrome-extension://${new URL(worker.url()).host}/link.html`);
  await linkPage.locator("pre").waitFor({ timeout: 10_000 });
  const posted = await linkPage.evaluate<unknown>('JSON.parse(document.querySelector("pre").textContent)');
  report.posted = posted;
  assert.ok(isDynamicRecord(posted) && posted.route === CLIENT_BROWSER_ROUTES.presence && isDynamicRecord(posted.body));
  assert.deepEqual(posted.body.commands, ["select"], "The extension announces the select command to the server.");
  await linkPage.close();

  const snapshot = await command("snapshot", { kind: "snapshot", tabId });
  report.snapshot = snapshot;
  const companyRef =
    /\[(e\d+)\] select "Company" value="Select…" options: "Select…", "Empresário IA \(empresario-ia\)", "Outra"/.exec(
      snapshot,
    )?.[1];
  assert.ok(companyRef, "The snapshot names the dropdown by its label and lists its options.");
  assert.match(snapshot, /select "Long".*"Item 30", 15 more/, "A long dropdown lists 30 options and the number left.");
  assert.match(snapshot, /select "Month" \(payment field\)\n/, "A payment dropdown shows no options and no choice.");
  assert.match(snapshot, /select "Card year" \(payment field\)\n/, "A wrapping label does not list payment options.");
  assert.doesNotMatch(snapshot, /select "Twins".*(?:Closed|Grouped)/, "A disabled option is not listed.");
  const shippingRef = /\[(e\d+)\] select "Shipping"/.exec(snapshot)?.[1];
  assert.ok(shippingRef, "The snapshot gives a ref for the dropdown in the cross-origin frame.");

  const label = "Empresário IA (empresario-ia)";
  await command("chosen by label", { kind: "select", tabId, target: { ref: companyRef }, values: [label] });
  assert.deepEqual(await valuesOf("#company"), ["empresario-ia"]);
  assert.deepEqual(await takeSeen(), ["input:company:empresario-ia", "change:company:empresario-ia"]);
  assert.match(await select("already selected", "#company", "empresario-ia"), /was already selected/);
  assert.deepEqual(await takeSeen(), [], "An option that is already selected sends no event.");
  await command("chosen by value", { kind: "select", tabId, target: { ref: companyRef }, values: ["outra"] });
  assert.deepEqual(await valuesOf("#company"), ["outra"]);
  await select("chosen through the option element", "#company option[value='empresario-ia']", "empresario-ia");
  assert.deepEqual(await valuesOf("#company"), ["empresario-ia"]);
  await select("chosen empty value", "#company", "");
  assert.deepEqual(await valuesOf("#company"), [""]);

  await takeSeen();
  await command("type into a field", {
    kind: "type",
    tabId,
    target: { css: "#name" },
    text: "Ana",
    submit: false,
  });
  assert.deepEqual(await takeSeen(), ["input:name:Ana"]);
  const typed = await command("type at a dropdown", {
    kind: "type",
    tabId,
    target: { css: "#company" },
    text: "Outra",
    submit: false,
  });
  assert.match(typed, /^Error: This field is a dropdown.*select_option/);
  assert.equal(await page.locator("#name").inputValue(), "Ana", "Text for a dropdown does not go into another field.");
  assert.deepEqual(await valuesOf("#company"), [""]);

  await command("target by the label text", {
    kind: "select",
    tabId,
    target: { text: "Company" },
    values: ["Outra"],
  });
  assert.deepEqual(await valuesOf("#company"), ["outra"]);
  await select("reset", "#company", "");
  const state = await command("label inside another option", {
    kind: "select",
    tabId,
    target: { text: "State" },
    values: ["Georgia"],
  });
  assert.deepEqual(
    [await valuesOf("#country"), await valuesOf("#state")],
    [["Canada"], ["Georgia"]],
    'The text "State" finds the State dropdown, not Country with its option "United States".',
  );
  assert.match(state, /Dropdown: select "State"/);
  await command("wrapping label", { kind: "select", tabId, target: { text: "Province" }, values: ["Georgia"] });
  assert.deepEqual(
    [await valuesOf("#wrapped-country"), await valuesOf("#wrapped-province")],
    [["Canada"], ["Georgia"]],
    "A label around its dropdown does not count the option texts as its name.",
  );
  await command("dropdown without a name", { kind: "select", tabId, target: { text: "Region" }, values: ["South"] });
  assert.deepEqual([await valuesOf("#unnamed"), await valuesOf("#region")], [["Region one"], ["South"]]);
  await select("text before value", "#shifted", "1");
  assert.deepEqual(await valuesOf("#shifted"), ["0"], "The text that the snapshot shows wins over a hidden value.");
  await select("repeated option", "#repeated", "United States");
  assert.deepEqual(await valuesOf("#repeated"), ["US"]);
  const cutText = /"(Very long[^"]*…)"/.exec(snapshot)?.[1];
  assert.ok(cutText, "The snapshot cuts a very long option.");
  await select("cut text", "#wordy", cutText);
  assert.deepEqual(await valuesOf("#wordy"), ["w"]);

  await select("multiple", "#tags", "Green", "Blue");
  assert.deepEqual(await valuesOf("#tags"), ["Green", "Blue"]);

  await takeSeen();
  assert.match(await select("missing", "#company", "Nobody"), /^Error: .*no option "Nobody".*"Outra"/);
  assert.match(await select("ambiguous", "#twins", "Same"), /^Error: .*option values: "a", "b"/);
  assert.match(await select("disabled option", "#twins", "Closed"), /^Error: .*is disabled/);
  assert.match(await select("disabled group", "#twins", "Grouped"), /^Error: .*is disabled/);
  assert.match(await select("disabled dropdown", "#off", "Two"), /^Error: The dropdown is disabled/);
  assert.match(await select("two values", "#company", "outra", ""), /^Error: .*only one option/);
  assert.match(await select("not a dropdown", "button", "Two"), /^Error: .*not a select element/);
  assert.deepEqual(await takeSeen(), [], "A refused choice sends no event.");
  assert.deepEqual(await valuesOf("#company"), [""], "A refused choice does not change the dropdown.");
  assert.match(
    await select("reset by the page", "#menu", "Page"),
    /the page changed the dropdown. It now shows "Add…"/,
  );

  const background = await context.newPage();
  await command("frame in a background tab", {
    kind: "select",
    tabId,
    target: { ref: shippingRef },
    values: ["Express"],
  });
  const frame = page.frames().find((entry) => entry.url().startsWith(framedOrigin));
  assert.equal(await frame?.locator("#shipping").inputValue(), "fast", "The choice reached the cross-origin frame.");
  await background.close();

  const typedMonth = await command("type at a payment dropdown", {
    kind: "type",
    tabId,
    target: { css: "#month" },
    text: "02",
    submit: false,
  });
  assert.match(typedMonth, /^Error: This field is a dropdown/);
  await select("payment", "#month", "02");
  await command("type at a field named like a dropdown", {
    kind: "type",
    tabId,
    target: { text: "Phone" },
    text: "555",
    submit: false,
  });
  assert.equal(await page.locator("#phone").inputValue(), "555", '"Phone" is the text field, not "Phone type".');
  const typedAtReach = await command("type at the name of a dropdown", {
    kind: "type",
    tabId,
    target: { text: "Reach" },
    text: "x",
    submit: false,
  });
  assert.match(typedAtReach, /^Error: This field is a dropdown/);
  await page.locator("#name").focus();
  const nameBefore = await page.locator("#name").inputValue();
  const typedAtZone = await command("type at a dropdown name that is also in other texts", {
    kind: "type",
    tabId,
    target: { text: "Timezone" },
    text: "x",
    submit: false,
  });
  assert.match(typedAtZone, /^Error: This field is a dropdown/);
  assert.deepEqual(
    [await page.locator("#name").inputValue(), await page.locator("#zone-code").inputValue()],
    [nameBefore, ""],
    "The refused text goes into no other field.",
  );
  for (const [text, field] of [
    ["Mobile number", "#mobile"],
    ["Postcode", "#postcode"],
  ] as const) {
    await command(`type at ${text}, also the name of a dropdown`, {
      kind: "type",
      tabId,
      target: { text },
      text: "123",
      submit: false,
    });
    assert.equal(
      await page.locator(field).inputValue(),
      "123",
      "The text field wins over a dropdown of the same name.",
    );
  }
  const typedAtCurrency = await command("type at the name of a link and a dropdown", {
    kind: "type",
    tabId,
    target: { text: "Currency" },
    text: "x",
    submit: false,
  });
  assert.match(typedAtCurrency, /^Error: This field is a dropdown/);
  const typedNowhere = await command("type at no field", {
    kind: "type",
    tabId,
    target: { text: "Nowhere" },
    text: "x",
    submit: false,
  });
  assert.match(typedNowhere, /^Error: No element matches "Nowhere"/);
  const focused = () => page.evaluate(() => document.activeElement?.id);
  await command("type at two buttons with one name", {
    kind: "type",
    tabId,
    target: { text: "Reply" },
    text: "x",
    submit: false,
  });
  assert.deepEqual(
    await page.locator("[data-focused]").evaluateAll((buttons) => buttons.map((button) => button.id)),
    ["first-reply"],
    "Without a text field, the first match stays the target.",
  );
  await page.locator("#name").focus();
  await command("click at a field named like a dropdown", { kind: "click", tabId, target: { text: "Phone" } });
  assert.equal(await focused(), "phone");
  await command("click at the text that a dropdown shows", { kind: "click", tabId, target: { text: "Mobile" } });
  assert.equal(await focused(), "phone-type", "A click still finds a dropdown by the option that it shows.");
  await page.keyboard.press("Escape");
  await command("choose by the label next to a field", {
    kind: "select",
    tabId,
    target: { text: "Phone" },
    values: ["Desk"],
  });
  assert.deepEqual(await valuesOf("#phone-type"), ["Desk"], "A select command looks only at dropdowns.");
  assert.deepEqual(await valuesOf("#month"), ["02"]);
  const asks = await worker.evaluate<unknown>("globalThis.asks");
  report.asks = asks;
  assert.ok(Array.isArray(asks));
  assert.ok(
    !asks.some((ask) => isDynamicRecord(ask) && ask.action === "type" && ask.kind === "payment"),
    "Typing at a payment dropdown asks no approval, because it never runs.",
  );
  const selectAsks = asks.filter((ask) => isDynamicRecord(ask) && ask.action === "select");
  assert.equal(
    selectAsks.filter((ask) => ask.kind === "payment").length,
    1,
    "Only the card month asks the payment approval.",
  );
  assert.ok(
    selectAsks.some((ask) => ask.kind === "site" && String(ask.url).startsWith(framedOrigin)),
    "A choice in the cross-origin frame asks the site approval for that origin.",
  );
  const cards = selectAsks.map((ask, index) => ({ ...ask, id: String(index), agentName: "Ada", site: topUrl }));
  assert.equal(decodeAsks(cards).length, cards.length, "The side panel shows a card for each select approval.");

  assert.match(await select("navigates", "#go", "Next page"), /Selected "Next page"\..*The tab is now at .*\/next\./);
  assert.equal(await page.title(), `Next ${run}`);
  report.passed = true;
} finally {
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await context.close();
  framed.stop(true);
  top.stop(true);
  rmSync(profile, { recursive: true, force: true });
}
process.stdout.write(`${NAME}: passed. Report: ${resolve(OUT, "report.json")}\n`);
