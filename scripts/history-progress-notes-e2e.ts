import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary, ConversationMessage, ConversationTurnTrace } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { capturedNote } from "../src/backend/agent/handoff-tool-steps";
import { HistoryTools } from "../src/backend/agent/history-tools";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const root = await mkdtemp(join(tmpdir(), "openbot-progress-notes-"));
const out = resolve(import.meta.dirname, "../.openbot-build/history-progress-notes-e2e");
const agent = {
  id: "watcher",
  provider: "codex",
  name: "Watcher",
  title: "Watcher",
  description: "",
  notifications: false,
  model: "gpt-6.2-sol",
  reasoningEffort: "medium",
  threadId: "openbot-thread-watcher",
  workspacePath: root,
  preview: "",
  updatedAt: "2026-12-18T04:00:00.000Z",
  avatarSeed: "watcher",
  avatarHue: null,
  avatarUrl: null,
} satisfies AgentSummary;
const threadId = agent.threadId;
const START = Date.parse("2026-12-15T18:00:00.000Z");
const at = (second: number) => new Date(START + second * 1_000).toISOString();

function message(
  id: string,
  turnId: string,
  second: number,
  author: "user" | "assistant",
  text: string,
  extra: Partial<Pick<ConversationMessage, "itemType" | "trace" | "status">> = {},
): ConversationMessage {
  return { id, turnId, author, source: author, text, createdAt: at(second), status: "completed", ...extra };
}
const note = (
  id: string,
  turnId: string,
  second: number,
  text: string,
  status: ConversationMessage["status"] = "completed",
) => message(id, turnId, second, "assistant", text, { itemType: "commentary", status });

function trace(second: number, steps: readonly (string | { tool: string })[]): ConversationTurnTrace {
  return {
    startedAt: at(second),
    endedAt: at(second + 9),
    steps: steps.map((step, index) => ({
      id: typeof step === "string" ? step : `call-${index}`,
      kind: typeof step === "string" ? "reasoning" : "tool",
      startedAt: at(second),
      endedAt: at(second + 1),
      ...(typeof step === "string" ? {} : { text: step.tool }),
    })),
  };
}

const NOTICE = "msg_0a1b2c";
const longNote = `Start of a long note. ${"filler ".repeat(300)}The parcel is at the gate.`;
const messages = [
  message("ask", "run", 0, "user", "Check the inbox."),
  message("rs_0a1b", "run", 1, "assistant", "Secret thought about the parrot.", { itemType: "commentary" }),
  note(NOTICE, "run", 2, "Four notices: invoice, lease, privateValue, dentist."),
  note("msg_ffff", "run", 3, longNote),
  note("msg_dddd", "run", 3.5, "Reading ••• now."),
  message("warning", "run", 4, "assistant", "One mailbox did not answer.", {
    itemType: "agentMessage",
    trace: trace(0, [
      "rs_0a1b",
      { tool: "Opened the inbox" },
      NOTICE,
      { tool: "Closed the inbox" },
      "msg_ffff",
      "msg_dddd",
    ]),
  }),
  message("ask-claude", "claude", 20, "user", "Water the plants."),
  note("claude:thinking:0", "claude", 21, "Hidden parrot plan."),
  note("claude:thought", "claude", 21, "Hidden parrot idea."),
  note("claude:narration:0:aside", "claude", 22, "The fern is dry."),
  note("claude:narration:1", "claude", 23, "The cactus is fine."),
  note("claude:narration:2:aside", "claude", 24, "Hidden parrot aside."),
  note("claude:narration:3:silent", "claude", 25, "Hidden parrot silence."),
  note("claude:narration:4", "claude", 26, "   "),
  note("claude:narration:5", "claude", 27, "Cut parrot stream", "streaming"),
  message("plants", "claude", 28, "assistant", "All plants have water.", { itemType: "agentMessage" }),
  message("ask-now", "now", 40, "user", "Did you send the invoice notice?"),
  note("msg_abcd", "now", 41, "I will search for the invoice notice."),
];

