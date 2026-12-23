import assert from "node:assert/strict";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { translateFor } from "@openbot/i18n";
import { chromium, type Page } from "playwright-core";
import { argument, writeReport } from "./channel-e2e-support";

const storybook = argument("storybook");
assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");
const t = translateFor("en");
const updating = t("dashboard.doc.updating", { agent: "\n" }).split("\n").at(-1) ?? "";
const INBOX_CHOICES = 21;
const REPORT_CHOICES = 12;

async function openStory(page: Page) {
  const url = new URL("/iframe.html", storybook);
  url.searchParams.set("id", "features-dashboard--many-choices");
  url.searchParams.set("viewMode", "story");
  await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 155000 });
}

async function choose(page: Page, label: string, count: number) {
  const buttons = page.getByRole("button", { name: label, exact: true });
  await buttons.first().waitFor({ timeout: 155000 });
  assert.ok((await buttons.count()) >= count, `The page shows fewer than ${count} ${label} buttons.`);
  for (let index = 0; index < count; index += 1) await buttons.nth(index).click();
}

async function send(page: Page): Promise<string> {
  await page.getByRole("button", { name: t("dashboard.doc.ask.send"), exact: true }).click();
  const status = page.locator(".dashboard-ask-status");
  await status.waitFor({ timeout: 30000 });
  return (await status.innerText()).trim();
}

async function openPage(page: Page, title: string) {
  await page.getByRole("button", { name: t("dashboard.tabs.open"), exact: true }).click();
  await page.getByRole("menuitem").filter({ hasText: title }).first().click();
  await page.getByText(title, { exact: false }).first().waitFor({ timeout: 30000 });
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, locale: "en-US" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  await openStory(page);

  await choose(page, "Save", INBOX_CHOICES);
  const inboxStatus = await send(page);
  const failed = t("dashboard.error.askUpdate");
  assert.ok(!inboxStatus.includes(failed), `21 choices on one block failed: ${inboxStatus}`);
  assert.ok(updating !== "" && inboxStatus.includes(updating), `Unexpected status: ${inboxStatus}`);

  await openPage(page, "Long reports");
  await choose(page, "Keep", REPORT_CHOICES);
  const reportsStatus = await send(page);
  const tooLong = `${failed} ${t("error.agent.messageTooLong")}`;
  assert.equal(reportsStatus, tooLong);

  assert.deepEqual(errors, []);
  const report = {
    storybook,
    inbox: { choices: INBOX_CHOICES, status: inboxStatus },
    reports: { choices: REPORT_CHOICES, status: reportsStatus },
    messageLimit: INPUT_LIMITS.messageText,
  };
  writeReport("dashboard-many-choices-e2e", report);
  process.stdout.write(`PASS ${JSON.stringify(report)}\n`);
} finally {
  await browser.close();
}
