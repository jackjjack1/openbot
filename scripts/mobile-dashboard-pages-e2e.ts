import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  dashboardPagePanels,
  dashboardPageRows,
  dashboardPageSections,
} from "@openbot/contracts/dashboard-page-document";
import { mobileTranslateFor } from "@openbot/i18n/mobile";
import { chromium, type Page } from "playwright-core";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "mobile-dashboard-pages-e2e");
const FEATURES = join(ROOT, "apps", "mobile", "src", "features");
const NATIVE_SHIM =
  "window.openbotTestMessages=[];window.ReactNativeWebView={postMessage:(message)=>window.openbotTestMessages.push(message)};";

const MARKDOWN = `Weekly summary with a [source][docs].

\`\`\`stats
42 | Open issues | 3 more than last week | bad
98% | Uptime | | good
\`\`\`

## Traffic

\`\`\`chart
type: line
day,visits
Mon,10
Tue,20
\`\`\`

## Decisions

- Renew the domain [Approve](action:renew-yes) [Reject](action:renew-no)
- Upgrade nginx [Upgrade](action:nginx-up) [Wait](action:nginx-wait)

## Versions

| App | Version |
| --- | --- |
| nginx | 1.31.11 |

[docs]: https://example.com/docs
`;

const HTML = `<!doctype html><html><head><title>Report</title></head><body>
<button id="ask" onclick="openbotPage.sendMessage('Refresh the numbers').then(()=>{document.title='accepted'},()=>{document.title='refused'})">Ask</button>
<a id="link" href="https://example.com/report">Report</a>
<script>localStorage.setItem("seen","1");document.body.dataset.ran=localStorage.getItem("seen");</script>
</body></html>`;

declare global {
  interface Window {
    openbotTestMessages?: string[];
  }
}

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];

async function check(name: string, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    const detail = await run();
    checks.push({ name, passed: true, ...(detail === undefined ? {} : { detail }) });
  } catch (error) {
    checks.push({ name, passed: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

async function nextMessage(page: Page): Promise<string> {
  await page.waitForFunction(() => (window.openbotTestMessages?.length ?? 0) > 0, undefined, { timeout: 10_000 });
  return page.evaluate(() => window.openbotTestMessages?.shift() ?? "");
}

const { DASHBOARD_PAGE_PARSER } = await import(join(FEATURES, "dashboard/model/dashboard-page-parser.ts"));
const { dashboardPageRequest } = await import(join(FEATURES, "dashboard/model/dashboard-page-request.ts"));
const { htmlPageDocument, htmlPageReplyScript, parseHtmlPageMessage } = await import(
  join(FEATURES, "chat/model/html-page-document.ts")
);

const parsed = dashboardPageSections(MARKDOWN, new Map(), DASHBOARD_PAGE_PARSER);
const panels = dashboardPagePanels(parsed.sections.slice(1));

await check("the phone parser keeps every part of a Markdown page", () => {
  const intro = dashboardPageRows(parsed.sections[0]?.parts ?? []);
  assert.deepEqual(
    intro.map((row) => (row.kind === "part" ? row.part.kind : row.kind)),
    ["markdown", "stats"],
  );
  assert.deepEqual(
    panels.map((panel) => [panel.title, panel.items, panel.rows.length]),
    [
      ["Traffic", 0, 1],
      ["Decisions", 2, 2],
      ["Versions", 0, 1],
    ],
  );
  assert.equal(parsed.definitions, "[docs]: <https://example.com/docs>");
});

await check("a chart part carries the source that the chart view draws", () => {
  const row = panels[0]?.rows[0];
  assert.equal(row?.kind, "charts");
  const chart = row.charts[0];
  assert.equal(chart?.spec?.type, "line");
  assert.match(chart.source, /type: line/u);
});

await check("a request names the page, the parts, the choices and the comments", () => {
  const items = parsed.sections.flatMap((section) => section.parts).filter((part) => part.kind === "item");
  const [first, second] = items;
  assert(first && second);
  const text: string = dashboardPageRequest(
    { id: "page-1", title: "Weekly" },
    parsed.sections,
    {
      comments: [{ part: second, text: "After Friday" }],
      choices: [{ part: first, action: "renew-yes", label: "Approve" }],
      request: "Keep it short",
    },
    mobileTranslateFor("en"),
  );
  for (const part of ["Weekly", "page-1", "Approve", "renew-yes", "After Friday", "Keep it short"])
    assert(text.includes(part), `missing ${part}`);
  assert(text.indexOf("renew-yes") < text.indexOf("After Friday"));
});

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
try {
  const layout = { source: HTML, appearance: "light", screen: true, top: 0, bottom: 0 };
  const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
  await page.addInitScript(NATIVE_SHIM);
  await page.route("https://openbot.test/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: htmlPageDocument({
        ...layout,
        scripts: route.request().url().endsWith("live"),
        bridged: route.request().url().endsWith("live"),
      }),
    }),
  );
  await page.goto("https://openbot.test/live");

  await check("a script of the page runs", async () => {
    assert.equal(await page.evaluate(() => document.body.dataset.ran), "1");
  });
  for (const accepted of [true, false]) {
    await check(`a page message reaches the app and is ${accepted ? "accepted" : "refused"}`, async () => {
      await page.click("#ask");
      const message = parseHtmlPageMessage(await nextMessage(page));
      assert.equal(message?.type, "message");
      assert.equal(message.text, "Refresh the numbers");
      await page.evaluate(htmlPageReplyScript(message.id, accepted));
      await page.waitForFunction((title) => document.title === title, accepted ? "accepted" : "refused");
    });
  }
  await check("a link goes to the app and the page stays", async () => {
    await page.click("#link");
    const message = parseHtmlPageMessage(await nextMessage(page));
    assert.equal(message?.type, "open-link");
    assert.equal(message.url, "https://example.com/report");
    assert.equal(page.url(), "https://openbot.test/live");
  });
  await page.screenshot({ path: join(OUT, "html-page.png") });
  await page.goto("https://openbot.test/static");
  await check("a page with remote content off runs no script", async () => {
    assert.equal(await page.evaluate(() => document.body.dataset.ran), undefined);
  });
} finally {
  await browser.close();
}

const passed = checks.every((entry) => entry.passed);
await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ passed, checks }, null, 2)}\n`);
process.exit(passed ? 0 : 1);