const database = new OpenBotDatabase(root);
try {
  await runCauseEffect(database.initialize());
  database.replaceAgents("progress-notes", [agent], "agents.imported");
  const save = (rows: ConversationMessage[], activeTurnId: string | null) =>
    database.persistConversation(
      { agentId: agent.id, threadId, activeTurnId, revision: 0, messages: rows },
      "conversation.seeded",
    );
  for (const [turnId, provider] of [
    ["run", "codex"],
    ["claude", "claude"],
    ["now", "codex"],
  ] as const) {
    database.bindProviderSession({
      threadId,
      provider,
      externalSessionId: `native-${turnId}`,
      model: agent.model,
      effort: agent.reasoningEffort,
    });
    save(messages, turnId);
  }
  let captured: Map<string, string> | null = null;
  const history = new HistoryTools({
    store: new AgentStore(root, root, database),
    redact: (text) => text.replaceAll("privateValue", "•••"),
    capturedSteps: () => Effect.succeed(captured),
    pageText: () => Effect.succeed(null),
    recentThreads: () => [],
  });
  type Args = {
    query?: string;
    after?: string;
    limit?: number;
    cursor?: string;
    messageId?: string;
    before?: string;
    offset?: number;
    includeWorkSteps?: boolean;
    workStepsOffset?: number;
  };
  type Tool = "history_search" | "history_read" | "search all chats";
  const result = async (tool: Tool, args: Args) => {
    const response = await runCauseEffect(
      tool === "search all chats"
        ? history.searchAll(agent.id, threadId, args)
        : history.call(agent.id, threadId, tool, args),
    );
    const item = response.contentItems[0];
    assert.ok(item?.type === "inputText");
    assert.doesNotMatch(item.text, /privateValue|Hidden|Secret thought|Cut parrot/);
    assert.ok(JSON.stringify(response).length <= (tool === "history_read" ? 16_000 : 8_000));
    const value = JSON.parse(item.text);
    assert.ok(isDynamicRecord(value) && Array.isArray(value.messages));
    return { messages: value.messages.filter(isDynamicRecord), cursor: value.nextCursor };
  };
  const ids = async (tool: Tool, args: Args) => (await result(tool, args)).messages.map((entry) => entry.messageId);

  for (const tool of ["history_search", "search all chats"] as const) {
    assert.deepEqual(await ids(tool, { query: "lease dentist" }), [NOTICE]);
    assert.deepEqual(await ids(tool, { query: "invoice" }), ["ask-now", NOTICE]);
    assert.deepEqual(await ids(tool, { query: "parrot" }), []);
    assert.deepEqual(await ids(tool, { query: "privateValue" }), []);
  }
  assert.deepEqual(await ids("history_search", { query: "fern" }), ["claude:narration:0:aside"]);
  assert.deepEqual(await ids("history_search", { query: "cactus" }), ["claude:narration:1"]);
  const found = (await result("history_search", { query: "lease" })).messages[0];
  assert.equal(found?.text, "Four notices: invoice, lease, •••, dentist.");
  assert.match(String(found?.progress), /progress note/);
  assert.equal((await result("history_search", { query: "mailbox" })).messages[0]?.progress, undefined);

  const opened = (await result("history_read", { messageId: NOTICE })).messages[0];
  assert.equal(opened?.text, found?.text);
  const gate = (await result("history_read", { messageId: "msg_ffff", offset: longNote.indexOf("The parcel") }))
    .messages;
  assert.equal(gate[0]?.text, "The parcel is at the gate.");
  for (const hidden of ["rs_0a1b", "claude:thinking:0", "claude:narration:2:aside", "claude:narration:5", "msg_abcd"])
    assert.deepEqual(await ids("history_read", { messageId: hidden }), [], hidden);

  const plain = ["ask-now", "plants", "ask-claude", "warning", "ask"];
  assert.deepEqual(await ids("history_read", {}), plain);
  assert.deepEqual(await ids("history_read", { before: NOTICE }), ["ask"]);
  assert.deepEqual(
    database.readAgentHistory(agent.id, threadId, { limit: 20 }).messages.map((row) => row.message.id),
    plain,
  );

  const stepsOf = async (messageId: string) => {
    let text = "";
    for (let offset: number | null = 0; offset !== null; ) {
      const page: Awaited<ReturnType<typeof result>> = await result("history_read", {
        messageId,
        includeWorkSteps: true,
        workStepsOffset: offset,
      });
      const entry = page.messages[0];
      text += String(entry?.workSteps);
      offset = typeof entry?.nextWorkStepsOffset === "number" ? entry.nextWorkStepsOffset : null;
    }
    return text;
  };
  const notice = "note: Four notices: invoice, lease, •••, dentist.";
  const masked = "note: Reading ••• now.";
  const traced = await stepsOf("warning");
  assert.equal(
    traced,
    [
      "[work steps]",
      "tool Opened the inbox (completed)",
      notice,
      "tool Closed the inbox (completed)",
      `note: ${longNote}`,
      masked,
      "[end work steps]",
    ].join("\n"),
  );
  assert.equal(
    await stepsOf("plants"),
    "[work steps]\nnote: The fern is dry.\nnote: The cactus is fine.\n[end work steps]",
  );
  assert.equal(await stepsOf("ask-now"), "Captured work steps are unavailable.");

  const command = "$ list (exit 0)";
  const capture = (...lines: string[]) => new Map([["run", ["[work steps]", ...lines, "[end work steps]"].join("\n")]]);
  const rawNotice = capturedNote("Four notices: invoice, lease, privateValue, dentist.");
  const rawMasked = capturedNote("Reading privateValue now.");
  captured = capture("(2 earlier steps left out)", command, capturedNote(longNote), rawMasked);
  const kept = await stepsOf("warning");
  assert.equal(
    kept,
    `[work steps]\n${notice}\n(2 earlier steps left out)\n${command}\nnote: ${longNote}\n${masked}\n[end work steps]`,
  );
  captured = capture(rawNotice, command, capturedNote(longNote), rawMasked);
  assert.equal(
    await stepsOf("warning"),
    `[work steps]\n${notice}\n${command}\nnote: ${longNote}\n${masked}\n[end work steps]`,
  );
  captured = null;

  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  save(
    [
      ...messages,
      { ...message("late-ask", "late", 0, "user", "Watch the zebra."), createdAt: ago(180) },
      { ...message("late-card", "late", 0, "assistant", "First zebra file."), createdAt: ago(170) },
      { ...note("late:narration:0", "late", 0, "Early zebra note."), createdAt: ago(160) },
      { ...note("late:narration:1", "late", 0, "Recent zebra note."), createdAt: ago(30) },
      { ...message("late-answer", "late", 0, "assistant", "Done."), createdAt: ago(13) },
    ],
    null,
  );
  assert.deepEqual(await ids("history_search", { query: "zebra", after: "1h" }), ["late:narration:1"]);
  const recentOnly = await result("history_search", { query: "invoice", after: "1h" });
  assert.deepEqual([recentOnly.messages, recentOnly.cursor], [[], null]);

  const running = Array.from({ length: 1_300 }, (_, index) =>
    note(`msg_${index}`, "now", 60 + index / 100, "Working."),
  );
  save([...messages, ...running], "now");
  assert.deepEqual(await ids("history_search", { query: "mailbox" }), ["warning"]);

  const busy = (turns: number, notesPerTurn: number) =>
    Array.from({ length: turns }, (_, turn) => {
      const turnId = `busy-${turn}`;
      const second = 100 + turn * 100;
      return [
        ...Array.from({ length: notesPerTurn }, (_, index) =>
          note(`${turnId}:narration:${index}`, turnId, second + index / 100, `Step ${index} of ${turnId}.`),
        ),
        message(`${turnId}-answer`, turnId, second + 50, "assistant", `Answer of ${turnId}.`, {
          itemType: "agentMessage",
        }),
      ];
    }).flat();
  save([...messages, ...busy(190, 4)], null);
  const wide = await result("history_search", { query: "mailbox" });
  assert.deepEqual(
    wide.messages.map((entry) => entry.messageId),
    ["warning"],
  );

  save([...messages, ...busy(60, 40)], null);
  const pagesTo = async (query: string) => {
    let cursor: string | undefined;
    for (let pages = 1; pages < 20; pages += 1) {
      const page = await result("history_search", { query, ...(cursor ? { cursor } : {}) });
      if (page.messages.length) return { pages, ids: page.messages.map((entry) => entry.messageId) };
      assert.ok(typeof page.cursor === "string", `${query} was not found`);
      cursor = page.cursor;
    }
    throw new Error(`${query} needs too many pages.`);
  };
  const deep = {
    note: await pagesTo('"Step 7 of busy-20."'),
    message: await pagesTo("mailbox"),
    oldestNote: await pagesTo("lease"),
  };
  assert.deepEqual(deep.note.ids, ["busy-20:narration:7"]);
  assert.deepEqual(deep.message.ids, ["warning"]);
  assert.deepEqual(deep.oldestNote.ids, [NOTICE]);
  const every: unknown[] = [];
  for (let cursor: string | undefined; ; ) {
    const page: Awaited<ReturnType<typeof result>> = await result("history_search", {
      query: '"Step 3 of"',
      limit: 10,
      ...(cursor ? { cursor } : {}),
    });
    every.push(...page.messages.map((entry) => entry.messageId));
    if (typeof page.cursor !== "string") break;
    cursor = page.cursor;
  }
  assert.deepEqual(
    every,
    Array.from({ length: 60 }, (_, turn) => `busy-${59 - turn}:narration:3`),
  );

  await mkdir(out, { recursive: true });
  await writeFile(
    join(out, "report.json"),
    `${JSON.stringify({ found, traced, kept, deep, passed: true }, null, 2)}\n`,
  );
} finally {
  database.close();
  await rm(root, { recursive: true, force: true });
}
