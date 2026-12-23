import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type BrowserContext, chromium, type Page } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/model-picker-side-e2e");
const NEW_AGENT = "setup-firstagentsetup--default";
const PICKER = "conversation-providermodelpicker--pill";
const OTHER_PICKERS = [
  { story: "conversation-header--default" },
  { story: "conversation-providermodelpicker--field" },
  { story: "settings-channel-settings--agent-settings-for-comparison" },
  { story: "conversation-backup-models--saved-order-with-effort" },
  { story: "settings-serversettingsmodal--agent-models", reveal: "Model and effort" },
];
const TARGETS = ["ChatGPT", "Grok", "Gemini"];
const WINDOWS = [
  { width: 1200, height: 820 },
  { width: 1440, height: 900 },
  { width: 1100, height: 700 },
  { width: 380, height: 700 },
  { width: 1728, height: 1080 },
];
const LISTS = [
  { claude: 12, others: 2, older: 0, moreProviders: 0 },
  { claude: 7, others: 3, older: 0, moreProviders: 0 },
  { claude: 7, others: 5, older: 4, moreProviders: 0 },
  { claude: 2, others: 2, older: 0, moreProviders: 0 },
  { claude: 3, others: 3, older: 0, moreProviders: 4 },
];
const PARALLEL_PAGES = 5;

function option(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}
const storybook = option("storybook")?.replace(/\/$/, "");
const browserExecutable = option("browser-executable");
assert.ok(storybook, "Pass --storybook=<url> from `bun run storybook`.");

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}
const report: { passed: boolean; checks: typeof checks; error?: string } = { passed: false, checks };

async function hiddenIcons(page: Page): Promise<number> {
  return page.evaluate(() => {
    const rail = document.querySelector(".provider-model-popover[data-expanded] .provider-model-rail-tabs");
    const clip = rail?.getBoundingClientRect();
    if (!rail || !clip) return -1;
    return [...rail.querySelectorAll("[role=tab]")].filter((tab) => {
      const box = tab.getBoundingClientRect();
      return box.top < clip.top - 1 || box.bottom > clip.bottom + 1;
    }).length;
  });
}

async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const popover = document.querySelector(".provider-model-popover");
    const running = popover?.getAnimations() ?? [];
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

