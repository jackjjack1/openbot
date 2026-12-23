import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";
import { updateStoryArgs } from "./storybook-args";

const out = resolve(import.meta.dirname, "../.openbot-build/chat-length-hold-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(`--${name}=`.length);
const storybook = option("storybook");
assert.ok(storybook, "Pass --storybook=<url> with the URL that bun run storybook reports.");
const CHAT = "conversation-conversation--thinking";
const THREAD = "conversation-agent-thread-steps--steps-become-answer";
const ROOM_LIMIT = 240;
const FRAME_WAIT_MS = 700;

const paragraph =
  "The release plan names an owner for each step, and the owner writes the date and the open risks in the shared list before the review starts.";
const paragraphs = (count: number) => Array.from({ length: count }, () => paragraph).join("\n\n");
const chatHistory = (length: number) => [
  ...Array.from({ length }, (_, index) => ({
    id: `history-${index}`,
    author: index % 2 === 0 ? "you" : "agent",
    kind: "text",
    time: "10:00",
    body: index % 2 === 0 ? `Question ${index}` : paragraphs(3),
  })),
  { id: "ask", author: "you", kind: "text", time: "10:01", body: "Check the plan and tell me the risks." },
];
const history = chatHistory(30);
const longHistory = chatHistory(160);

interface Frame {
  steps: number;
  notes: string[];
  answer: string | null;
}
const working = (steps: number, notes: string[] = []): Frame => ({ steps, notes, answer: null });
const answered = (steps: number, answer: string, notes: string[] = []): Frame => ({ steps, notes, answer });
const TURN: Frame[] = [
  working(2),
  working(12),
  answered(12, paragraph),
  working(13, [paragraph]),
  answered(13, paragraph, [paragraph]),
  working(14, [paragraph, paragraph]),
  answered(14, paragraphs(3), [paragraph, paragraph]),
];

function chatMessages(turn: string, frame: Frame, loaded = history) {
  const steps = Array.from({ length: frame.steps }, (_, index) => `Reading part ${index + 1}`);
  const thinking = {
    id: `thinking:${turn}`,
    turnId: turn,
    author: "agent",
    kind: "thinking",
    itemType: "commentary",
    time: "10:01",
    body: "",
    items: [...steps, ...frame.notes],
    itemIds: [
      ...steps.map((_, index) => `rs_${index}`),
      ...frame.notes.map((_, index) => `${turn}:narration:${index}`),
    ],
    streaming: frame.answer === null,
  };
  return [...loaded, thinking, ...answerMessages(turn, frame)];
}
function answerMessages(turn: string, frame: Frame) {
  if (frame.answer === null) return [];
  const id = `${turn}:assistant`;
  return [{ id, turnId: turn, author: "agent", kind: "text", time: "10:02", body: frame.answer, streaming: true }];
}

interface Sample {
  top: number | null;
  below: number;
  room: number;
}
interface Recorder {
  samples: Sample[];
  stop(): void;
}
declare global {
  interface Window {
    __chatRecorder?: Recorder;
  }
}

function record(page: Page, anchor: string): Promise<void> {
  return page.evaluate((anchorId) => {
    const scroll = document.querySelector<HTMLElement>(".conversation-scroll");
    if (!scroll) throw new Error("The conversation is missing.");
    window.__chatRecorder?.stop();
    const clock = document.createElement("div");
    clock.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;pointer-events:none";
    document.body.append(clock);
    const samples: Sample[] = [];
    const observer = new ResizeObserver(() => {
      const row = scroll.querySelector<HTMLElement>(`[data-chat-search-message="${anchorId}"], #${anchorId}`);
      const tail =
        scroll.querySelector<HTMLElement>(".agent-activity-slot") ??
        scroll.querySelector<HTMLElement>(".virtual-chat-list-static");
      samples.push({
        top: row ? Math.round(row.getBoundingClientRect().top) : null,
        below: Math.round(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop),
        room: Number.parseInt(tail?.style.marginBottom ?? "", 10) || 0,
      });
    });
    observer.observe(clock);
    let frame = 0;
    const tick = () => {
      clock.style.width = clock.style.width === "1px" ? "2px" : "1px";
      frame = requestAnimationFrame(tick);
    };
    tick();
    window.__chatRecorder = {
      samples,
      stop() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        clock.remove();
      },
    };
  }, anchor);
}
async function recorded(page: Page): Promise<Sample[]> {
  const samples = await page.evaluate(() => {
    window.__chatRecorder?.stop();
    return window.__chatRecorder?.samples ?? [];
  });
  report.frames.push(samples.map(({ top, below, room }) => `${top}/${below}/${room}`).join(" "));
  return samples;
}
function movedDown(samples: Sample[]): number {
  let total = 0;
  samples.forEach((sample, index) => {
    const previous = samples[index - 1]?.top;
    if (sample.top !== null && previous !== null && previous !== undefined) total += Math.max(0, sample.top - previous);
  });
  return total;
}
const last = (samples: Sample[]): Sample => {
  const sample = samples.at(-1);
  assert.ok(sample, "No frames were recorded.");
  return sample;
};

