import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { translateFor } from "@openbot/i18n";
import { ChannelClient, connectChannelE2e, waitFor, writeReport } from "./channel-e2e-support";

const NAME = "chat-file-click-e2e";
const OUT = resolve(import.meta.dirname, "../.openbot-build", NAME);
const UI_WAIT_MS = 6_000;
const REPLY_WAIT_MS = 45_000;
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const english = translateFor("en");
const id = crypto.randomUUID().slice(0, 8);

type Author = "user" | "agent";

interface Click {
  author: Author;
  button: string;
  opened: boolean;
  problem?: string;
}

interface Report {
  clicks: Click[];
  sentPictureInViewer?: boolean;
  ambiguous?: string;
  pageErrors: string[];
  screenshots: string[];
  passed: boolean;
}

const report: Report = { clicks: [], pageErrors: [], screenshots: [], passed: false };
const session = await connectChannelE2e(NAME);
const { page } = session;
page.on("pageerror", (error) => report.pageErrors.push(error.stack ?? error.message));
page.setDefaultTimeout(UI_WAIT_MS);
await page.keyboard.press("Escape");
const client = new ChannelClient(page);
mkdirSync(OUT, { recursive: true });

const rootName = `e2e-click-root-${id}.md`;
const nestedImage = `e2e-click-storyboard-${id}.png`;
const nestedText = `e2e-click-nested-${id}.md`;
const partialPath = `9x16-${id}/e2e-click-frame-${id}.png`;
const sharedName = `e2e-click-shared-${id}.md`;
const twiceName = `e2e-click-twice-${id}.md`;
const attachedImage = `e2e-click-attached-${id}.png`;
const attachedText = `e2e-click-attached-${id}.md`;
const sharedFile = join(homedir(), "OpenBot", "Shared", sharedName);
const ownFiles = [sharedFile];

const conversation = () => page.getByRole("main", { name: english("conversation.view.label") });
const preview = () => page.getByRole("complementary", { name: english("preview.panel.label"), exact: true });
const openTab = (fileName: string) =>
  conversation()
    .getByRole("tab", { selected: true })
    .and(page.getByTitle(fileName, { exact: true }));
const button = (author: Author, name: string) =>
  conversation()
    .locator(`[data-author="${author === "user" ? "user" : "assistant"}"]`)
    .getByRole("button", { name, exact: true })
    .last();

async function shot(label: string): Promise<void> {
  const path = resolve(OUT, `${label}.png`);
  await page.screenshot({ path });
  report.screenshots.push(path);
}

async function emptyPanel(): Promise<void> {
  const open = conversation().getByRole("button", { name: english("conversation.sidePanel.open"), exact: true });
  const launcher = page.getByRole("navigation", { name: english("conversation.sidePanel.launcher"), exact: true });
  const tabs = conversation().locator(".side-panel-tab-close");
  await launcher.or(open).or(tabs).first().waitFor({ timeout: UI_WAIT_MS });
  if (await open.count()) await open.first().click();
  await launcher.or(tabs).first().waitFor({ timeout: UI_WAIT_MS });
  for (let count = await tabs.count(); count > 0; count -= 1) {
    await tabs.last().click({ timeout: UI_WAIT_MS });
    await waitFor(
      page,
      "the side panel tab to close",
      () => tabs.count(),
      (left) => left < count,
      UI_WAIT_MS,
    );
  }
  await launcher.waitFor({ timeout: UI_WAIT_MS });
}

async function clickFile(author: Author, name: string, fileName: string): Promise<void> {
  await emptyPanel();
  const click: Click = { author, button: name, opened: false };
  report.clicks.push(click);
  try {
    await button(author, name).click({ timeout: UI_WAIT_MS });
    await openTab(fileName).waitFor({ timeout: UI_WAIT_MS });
    await preview().waitFor({ timeout: UI_WAIT_MS });
    click.opened = true;
  } catch (error) {
    const alerts = await page.getByRole("alert").allInnerTexts();
    click.problem = alerts.filter(Boolean).join(" | ") || String(error).slice(0, 200);
    await page.keyboard.press("Escape");
  }
}

