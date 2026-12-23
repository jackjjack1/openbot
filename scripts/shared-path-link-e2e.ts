import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { translateFor } from "@openbot/i18n";
import { ChannelClient, connectChannelE2e, writeReport } from "./channel-e2e-support";

const UI_WAIT_MS = 15_000;
const english = translateFor("en");
const service = process.argv.includes("--test-client") ? "test-client" : "app";
const reportName = `shared-path-link-e2e/${service}`;
const OUT = resolve(import.meta.dirname, "../.openbot-build", reportName);
const id = crypto.randomUUID().slice(0, 8);
const channelName = `E2E paths ${id}`;
const folderName = `e2e-paths-${id}`;
const folder = join(homedir(), "OpenBot", "Shared", folderName);
const sharedPath = (name: string) => `~/OpenBot/Shared/${folderName}/${name}`;
const files = {
  bracketFirst: "(สำเนา) โลโก้.md",
  bracketLater: "โลโก้ (ฉบับจริง).md",
  squareBracket: "[final] sign.md",
  spaced: "logo final.md",
  folderWithSpaces: "Client Files/logo.md",
  plain: "logo-final.md",
};
const extensionless = "notes";
const sentenceNames = [`${extensionless} with readme.md`, `${extensionless} and updated docs/readme.md`];
const missingName = "gone (old).md";
const contentOf = (name: string) => `Content of ${name.replace(/[^\p{L}\p{M}\p{N} ]/gu, " ").trim()}`;

interface Report {
  service: string;
  opened: string[];
  sentenceOpensShorterPath: boolean;
  missingNamesWholeFile: boolean;
  cutNameLinks: number;
  unnamedFolderLinks: number;
  pageErrors: string[];
  screenshots: string[];
  passed: boolean;
}

const report: Report = {
  service,
  opened: [],
  sentenceOpensShorterPath: false,
  missingNamesWholeFile: false,
  cutNameLinks: 0,
  unnamedFolderLinks: 0,
  pageErrors: [],
  screenshots: [],
  passed: false,
};
const session = await connectChannelE2e("shared-path-link-e2e", service);
const { page } = session;
page.on("pageerror", (error) => report.pageErrors.push(error.stack ?? error.message));
const client = new ChannelClient(page);
const conversation = () => page.getByRole("main", { name: english("conversation.view.label") });
const panel = () => page.getByRole("complementary", { name: english("preview.panel.label"), exact: true });
const link = (name: string) =>
  conversation().getByRole("button", { name: english("chat.file.openShared", { name }), exact: true });

async function shot(label: string): Promise<void> {
  const path = join(OUT, `${label}.png`);
  await page.screenshot({ path });
  report.screenshots.push(path);
}

try {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(join(folder, "Client Files"), { recursive: true });
  for (const name of Object.values(files)) writeFileSync(join(folder, name), `${contentOf(name)}\n`);
  writeFileSync(join(folder, extensionless), "");

  const channel = await client.create(channelName, [], null);
  await page
    .getByRole("navigation", { name: english("sidebar.nav.label") })
    .getByRole("button", { name: new RegExp(`^${channelName}[,.]`) })
    .first()
    .click();
  await client.send(
    channel.id,
    [
      ...Object.values(files).map((name) => `- ${sharedPath(name)}`),
      ...sentenceNames.map((name) => `- ${sharedPath(name)}`),
      `- ${sharedPath(missingName)}`,
      `- Saved in ${sharedPath("")}`,
    ].join("\n"),
    null,
  );
  await link(files.plain).waitFor({ timeout: UI_WAIT_MS });
  await link(folderName).waitFor({ timeout: UI_WAIT_MS });
  report.cutNameLinks = (await link("logo").count()) + (await link("Client").count()) + (await link("gone").count());
  report.unnamedFolderLinks = await link("Shared file").count();
  await shot("links");

  for (const name of Object.values(files)) {
    await link(name).press("Enter", { timeout: UI_WAIT_MS });
    await panel().getByText(contentOf(name), { exact: true }).waitFor({ timeout: UI_WAIT_MS });
    report.opened.push(name);
  }
  await shot("opened");

  for (const sentenceName of sentenceNames) {
    await link(files.plain).press("Enter", { timeout: UI_WAIT_MS });
    await page.getByRole("tab", { name: files.plain, exact: true, selected: true }).waitFor({ timeout: UI_WAIT_MS });
    await link(sentenceName).press("Enter", { timeout: UI_WAIT_MS });
    await page.getByRole("tab", { name: extensionless, exact: true, selected: true }).waitFor({ timeout: UI_WAIT_MS });
  }
  report.sentenceOpensShorterPath = true;

  await link(missingName).press("Enter", { timeout: UI_WAIT_MS });
  await page
    .getByRole("alert")
    .filter({ hasText: missingName })
    .or(page.getByRole("status").filter({ hasText: missingName }))
    .first()
    .waitFor({ timeout: UI_WAIT_MS });
  report.missingNamesWholeFile = true;
  await shot("missing");

  assert.equal(report.cutNameLinks, 0, "A plain-text shared path must not link part of a file name.");
  assert.equal(report.unnamedFolderLinks, 0, "A folder link must show the folder name.");
  assert.deepEqual(report.pageErrors, []);
  report.passed = true;
} catch (error) {
  await shot("failure").catch(() => undefined);
  throw error;
} finally {
  await client.cleanup();
  rmSync(folder, { recursive: true, force: true });
  writeReport(reportName, report);
  await session.close();
}
