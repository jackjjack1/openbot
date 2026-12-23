import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import {
  emailReaderDocument,
  preparedEmailReaderDocument,
  showEmailPictures,
} from "../apps/mobile/src/features/email/components/email-reader-document";
import { checkReaderScript } from "./build-mobile-email-reader";

const root = resolve(import.meta.dirname, "..");
const out = resolve(root, ".openbot-build/mobile-email-reader");
const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const site = "https://example.invalid";
const link = `${site}/survey/${"ab".repeat(300)}`;
const newsletter = `</script><script>parent.document.title="unsafe"</script><form><input></form>
  <iframe src="${site}/blocked"></iframe>
  <style>td{padding:24px;background-image:url(${site}/background.png)}</style>
  <table style="width:640px;min-width:640px"><tr><td>
    <img alt="Logo" src="http://example.invalid/logo.png" width="36">
    <h2>How is it going?</h2>
    <a style="display:inline-block;padding:12px;background:#123456;color:white" href="${link}">Take the survey</a>
    <p><a href="mailto:test@example.invalid?subject=Feedback">Reply</a></p>
    <img width="42" src="cid:test"><img width="42" src="cid:test">
    <div style="position:absolute;left:9999px;width:1px;height:1px"></div>
  </td></tr></table>`;

declare global {
  interface Window {
    readerEvents: string[];
    openbotEmail: {
      receivePicture(id: string, data: string): void;
      showPictures(source: string): void;
    };
  }
}

await mkdir(out, { recursive: true });
await checkReaderScript();
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true });
  page.setDefaultTimeout(4000);
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    requests.push(route.request().url());
    if (route.request().headers().referer) errors.push("Picture sent a referrer");
    return route.fulfill({ contentType: "image/png", body: Buffer.from(pixel, "base64") });
  });
  const bridge = `<script>window.readerEvents=[];window.ReactNativeWebView={postMessage:s=>window.readerEvents.push(s)}</script>`;
  const html = emailReaderDocument(newsletter, "Message");
  await page.setContent(html.replace("<head>", `<head>${bridge}`));
  await page.waitForFunction(() => window.readerEvents.some((value) => /^size:[1-9]\d*:1$/u.test(value)));
  const frame = page.frameLocator("iframe");
  assert.equal(await frame.locator("form,input,script,iframe").count(), 0);
  assert.equal(await page.title(), "");
  assert.equal(await frame.locator("h2").innerText(), "How is it going?");
  const action = frame.getByRole("link", { name: "Take the survey" });
  assert.equal(await action.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(18, 52, 86)");
  assert.equal(
    await frame
      .locator("body")
      .innerText()
      .then((text) => text.includes(link)),
    false,
  );
  await action.click();
  await frame.getByRole("link", { name: "Reply" }).click();
  const events = await page.evaluate(() => window.readerEvents);
  assert(events.includes(`link:${link}`));
  assert(events.includes("link:mailto:test@example.invalid?subject=Feedback"));
  assert(events.includes("inline:test"));
  await page.evaluate((uri) => window.openbotEmail.receivePicture("test", uri), `data:image/png;base64,${pixel}`);
  await frame.locator('img[src^="data:"]').last().waitFor();
  await page.setViewportSize({ width: 375, height: 640 });
  await page.waitForFunction(() => document.querySelector("iframe")?.clientWidth === 375);
  assert.deepEqual(requests, []);
  await page.screenshot({ path: resolve(out, "newsletter.png") });
  await page.evaluate(showEmailPictures(newsletter));
  await frame.locator('img[alt="Logo"]').waitFor();
  await page.waitForFunction(
    () => document.querySelector("iframe")?.contentDocument?.querySelectorAll('img[src^="data:"]').length === 2,
  );
  assert.deepEqual(requests.sort(), [`${site}/background.png`, `${site}/logo.png`]);
  const finalEvents = await page.evaluate(() => window.readerEvents);
  assert.equal(finalEvents.filter((value) => value.startsWith("inline:")).length, 1);
  assert(!finalEvents.includes("failed"));
  const prepared = finalEvents.filter((event) => event.startsWith("prepared:"));
  assert.equal(prepared.length, 1);
  const reopened = preparedEmailReaderDocument(prepared[0] ?? "", "Message");
  assert(reopened);
  await page.goto("about:blank");
  await page.setContent(reopened.replace("<head>", `<head>${bridge}`));
  await page.waitForFunction(() => window.readerEvents.some((value) => /^size:[1-9]\d*:1$/u.test(value)));
  assert.equal(await frame.locator("form,input,script,iframe").count(), 0);
  assert.equal(await page.title(), "");
  assert.equal(await frame.locator("h2").innerText(), "How is it going?");
  assert.equal(await action.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(18, 52, 86)");
  await action.click();
  const cachedEvents = await page.evaluate(() => window.readerEvents);
  assert(cachedEvents.includes(`link:${link}`));
  assert(cachedEvents.includes("inline:test"));
  assert(!cachedEvents.some((event) => event.startsWith("prepared:")));
  assert.deepEqual(requests.sort(), [`${site}/background.png`, `${site}/logo.png`]);
  await page.evaluate(showEmailPictures(newsletter));
  await frame.locator('img[alt="Logo"]').waitFor();
  assert.equal(await page.title(), "");
  assert.deepEqual(errors, []);
  const report = {
    sizes: finalEvents.filter((value) => value.startsWith("size:")),
    cachedSizes: cachedEvents.filter((value) => value.startsWith("size:")),
    requests,
    errors,
  };
  await writeFile(resolve(out, "report.json"), JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify(report));
} finally {
  await browser.close();
}