try {
  const [agent] = await client.agents();
  assert.ok(agent, "This check needs one visible agent.");
  const folder = join(agent.workspacePath, `e2e-click-${id}`);
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, content);
  };
  ownFiles.push(folder, join(agent.workspacePath, rootName));
  write(join(agent.workspacePath, rootName), "# Root\n");
  write(join(folder, "christmas", nestedImage), PIXEL);
  write(join(folder, "notes", nestedText), "# Nested\n");
  write(join(folder, partialPath), PIXEL);
  write(join(folder, "one", twiceName), "# One\n");
  write(join(folder, "two", twiceName), "# Two\n");
  write(sharedFile, "# Shared\n");

  await page
    .getByRole("navigation", { name: english("sidebar.nav.label") })
    .getByRole("button", { name: new RegExp(`^${agent.name}[,.]`) })
    .first()
    .click();
  await conversation().getByRole("heading", { level: 1, name: agent.name }).waitFor({ timeout: UI_WAIT_MS });
  const draftIds = await page.evaluate(
    async (files) =>
      (
        await window.openbot.agent.importAttachmentData(
          files.map((file) => ({ ...file, bytes: new Uint8Array(file.bytes) })),
        )
      ).map((draft) => draft.id),
    [
      { name: attachedImage, mimeType: "image/png", bytes: [...PIXEL] },
      { name: attachedText, mimeType: "text/markdown", bytes: [...Buffer.from("# Attached\n")] },
    ],
  );
  const list = [
    `- [${rootName}](${rootName})`,
    `- \`${nestedImage}\``,
    `- [${nestedText}](${nestedText})`,
    `- \`${partialPath}\``,
    `- [${sharedName}](~/OpenBot/Shared/${sharedName})`,
    `- \`${twiceName}\``,
  ].join("\n");
  client.chatted.add(agent.id);
  await page.evaluate((input) => window.openbot.agent.sendMessage(input), {
    agentId: agent.id,
    text: `Reply with exactly the list below and nothing else. Do not use tools.\n\n${list}`,
    attachmentDraftIds: draftIds,
    clientMessageId: crypto.randomUUID(),
  });

  const workspace = (name: string) => english("chat.file.openWorkspace", { name });
  const linked: [label: string, fileName: string][] = [
    [workspace(rootName), rootName],
    [workspace(nestedImage), nestedImage],
    [workspace(nestedText), nestedText],
    [workspace(partialPath.split("/").at(-1) ?? ""), partialPath.split("/").at(-1) ?? ""],
    [english("chat.file.openShared", { name: sharedName }), sharedName],
  ];
  await conversation()
    .getByRole("button", { name: workspace(rootName), exact: true })
    .nth(1)
    .waitFor({ timeout: REPLY_WAIT_MS });
  await button("user", english("attachment.preview", { name: attachedImage })).click();
  await page.getByRole("dialog").filter({ hasText: attachedImage }).waitFor();
  report.sentPictureInViewer = true;
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await clickFile("user", english("attachment.preview", { name: attachedText }), attachedText);
  for (const author of ["user", "agent"] as const) {
    for (const [label, fileName] of linked) {
      await clickFile(author, label, fileName);
      if (fileName === nestedImage) await shot(`${author}-nested-image`);
    }
  }
  assert.deepEqual(
    report.clicks.filter((click) => !click.opened),
    [],
    "Each click opens the file on the right.",
  );

  await emptyPanel();
  await button("agent", workspace(twiceName)).click();
  const alert = page.getByRole("alert").filter({ hasText: twiceName }).first();
  await alert.waitFor({ timeout: UI_WAIT_MS });
  report.ambiguous = await alert.innerText();
  assert.deepEqual(report.pageErrors, []);
  report.passed = true;
} catch (error) {
  await shot("failure").catch(() => undefined);
  throw error;
} finally {
  await client.cleanup();
  for (const path of ownFiles) rmSync(path, { recursive: true, force: true });
  writeReport(NAME, report);
  await session.close();
}
