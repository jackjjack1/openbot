import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const storybook = process.argv.find((arg) => arg.startsWith("--storybook="))?.slice("--storybook=".length);
assert.ok(storybook, "Pass --storybook=<url> with the URL from bun run storybook.");
const out = resolve(import.meta.dirname, "../.openbot-build/sign-in-code-field-e2e");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const steps: Record<string, string> = {};
const report = { passed: false, steps };

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.goto(`${storybook}/iframe.html?id=auth-otpinput--idle&viewMode=story`);
  const slots = page.locator("[data-otp-index]");
  await slots.first().waitFor();
  const last = (await slots.count()) - 1;
  const clickSlot = async (index: number) => {
    const box = await slots.nth(index).boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const expectCode = async (step: string, expected: string) => {
    const code = (await slots.allInnerTexts()).map((text) => text.trim() || "_").join("");
    steps[step] = code;
    assert.equal(code, expected.padEnd(last + 1, "_"), step);
  };
  await clickSlot(Math.ceil(last / 2));
  await page.keyboard.type("ABC");
  await expectCode("Type after a click in the middle of the empty field", "ABC");
  await clickSlot(last);
  await page.keyboard.type("D");
  await expectCode("Type after a click on the last box", "ABCD");
  await clickSlot(1);
  await page.keyboard.type("X");
  await expectCode("Correct one box", "AXCD");
  await page.keyboard.press("End");
  await page.keyboard.type("E");
  await expectCode("Continue after End", "AXCDE");
  report.passed = true;
} finally {
  await browser.close();
  writeFileSync(resolve(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}