interface Check {
  name: string;
  passed: boolean;
  details: string;
}
const report: { passed: boolean; checks: Check[]; frames: string[] } = { passed: false, checks: [], frames: [] };
function check<Details>(name: string, passed: boolean, details: Details): void {
  const result = { name, passed, details: JSON.stringify(details) };
  report.checks.push(result);
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${name} ${result.details}
`);
}

async function openStory(page: Page, story: string): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("openbot:show-agent-steps", "true"));
  await page.goto(`${storybook}/iframe.html?id=${story}&viewMode=story`, { waitUntil: "domcontentloaded" });
  await page.locator(".conversation-scroll").waitFor();
}

async function scrollToLatest(page: Page): Promise<void> {
  const scroll = page.locator(".conversation-scroll");
  await scroll.hover();
  do {
    await page.mouse.wheel(0, 20_000);
    await page.waitForTimeout(FRAME_WAIT_MS);
  } while (await scroll.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop > 1));
}

async function waitForSlide(page: Page): Promise<void> {
  const scroll = page.locator(".conversation-scroll");
  const deadline = Date.now() + 5_000;
  while (
    Date.now() < deadline &&
    (await scroll.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop > 1))
  )
    await page.waitForTimeout(100);
}

async function checkChat(page: Page, style: "classic" | "natural"): Promise<void> {
  await openStory(page, CHAT);
  const set = <Args>(args: Args) => updateStoryArgs(page, CHAT, args);
  const show = async (turn: string, frame: Frame, loaded = history) => {
    await set({ activeTurnId: turn, messages: chatMessages(turn, frame, loaded) });
    const slot = page.locator(".agent-activity-slot");
    if (frame.answer === null) await slot.getByText(`Reading part ${frame.steps}`, { exact: true }).first().waitFor();
    else if (style === "classic") await slot.locator(".agent-activity-steps").waitFor({ state: "detached" });
    await page.waitForTimeout(FRAME_WAIT_MS);
  };
  const start = async (turn: string, frame: Frame, loaded = history) => {
    const ask = page.locator('[data-chat-search-message="ask"]');
    do {
      await set({ activeTurnId: null, responseStyle: style, messages: loaded, unreadCount: 0 });
      await page.waitForTimeout(FRAME_WAIT_MS);
    } while ((await ask.count()) === 0);
    await scrollToLatest(page);
    await show(turn, frame, loaded);
  };

  let samples: Sample[] = [];
  for (const loaded of [longHistory, history]) {
    const turn = `${style}-${loaded.length}`;
    await start(turn, working(2), loaded);
    await record(page, "ask");
    for (const frame of TURN) await show(turn, frame, loaded);
    samples = await recorded(page);
    check(
      `${style}, ${loaded.length} messages: the text stays while steps and answers replace each other`,
      movedDown(samples) <= 1,
      { movedDown: movedDown(samples), frames: samples.length },
    );
  }

  if (style === "natural") return;
  await start("hide", working(12));
  await record(page, "ask");
  await page.getByRole("button", { name: "Hide steps", exact: true }).last().click();
  await page.waitForTimeout(FRAME_WAIT_MS);
  samples = await recorded(page);
  check("Hide steps leaves no empty room", last(samples).room === 0 && last(samples).below <= 1, last(samples));

  await start("reader", working(12));
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(FRAME_WAIT_MS);
  await record(page, "history-29");
  for (const frame of TURN.slice(1)) await show("reader", frame);
  samples = await recorded(page);
  const tops = new Set(samples.map(({ top }) => top));
  check("A reader who scrolled up keeps the place", tops.size === 1 && !tops.has(null), { tops: [...tops] });

  await start("long", working(12));
  await show("long", answered(12, paragraphs(14)));
  await scrollToLatest(page);
  await record(page, "ask");
  await show("long", working(13, [paragraphs(14)]));
  samples = await recorded(page);
  const status = await page.locator(".agent-activity-label").last().boundingBox();
  const visible = status !== null && status.y > 0 && status.y < 820;
  check("The status stays on screen when a long text becomes a step", visible && last(samples).room <= ROOM_LIMIT, {
    statusTop: status?.y,
    room: last(samples).room,
  });

  await start("end", working(12));
  await show("end", answered(12, paragraph));
  await show("end", working(13, [paragraph]));
  await record(page, "ask");
  await set({ activeTurnId: null });
  await page.waitForTimeout(2_000);
  samples = await recorded(page);
  const steps = samples.map((sample, index) =>
    Math.abs((sample.top ?? 0) - (samples[index - 1]?.top ?? sample.top ?? 0)),
  );
  check(
    "The room closes after the turn",
    (samples[0]?.room ?? 0) > 0 && last(samples).room === 0 && last(samples).below <= 1,
    {
      before: samples[0],
      after: last(samples),
      largestStep: Math.max(...steps),
    },
  );
}

async function checkPages(page: Page): Promise<void> {
  await openStory(page, CHAT);
  const slot = page.locator(".agent-activity-slot");
  const show = async (loaded: typeof history, steps: number) => {
    const turn = "page";
    await updateStoryArgs(page, CHAT, {
      activeTurnId: turn,
      responseStyle: "classic",
      messages: [...loaded, ...chatMessages(turn, working(steps)).slice(history.length)],
      unreadCount: 0,
    });
    await slot.getByText(`Reading part ${steps}`, { exact: true }).first().waitFor();
    await page.waitForTimeout(FRAME_WAIT_MS);
  };
  await show(history, 12);
  await scrollToLatest(page);
  await page.waitForTimeout(FRAME_WAIT_MS);
  await record(page, "ask");
  await show(history.slice(-9), 13);
  await waitForSlide(page);
  let samples = await recorded(page);
  check("A shorter page of messages leaves no empty room", last(samples).room === 0 && last(samples).below <= 1, {
    after: last(samples),
  });

  await page.setViewportSize({ width: 480, height: 820 });
  await show(longHistory, 12);
  await scrollToLatest(page);
  await page.waitForTimeout(FRAME_WAIT_MS);
  await record(page, "ask");
  for (const width of [600, 780, 940, 1100]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForTimeout(FRAME_WAIT_MS);
  }
  await page.waitForTimeout(FRAME_WAIT_MS);
  samples = await recorded(page);
  check(
    "A wider window leaves no empty room in a long chat",
    samples.every(({ room }) => room === 0),
    {
      largestRoom: Math.max(...samples.map(({ room }) => room)),
      after: last(samples),
    },
  );
}

async function checkThread(page: Page): Promise<void> {
  await openStory(page, THREAD);
  const set = (frame: Frame) =>
    updateStoryArgs(page, THREAD, {
      messages: [...history, ...answerMessages("thread", frame)],
      steps: [
        ...Array.from({ length: frame.steps }, (_, index) => ({
          id: `s-${index}`,
          kind: "thinking",
          text: `Reading part ${index + 1}`,
        })),
        ...frame.notes.map((text, index) => ({ id: `n-${index}`, kind: "thinking", text })),
      ],
      answerId: frame.answer === null ? null : "thread:assistant",
      running: true,
    });
  const steps = page.locator(".virtual-chat-row-activity .agent-activity-steps");
  do {
    await set(working(2));
    await page.waitForTimeout(FRAME_WAIT_MS);
  } while ((await page.locator('[data-chat-search-message="history-29"]').count()) === 0);
  await page.waitForTimeout(FRAME_WAIT_MS);
  await record(page, "ask");
  for (const frame of TURN) {
    await set(frame);
    await steps.waitFor({ state: frame.answer === null ? "attached" : "detached" });
    await page.waitForTimeout(FRAME_WAIT_MS);
  }
  const samples = await recorded(page);
  check("Side thread: the text stays while steps and answers replace each other", movedDown(samples) <= 1, {
    movedDown: movedDown(samples),
    frames: samples.length,
    seen: samples.some(({ top }) => top !== null),
  });
}

const browser = await chromium.launch({ channel: "chrome", args: ["--disable-smooth-scrolling"] });
try {
  const size = { viewport: { width: 1100, height: 820 } };
  const pages = await Promise.all([
    browser.newPage(size),
    browser.newPage(size),
    browser.newPage(size),
    browser.newPage(size),
  ]);
  for (const page of pages) page.setDefaultTimeout(120_000);
  const [classic, natural, thread, loaded] = pages;
  await Promise.all([
    checkChat(classic, "classic"),
    checkChat(natural, "natural"),
    checkThread(thread),
    checkPages(loaded),
  ]);
  report.passed = report.checks.length === 11 && report.checks.every(({ passed }) => passed);
} finally {
  await browser.close();
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}
assert.ok(report.passed, "The chat moved. See report.json.");
