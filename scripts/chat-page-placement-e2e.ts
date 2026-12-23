import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  type ChatPageSource,
  chatPageLink,
  isChatPageToken,
  placedChatPages,
  splitChatPages,
  withChatPageLinks,
  withChatPageTitles,
} from "@openbot/contracts/chat-page-links";
import { translateFor } from "@openbot/i18n";
import { Marked } from "marked";
import type { Locator, Page } from "playwright-core";
import { argument, ChannelClient, connectChannelE2e, SHORT_PROMPT, waitFor, writeReport } from "./channel-e2e-support";

const OUT = resolve(import.meta.dirname, "../.openbot-build/chat-page-placement-e2e");
const UI_WAIT_MS = 30_000;
const english = translateFor("en");
const markdown = new Marked({ gfm: true, breaks: true });
const lex = (text: string) => markdown.lexer(text);
const pageId = (digit: string) => `visual-reply:${digit.repeat(32)}`;
const page = (id: string, turnId = "turn"): ChatPageSource => ({ id, turnId, page: true, replyText: null });
const reply = (replyText: string | null, turnId = "turn", id = "reply"): ChatPageSource => ({
  id,
  turnId,
  page: false,
  replyText,
});
const blocks = (text: string, placed: readonly string[]) =>
  splitChatPages(lex(text), new Set(placed))
    .filter((token) => token.type !== "space")
    .map((token) => (isChatPageToken(token) ? token.messageId : token.type));

function checkPlacement(): string[] {
  const a = pageId("a");
  const b = pageId("b");
  const link = (id: string) => chatPageLink("Plan [B]", id);
  const both = `One\n\n${link(a)}\n\nTwo\n${link(b)}\nThree`;
  const placed = placedChatPages([page(a), page(b), reply(both)], lex);
  assert.deepEqual([...placed.replyByPage.keys()], [a, b]);
  assert.deepEqual(blocks(both, [a, b]), ["paragraph", a, "paragraph", b, "paragraph"]);
  const raw = splitChatPages(lex(both), new Set([a, b]));
  assert.equal(raw.map((token) => token.raw).join(""), both, "The split changes the length of the reply.");
  assert.deepEqual(blocks(`${link(a)}\n\n${link(a)}`, [a]), [a, "paragraph"], "A page shows two times.");
  const stays = (sources: ChatPageSource[], label: string) =>
    assert.equal(placedChatPages(sources, lex).replyByPage.size, 0, label);
  stays([page(a), reply(`See ${link(a)} here`)], "A link in a sentence moves the page.");
  stays([page(a), reply(`- ${link(a)}`)], "A link in a list moves the page.");
  stays([page(a), reply(`\`\`\`\n${link(a)}\n\`\`\``)], "A link in code moves the page.");
  stays([page(a, "earlier"), reply(link(a))], "A link moves the page of an earlier turn.");
  stays([page(a), reply(null)], "A note moves the page.");
  stays([reply(link(a))], "A link to a missing page hides something.");
  assert.equal(withChatPageTitles(`Before\n${link(a)}`), "Before\nPlan [B]");
  assert.equal(
    withChatPageLinks(link(a), () => b),
    link(b),
  );
  return ["two pages", "repeat", "sentence", "list", "code", "earlier turn", "note", "missing page", "titles", "moved"];
}

const PROMPT = `Do these steps exactly.
1. Call the html_render tool with the title "First page" and this HTML: <!doctype html><html><body><button id="b" type="button" onclick="this.textContent='First clicked'">First button</button></body></html>
2. Call the html_render tool with the title "Second page" and this HTML: <!doctype html><html><body><button id="b" type="button" onclick="this.textContent='Second clicked'">Second button</button></body></html>
3. Write one final reply with five parts, each with a blank line before and after it: the text ALPHA, the link that the first call returned alone on its line, the text BRAVO, the link that the second call returned alone on its line, the text CHARLIE.`;

interface Report {
  placement: string[];
  desktop?: { order: string[]; iframes: number; unreadDivider: boolean; clicked: string; fullScreen: boolean };
  screenshots: string[];
  pageErrors: string[];
  passed: boolean;
}

async function clickInPage(target: Page, frame: Locator, button: Locator): Promise<void> {
  const inner = await button.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  let last = "";
  const point = await waitFor(
    target,
    "the page is still and nothing covers it",
    () =>
      frame.evaluate((element, offset) => {
        const { x, y } = element.getBoundingClientRect();
        const at = { x: x + offset.x, y: y + offset.y };
        const open = document.elementFromPoint(at.x, at.y) === element;
        if (!open) element.scrollIntoView({ block: "center", behavior: "instant" });
        return { ...at, open };
      }, inner),
    (value) => {
      const key = JSON.stringify(value);
      const still = key === last;
      last = key;
      return value.open && still;
    },
    UI_WAIT_MS,
  );
  await target.mouse.click(point.x, point.y);
}

