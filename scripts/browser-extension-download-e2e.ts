import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { ClientBrowserCommand } from "@openbot/contracts/team-protocol/client-browser-v1";
import { chromium } from "playwright-core";
import { argument, writeReport } from "./channel-e2e-support";

const NAME = "browser-extension-download-e2e";
const EXTENSION = resolve(import.meta.dirname, "../apps/browser-extension");
const ASKS_KEY = "openbot.client-browser.asks.v1";
const SITES_KEY = "openbot.client-browser.sites.v1";
const SESSION_KEY = "openbot.session.v1";
const EARLY_MS = 2_000;
const LATE_MS = 18_000;
const SHORT_CARD_MS = 20_000;
const WAIT_MS = 45_000;
const FILE_BYTES = 300_000;
const SLOW_CHUNKS = 400;
const browserExecutable = argument("browser-executable");
const builtExtension = argument("extension");
const DIST = builtExtension ? resolve(builtExtension) : resolve(EXTENSION, "dist");

interface Scenario {
  name: string;
  link: "fast" | "slow";
  choice: "once" | "deny" | null;
  answerAfterMs: number;
  lockFolder?: boolean;
  files: string[];
  text: RegExp;
}

interface DownloadState {
  asks: string[];
  states: string[];
}

interface CommandAnswer {
  ok?: boolean;
  error?: string;
  result?: { text: string; tab?: { id: string } };
}

const SCENARIOS: Scenario[] = [
  {
    name: "allow before Chrome saves the file",
    link: "fast",
    choice: "once",
    answerAfterMs: EARLY_MS,
    files: ["video.mp4"],
    text: /The person allowed the download of video\.mp4\./u,
  },
  {
    name: "deny before Chrome saves the file",
    link: "fast",
    choice: "deny",
    answerAfterMs: EARLY_MS,
    files: [],
    text: /The download of video\.mp4 did not start: the person denied it\./u,
  },
  {
    name: "allow after Chrome saved the file",
    link: "fast",
    choice: "once",
    answerAfterMs: LATE_MS,
    files: ["video.mp4"],
    text: /The person allowed the download of video\.mp4\./u,
  },
  {
    name: "deny after Chrome saved the file",
    link: "fast",
    choice: "deny",
    answerAfterMs: LATE_MS,
    files: [],
    text: /The person denied the download of video\.mp4\. Chrome had already saved the file, so OpenBot deleted it\./u,
  },
  {
    name: "deny a saved file that cannot be deleted",
    link: "fast",
    choice: "deny",
    answerAfterMs: LATE_MS,
    lockFolder: true,
    files: ["video.mp4"],
    text: /OpenBot could not delete it/u,
  },
  {
    name: "deny a slow file after 15 s",
    link: "slow",
    choice: "deny",
    answerAfterMs: LATE_MS,
    files: [],
    text: /The download of slow\.mp4 did not start: the person denied it\./u,
  },
  {
    name: "no answer",
    link: "fast",
    choice: null,
    answerAfterMs: 0,
    files: ["video.mp4"],
    text: /Chrome saved video\.mp4 in the downloads folder without an answer from the person\. Do not download it again\./u,
  },
];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function slowBody(): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    async pull(controller) {
      if (sent >= SLOW_CHUNKS) {
        controller.close();
        return;
      }
      sent += 1;
      await sleep(100);
      controller.enqueue(new Uint8Array(1_024));
    },
  });
}

const mock = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 60,
  fetch(request) {
    const path = new URL(request.url).pathname;
    const attachment = (name: string) => ({
      "content-type": "video/mp4",
      "content-disposition": `attachment; filename="${name}"`,
    });
    if (path === "/fast") return new Response(new Uint8Array(FILE_BYTES), { headers: attachment("video.mp4") });
    if (path === "/slow") return new Response(slowBody(), { headers: attachment("slow.mp4") });
    if (path === "/page")
      return new Response(
        `<title>Video</title>${["fast", "slow"].map((id) => `<button id="${id}" onclick="location.href='/${id}'">Download ${id}</button>`).join("")}`,
        { headers: { "content-type": "text/html" } },
      );
    if (path === "/v2/remote/hosts/") return Response.json({ hosts: [] });
    return Response.json({ error: "not_found" }, { status: 404 });
  },
});
const apiUrl = `http://127.0.0.1:${mock.port}`;