async function openStory(context: BrowserContext, story: string, reveal?: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${storybook}/iframe.html?id=${story}&viewMode=story`, { waitUntil: "commit" });
  if (reveal) await page.getByRole("button", { name: reveal }).first().click({ timeout: 120_000 });
  await page.locator(".provider-model-trigger").first().waitFor({ timeout: 120_000 });
  return page;
}

async function openPicker(page: Page): Promise<void> {
  const popover = page.locator(".provider-model-popover[data-expanded]");
  if (await popover.count()) {
    await page.locator(".provider-model-rail-tabs [role=tab][aria-selected=true]").press("Escape");
    await page.locator(".provider-model-popover").waitFor({ state: "detached" });
  }
  await page.locator(".provider-model-trigger").first().click();
  await popover.waitFor();
  await settled(page);
}

interface PickerState {
  side: "above" | "below";
  top: number;
  bottom: number;
  inWindow: boolean;
  selected: string | null;
  atPointer: string | null;
}

async function pickerState(page: Page, point?: { x: number; y: number }): Promise<PickerState | null> {
  return page.evaluate((at) => {
    const popover = document.querySelector(".provider-model-popover[data-expanded]");
    const trigger = document.querySelector('.provider-model-trigger[aria-expanded="true"]');
    if (!popover || !trigger) return null;
    const box = popover.getBoundingClientRect();
    return {
      side: box.top < trigger.getBoundingClientRect().top ? ("above" as const) : ("below" as const),
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      inWindow: box.top >= 0 && box.bottom <= window.innerHeight,
      selected: popover.querySelector("[role=tab][aria-selected=true]")?.getAttribute("aria-label") ?? null,
      atPointer: at
        ? (document.elementFromPoint(at.x, at.y)?.closest("[role=tab]")?.getAttribute("aria-label") ?? null)
        : null,
    };
  }, point);
}

async function clickTwice(page: Page, name: string, target: string): Promise<void> {
  const box = await page.locator(`.provider-model-rail-tabs [role=tab][aria-label^="${target}"]`).first().boundingBox();
  assert.ok(box, `${name}: ${target} has an icon`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const before = await pickerState(page, point);
  await page.mouse.click(point.x, point.y);
  await settled(page);
  const first = await pickerState(page, point);
  await page.mouse.click(point.x, point.y);
  await settled(page);
  const second = await pickerState(page, point);
  check(
    `${name}: ${target} stays under the pointer after two clicks`,
    [first, second].every(
      (state) =>
        state !== null &&
        state.side === before?.side &&
        state.inWindow &&
        state.selected?.startsWith(target) === true &&
        state.atPointer?.startsWith(target) === true,
    ),
    { before, first, second },
  );
}

const SET_MODELS = `(({ story, claude, others, older, moreProviders }) => {
  const args = window.__STORYBOOK_PREVIEW__.storyStoreValue.args.get(story);
  const added = ["opencode", "cursor", "cline", "kimi"].slice(0, moreProviders);
  const connected = args.agentStatus.providers.find((provider) => provider.id === "claude");
  const agentStatus = {
    ...args.agentStatus,
    providers: [...args.agentStatus.providers, ...added.map((id) => ({ ...connected, id }))],
  };
  const providers = [...new Set(args.modelOptions.map((model) => model.provider)), ...added];
  const modelOptions = providers.flatMap((provider) => {
    const known = args.modelOptions.find((model) => model.provider === provider);
    const sample = known ?? { ...args.modelOptions[0], provider, id: provider + "-model", name: provider };
    const make = (index, listing) => ({
      ...sample,
      id: index ? sample.id + "-" + index : sample.id,
      name: sample.name + " " + index,
      listing,
    });
    return [
      ...Array.from({ length: provider === "claude" ? claude : others }, (_, index) => make(index, undefined)),
      ...Array.from({ length: older }, (_, index) => make(100 + index, "older")),
    ];
  });
  const model = modelOptions.find((option) => option.provider === "claude").id;
  window.__STORYBOOK_ADDONS_CHANNEL__.emit("updateStoryArgs", {
    storyId: story,
    updatedArgs:
      typeof args.value === "string"
        ? { agentStatus, modelOptions, provider: "claude", value: model }
        : { agentStatus, modelOptions, value: { ...args.value, provider: "claude", model } },
  });
})`;

async function setModels(page: Page, story: string, counts: (typeof LISTS)[number]): Promise<void> {
  await page.evaluate(`${SET_MODELS}(${JSON.stringify({ story, ...counts })})`);
  await page.waitForFunction(() =>
    document.querySelector<HTMLElement>(".provider-model-trigger")?.title.startsWith("Claude"),
  );
}

async function newAgentChecks(context: BrowserContext, counts: (typeof LISTS)[number]): Promise<void> {
  const page = await openStory(context, NEW_AGENT);
  try {
    await setModels(page, NEW_AGENT, counts);
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await settled(page);
      const name = `New agent ${size.width}x${size.height}, ${counts.claude} Claude and ${counts.others} other models`;
      for (const target of TARGETS) {
        await openPicker(page);
        await clickTwice(page, name, target);
      }
      await openPicker(page);
      const opened = await pickerState(page);
      await page.screenshot({ path: join(OUT, `new-agent-${size.width}-${counts.claude}-${counts.others}.png`) });
      const hidden = await hiddenIcons(page);
      check(`${name}: each provider icon is visible`, hidden === 0, { opened, hidden });
      if (counts.older) {
        await page.locator(".provider-model-popover [aria-expanded]").first().click();
        await settled(page);
        const unfolded = await pickerState(page);
        check(`${name}: Older models keeps the side`, unfolded?.side === opened?.side && unfolded?.inWindow === true, {
          opened,
          unfolded,
        });
      }
      await page.locator(".provider-model-popover input").first().fill("zzz");
      await settled(page);
      const searched = await pickerState(page);
      check(`${name}: search keeps the side`, searched?.side === opened?.side && searched?.inWindow === true, {
        opened,
        searched,
      });
    }
  } finally {
    await page.close();
  }
}

async function clippedPanelChecks(context: BrowserContext): Promise<void> {
  const page = await openStory(context, PICKER);
  try {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await setModels(page, PICKER, { claude: 12, others: 2, older: 0, moreProviders: 0 });
    await page.addStyleTag({
      content: "#storybook-root { position: fixed; inset: auto 0 0; height: 480px; overflow: clip; display: block; }",
    });
    await openPicker(page);
    await page.screenshot({ path: join(OUT, "clipped-panel.png") });
    const opened = await pickerState(page);
    check(
      "A panel that cuts off its content: the list opens inside the panel",
      opened !== null && opened.top >= 1100 - 480 && opened.inWindow,
      opened,
    );
    for (const target of TARGETS) {
      await openPicker(page);
      await clickTwice(page, "A panel that cuts off its content", target);
    }
  } finally {
    await page.close();
  }
}

async function otherPickerChecks(context: BrowserContext, story: string, reveal?: string): Promise<void> {
  const page = await openStory(context, story, reveal);
  try {
    await openPicker(page);
    await page.screenshot({ path: join(OUT, `${story}.png`) });
    const names = await page
      .locator(".provider-model-rail-tabs [role=tab]")
      .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("aria-label")?.split(":")[0] ?? ""));
    for (const target of names) {
      await openPicker(page);
      await clickTwice(page, story, target);
    }
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);
try {
  mkdirSync(OUT, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await (await openStory(context, NEW_AGENT)).close();
  const jobs = [
    ...LISTS.map((counts) => () => newAgentChecks(context, counts)),
    () => clippedPanelChecks(context),
    ...OTHER_PICKERS.map(
      ({ story, reveal }) =>
        () =>
          otherPickerChecks(context, story, reveal),
    ),
  ];
  await Promise.all(
    Array.from({ length: PARALLEL_PAGES }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await job();
    }),
  );
  report.passed = checks.every((entry) => entry.passed);
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close();
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}
const failed = checks.filter((entry) => !entry.passed);
for (const entry of failed) process.stderr.write(`FAIL ${entry.name} ${JSON.stringify(entry.detail)}\n`);
process.stdout.write(
  `${checks.length - failed.length}/${checks.length} checks passed. Report: ${join(OUT, "report.json")}\n`,
);
if (report.error) process.stderr.write(`${report.error}\n`);
if (!report.passed) process.exitCode = 1;