async function drawnOrder(target: Page): Promise<{ order: string[]; iframes: number }> {
  return target.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const row = [...main.querySelectorAll("[data-chat-search-message]")].findLast(
      (element) =>
        element.textContent?.includes("ALPHA") &&
        element.textContent.includes("CHARLIE") &&
        element.querySelector("iframe"),
    );
    const order: string[] = [];
    const walker = document.createTreeWalker(row ?? document.createElement("div"));
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof HTMLIFrameElement) order.push(node.title);
      else if (node instanceof Text && /^(?:ALPHA|BRAVO|CHARLIE)$/u.test(node.data.trim()))
        order.push(node.data.trim());
    }
    return { order, iframes: main.querySelectorAll("iframe").length };
  });
}

mkdirSync(OUT, { recursive: true });
const report: Report = { placement: checkPlacement(), screenshots: [], pageErrors: [], passed: false };
if (process.argv.includes("--placement-only")) {
  report.passed = true;
  writeReport("chat-page-placement-e2e", report);
} else {
  const session = await connectChannelE2e("chat-page-placement-e2e");
  const desktop = session.page;
  desktop.on("pageerror", (error) => report.pageErrors.push(error.stack ?? error.message));
  const client = new ChannelClient(desktop);
  const name = `E2E placement ${crypto.randomUUID().slice(0, 4)}`;
  try {
    const agents = await client.agents();
    const agent = agents.find((candidate) => candidate.id === argument("agent")) ?? agents[0];
    assert.ok(agent, "This check needs one visible agent.");
    const channel = await client.create(name, [agent.id], agent.id);
    for (const [index, prompt] of [SHORT_PROMPT, PROMPT].entries()) {
      await client.send(channel.id, prompt, agent.id);
      await waitFor(
        desktop,
        `turn ${index + 1} ends`,
        () => client.read(channel.id),
        (state) =>
          state.tasks.length > index &&
          ["completed", "failed", "paused", "cancelled"].includes(state.tasks.at(-1)?.state ?? ""),
      );
    }
    await desktop
      .getByRole("navigation", { name: english("sidebar.nav.label") })
      .getByRole("button", { name: new RegExp(`^${name}[,.]`, "u") })
      .first()
      .click();
    const wanted = ["ALPHA", "First page", "BRAVO", "Second page", "CHARLIE"];
    const drawn = await waitFor(
      desktop,
      "the pages show between the paragraphs",
      () => drawnOrder(desktop),
      ({ order }) => order.join() === wanted.join(),
      UI_WAIT_MS,
    );
    assert.equal(drawn.iframes, 2, "A page also shows above the reply.");
    const divider = desktop.getByRole("separator", { name: english("chat.unread.dividerLabel"), exact: true });
    await divider.waitFor({ state: "attached", timeout: UI_WAIT_MS });
    const frame = desktop.locator('iframe[title="First page"]');
    const button = frame.contentFrame().getByRole("button");
    await button.waitFor({ timeout: UI_WAIT_MS });
    await clickInPage(desktop, frame, button);
    const clicked = await waitFor(
      desktop,
      "the page runs its script",
      () => button.innerText(),
      (text) => text === "First clicked",
      UI_WAIT_MS,
    );
    const shot = async (label: string) => {
      const path = resolve(OUT, `${label}.png`);
      await desktop.screenshot({ path });
      report.screenshots.push(path);
    };
    await shot("desktop");
    await frame.hover();
    await desktop
      .getByRole("button", { name: english("chat.visual.fullScreen"), exact: true })
      .first()
      .click();
    const fullScreen = await waitFor(
      desktop,
      "the page goes full screen",
      () => frame.evaluate((element) => element.closest("[popover]")?.matches(":popover-open") === true),
      Boolean,
      UI_WAIT_MS,
    );
    await shot("full-screen");
    assert.equal(await button.innerText(), clicked, "The page loaded again in full screen.");
    await desktop.keyboard.press("Escape");
    report.desktop = { ...drawn, unreadDivider: true, clicked, fullScreen };
    assert.deepEqual(report.pageErrors, []);
    report.passed = true;
  } finally {
    await client.cleanup();
    writeReport("chat-page-placement-e2e", report);
    await session.close();
  }
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
