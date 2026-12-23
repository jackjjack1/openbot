import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary, AttachmentSummary, ConversationMessage } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { HistoryTools } from "../src/backend/agent/history-tools";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const RESULT_LIMIT = 8_000;
const root = await mkdtemp(join(tmpdir(), "openbot-attachment-search-"));
const out = resolve(import.meta.dirname, "../.openbot-build/history-attachment-search-e2e");
const threadId = "openbot-thread-viewer";
const agent = {
  id: "viewer",
  provider: "codex",
  name: "Viewer",
  title: "Viewer",
  description: "",
  notifications: false,
  model: "gpt-6.2-sol",
  reasoningEffort: "medium",
  threadId,
  workspacePath: root,
  preview: "",
  updatedAt: "2026-12-18T04:00:00.000Z",
  avatarSeed: "viewer",
  avatarHue: null,
  avatarUrl: null,
} satisfies AgentSummary;

function file(id: string, name: string, mimeType: string): AttachmentSummary {
  return { id, name, size: 5_000, kind: "file", mimeType, previewKind: "none", previewUrl: null };
}

function sent(id: string, minute: number, text: string, attachments: AttachmentSummary[] = []): ConversationMessage {
  return {
    id,
    turnId: `turn-${id}`,
    author: "user",
    text,
    createdAt: new Date(Date.parse("2026-12-15T18:00:00.000Z") + minute * 60_000).toISOString(),
    status: "completed",
    ...(attachments.length ? { attachments } : {}),
  };
}

const video = sent("video", 1, "", [file("file-video", "IMG_4242.MOV", "video/quicktime")]);
const photoText = `${"Opening words. ".repeat(20)}This is the harbour at sunset.`;
const photo = sent("photo", 2, photoText, [file("file-photo", "boats.png", "image/png")]);
const secret = sent("secret", 3, "", [file("file-secret", "report-privateValue.pdf", "application/pdf")]);
const many = sent(
  "many",
  4,
  "Ten long names.",
  Array.from({ length: 10 }, (_, index) => file(`file-many-${index}`, `${"n".repeat(230)}-${index}.csv`, "text/plain")),
);
const question = sent("question", 5, "I sent you a video. Can you see the video?");

const database = new OpenBotDatabase(root);
try {
  await runCauseEffect(database.initialize());
  database.replaceAgents("attachment-search", [agent], "agents.imported");
  database.persistConversation(
    { agentId: agent.id, threadId, activeTurnId: null, revision: 0, messages: [video, photo, secret, many, question] },
    "conversation.seeded",
  );
  const history = new HistoryTools({
    store: new AgentStore(root, root, database),
    redact: (text) => text.replaceAll("privateValue", "•••"),
    capturedSteps: () => Effect.succeed(null),
    pageText: () => Effect.succeed(null),
    recentThreads: () => [],
  });
  const messagesOf = (response: Effect.Success<ReturnType<HistoryTools["call"]>>) => {
    const item = response.contentItems[0];
    assert.ok(item?.type === "inputText");
    assert.doesNotMatch(item.text, /privateValue/);
    const result = JSON.parse(item.text);
    assert.ok(isDynamicRecord(result) && Array.isArray(result.messages));
    return { messages: result.messages.filter(isDynamicRecord), size: JSON.stringify(response).length };
  };
  const searchChat = async (query: string) =>
    messagesOf(await runCauseEffect(history.call(agent.id, threadId, "history_search", { query })));
  const searchAll = async (query: string) =>
    messagesOf(await runCauseEffect(history.searchAll(agent.id, threadId, { query })));
  const read = async (messageId: string) =>
    messagesOf(await runCauseEffect(history.call(agent.id, threadId, "history_read", { messageId }))).messages[0];
  const report: Record<string, { found: unknown[]; size: number }> = {};
  for (const [scope, search] of [
    ["chat", searchChat],
    ["all", searchAll],
  ] as const) {
    const find = async (query: string) => {
      const page = await search(query);
      report[`${scope}: ${query}`] = { found: page.messages.map((message) => message.messageId), size: page.size };
      assert.ok(page.size <= RESULT_LIMIT, `${scope} ${query}: ${page.size} characters`);
      return page.messages;
    };
    const ids = async (query: string) => (await find(query)).map((message) => message.messageId);
    assert.deepEqual(await ids("video"), [question.id, video.id]);
    assert.deepEqual(await ids("mov"), [video.id]);
    assert.deepEqual(await ids("IMG_4242.MOV"), [video.id]);
    const [found] = await find("quicktime");
    assert.deepEqual(found?.attachments, (await read(video.id))?.attachments);
    assert.deepEqual(found?.attachments, [
      { id: "file-video", name: "IMG_4242.MOV", mimeType: "video/quicktime", size: 5_000 },
    ]);
    assert.deepEqual([found?.offset, found?.nextOffset, found?.totalCharacters], [0, null, 0]);

    const [byName] = await find("boats.png");
    assert.equal(byName?.offset, 0);
    assert.equal(byName?.totalCharacters, photoText.length);
    assert.equal(byName?.text, photoText);
    const [byBoth] = await find("harbour png");
    assert.equal(byBoth?.messageId, photo.id);
    assert.equal(byBoth?.offset, photoText.indexOf("harbour") - 100);
    assert.ok(Array.isArray(byBoth?.attachments) && byBoth.attachments.length === 1);

    assert.deepEqual(await ids("privateValue"), []);
    const [masked] = await find("report pdf");
    assert.ok(Array.isArray(masked?.attachments));
    assert.equal(masked.attachments[0]?.name, "report-•••.pdf");

    const [long] = await find("csv");
    assert.equal(long?.messageId, many.id);
    assert.ok(Array.isArray(long?.attachments));
    assert.equal(long.attachments.length + Number(long.attachmentsOmitted ?? 0), 10);
    assert.deepEqual(await ids("nothing-like-this"), []);
  }
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), `${JSON.stringify({ report, passed: true }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  database.close();
  await rm(root, { recursive: true, force: true });
}