async function runScenario(scenario: Scenario) {
  const profile = mkdtempSync(resolve(tmpdir(), "openbot-extension-download-"));
  const downloads = resolve(profile, "downloads");
  mkdirSync(resolve(profile, "Default"));
  mkdirSync(downloads);
  writeFileSync(
    resolve(profile, "Default/Preferences"),
    JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }),
  );
  const context = await chromium.launchPersistentContext(profile, {
    ...(browserExecutable ? { executablePath: browserExecutable } : { channel: "chromium" }),
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: WAIT_MS }));
    const stored = {
      [SESSION_KEY]: { token: "download-e2e", user: { id: "download-e2e", email: "download-e2e@example.com" } },
      [SITES_KEY]: { [apiUrl]: "always" },
    };
    await worker.evaluate(`chrome.storage.local.set(${JSON.stringify(stored)})`);
    if (scenario.choice === null)
      await worker.evaluate(
        `{ const start = globalThis.setTimeout; globalThis.setTimeout = (run, ms, ...rest) => start(run, ms > 60000 ? ${SHORT_CARD_MS} : ms, ...rest); }`,
      );
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/microphone.html`);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
    const command = (id: string, value: ClientBrowserCommand) =>
      page.evaluate<CommandAnswer>(
        `chrome.runtime.sendMessage(${JSON.stringify({
          kind: "openbot-browser-run",
          event: { type: "client-browser-command", id, agentId: "agent", agentName: "Agent", command: value },
          labels: { title: "Ask", body: "Ask", working: "Work", takeOver: "Take", userControl: "User", done: "Done" },
        })})`,
      );
    const read = () =>
      worker.evaluate<DownloadState>(
        `Promise.all([chrome.storage.local.get(${JSON.stringify(ASKS_KEY)}), chrome.downloads.search({})]).then(([items, found]) => ({ asks: (items[${JSON.stringify(ASKS_KEY)}] ?? []).map((ask) => ask.id), states: found.map((item) => item.state) }))`,
      );
    const opened = await command("open", { kind: "open", url: `${apiUrl}/page` });
    const tabId = opened.result?.tab?.id;
    assert.ok(tabId, `The agent must open the page: ${opened.error ?? ""}`);

    const startedAt = Date.now();
    const answers: CommandAnswer[] = [];
    const click = command("click", { kind: "click", tabId, target: { css: `#${scenario.link}` } }).then((value) => {
      answers.push(value);
    });
    let askedAt: number | null = null;
    let savedWhileAsking = false;
    let answered = false;
    while (!answers.length && Date.now() - startedAt < WAIT_MS) {
      const { asks, states } = await read();
      if (asks.length > 0) askedAt ??= Date.now();
      if (asks.length > 0 && states.includes("complete")) savedWhileAsking = true;
      if (scenario.choice && !answered && askedAt && Date.now() - askedAt >= scenario.answerAfterMs) {
        answered = true;
        if (scenario.lockFolder) chmodSync(downloads, 0o555);
        const reply = { kind: "openbot-browser-answer", id: asks[0], choice: scenario.choice };
        await page.evaluate(`void chrome.runtime.sendMessage(${JSON.stringify(reply)}).catch(() => undefined)`);
      }
      await sleep(200);
    }
    assert.equal(answers.length, 1, "The click command must end.");
    await click;
    const text = answers[0]?.result?.text ?? "";
    while (scenario.files.length > 0 && !(await read()).states.includes("complete") && Date.now() - startedAt < WAIT_MS)
      await sleep(200);
    const files = readdirSync(downloads).map((file) => ({ file, bytes: statSync(resolve(downloads, file)).size }));
    return { name: scenario.name, savedWhileAsking, text, files, states: (await read()).states };
  } finally {
    chmodSync(downloads, 0o755);
    await context.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
}

if (!builtExtension) {
  const build = spawnSync("bun", ["run", "build", "--", "--mode", "development"], {
    cwd: EXTENSION,
    env: { ...process.env, VITE_OPENBOT_API_URL: apiUrl, VITE_OPENBOT_X_RULES_URL: `${apiUrl}/x-rules` },
    stdio: "inherit",
  });
  assert.equal(build.status, 0, "The extension build failed.");
}

const results = await Promise.allSettled(SCENARIOS.map(runScenario));
const failures: string[] = [];
results.forEach((result, index) => {
  const scenario = SCENARIOS[index];
  if (!scenario) return;
  if (result.status === "rejected") {
    failures.push(`${scenario.name}: ${String(result.reason)}`);
    return;
  }
  const { text, files, savedWhileAsking } = result.value;
  if (!scenario.text.test(text)) failures.push(`${scenario.name}: the agent got "${text}"`);
  if (files.map(({ file }) => file).join() !== scenario.files.join())
    failures.push(`${scenario.name}: the folder has ${JSON.stringify(files)}`);
  if (files.some(({ bytes }) => bytes !== FILE_BYTES)) failures.push(`${scenario.name}: the file is not complete`);
  const late = scenario.link === "fast" && (scenario.choice === null || scenario.answerAfterMs === LATE_MS);
  if (savedWhileAsking !== late) failures.push(`${scenario.name}: saved while the card waited is ${savedWhileAsking}`);
});
const report = writeReport(NAME, {
  passed: failures.length === 0,
  failures,
  scenarios: results.map((result) => (result.status === "fulfilled" ? result.value : { error: String(result.reason) })),
});
process.stdout.write(`${report}\n`);
await mock.stop(true);
assert.deepEqual(failures, []);
