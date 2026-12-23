import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { SETUP_HISTORY_LIMIT, type SetupHistoryProvider } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { parseSetupHistoryProvider } from "../src/main/ipc/app-inputs";
import { analyzeSetupHistory } from "../src/main/setup-history";
import { decodeSetupHistory } from "../src/preload/app-decoding";

const out = resolve(import.meta.dirname, "../.openbot-build/setup-history-e2e");
await mkdir(out, { recursive: true });
const root = await mkdtemp(join(await realpath(out), "sample-"));
process.env.CODEX_HOME = join(root, "codex");
process.env.OPENBOT_CLAUDE_USER_CONFIG_DIR = join(root, "claude");
process.env.GEMINI_HOME = join(root, "gemini");

const results: { name: string; requests: number; roles: string[]; elapsedMs: number }[] = [];
const report = { passed: false, results };
const marker = "personal-example-do-not-export";
async function fixture(file: string, value: string) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, value);
  return path;
}
async function scan(provider: SetupHistoryProvider, name: string) {
  const start = performance.now();
  const result = await Effect.runPromise(analyzeSetupHistory(parseSetupHistoryProvider(provider)));
  const summary = decodeSetupHistory(result);
  assert.ok(summary, name);
  assert.equal(JSON.stringify(summary).includes(marker), false);
  assert.equal(JSON.stringify(summary).includes(root), false);
  results.push({
    name,
    requests: summary.requests,
    roles: summary.matches.map(({ role }) => role),
    elapsedMs: Math.round(performance.now() - start),
  });
  return summary;
}
const claudePrompt = (content: string) => lines({ type: "user", message: { role: "user", content } });
const lines = (...records: object[]) => records.map((record) => JSON.stringify(record)).join("\n");
try {
  assert.throws(() => parseSetupHistoryProvider("../anything"));
  assert.throws(() => parseSetupHistoryProvider({ provider: "codex", path: root }));
  assert.throws(() => decodeSetupHistory({ requests: 2, matches: [{ role: "debug", count: 3, tools: [] }] }));
  assert.throws(() => decodeSetupHistory({ requests: 2, matches: [{ role: "debug", count: 1, tools: [marker] }] }));
  assert.throws(() => decodeSetupHistory({ requests: 2, matches: [{ role: marker, count: 1, tools: [] }] }));
  const designMatch = { role: "design", count: 1, tools: ["Figma"] };
  assert.throws(() => decodeSetupHistory({ requests: 2, matches: [designMatch, designMatch] }));
  assert.deepEqual(decodeSetupHistory({ requests: 2, messages: [marker], matches: [{ ...designMatch, path: root }] }), {
    requests: 2,
    matches: [designMatch],
  });
  assert.deepEqual(await scan("claude", "Missing directories"), { requests: 0, matches: [] });
  const display = `Check UI layout in Figma ${marker}`;
  await fixture(
    "claude/history.jsonl",
    "bad line\n" +
      lines(
        { display },
        { display },
        { role: "assistant", display: "Research WordPress" },
        { type: "tool_result", display: "Check Jira meetings" },
        { display: "Fix a crash in React Native" },
        { display: "Design a screen in Figma" },
      ) +
      "\n{",
  );
  await fixture(
    "claude/projects/-app/session.jsonl",
    lines(
      { type: "assistant", message: { role: "assistant", content: "Review GitHub pull requests" } },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", content: "Deploy to AWS" }] } },
      { type: "user", isSidechain: true, message: { role: "user", content: "Review all changes" } },
      { type: "user", message: { role: "user", content: [{ type: "text", text: display }] } },
      { type: "user", message: { role: "user", content: "Napisz artykuł w Notion" } },
    ),
  );
  const claude = await scan("claude", "Claude Code index and project overlap");
  assert.equal(claude.requests, 4);
  assert.deepEqual(claude.matches[0], { role: "design", count: 2, tools: ["Figma"] });
  assert.deepEqual(claude.matches.find((item) => item.role === "debug")?.tools, ["React Native"]);
  assert.ok(claude.matches.some((item) => item.role === "write"));
  const hidden = await fixture("other/private.jsonl", lines({ text: "Fix all crashes in Java" }));
  await mkdir(join(root, "codex"));
  await symlink(hidden, join(root, "codex/history.jsonl"));
  await symlink(join(root, "claude/projects"), join(root, "codex/sessions"), "dir");
  assert.equal((await scan("codex", "Ignore links to other files")).requests, 0);
  process.env.CODEX_HOME = join(root, "ide");
  const userMessage = "Review the TypeScript diff";
  await fixture(
    "ide/sessions/2026/12/14/rollout-session.jsonl",
    lines(
      { timestamp: "2026-12-14T09:00:00Z", type: "event_msg", payload: { type: "user_message", message: userMessage } },
      {
        timestamp: "2026-12-14T09:00:01Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: userMessage }] },
      },
      {
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "# AGENTS.md instructions for tests and deployment" }],
        },
      },
      {
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "input_text", text: "X".repeat(300000) }] },
      },
      {
        timestamp: "2026-12-14T09:05:00Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Add Playwright tests for checkout" },
      },
    ),
  );
  const ide = await scan("codex", "Codex desktop sessions without CLI history");
  assert.equal(ide.requests, 2);
  assert.deepEqual(
    ide.matches.map((item) => item.role),
    ["test", "review"],
  );
  await fixture(
    "ide/history.jsonl",
    lines(
      ...Array.from({ length: 600 }, (_, i) => ({
        session_id: "fixture",
        ts: Date.parse("2026-12-15T12:00:00Z") / 1000 + i,
        text: i < 500 ? `Find a bug ${i}` : `Deploy with Docker ${i}`,
      })),
    ),
  );
  const many = await scan("codex", "Keep the most recent 100 prompts");
  assert.equal(many.requests, SETUP_HISTORY_LIMIT);
  assert.deepEqual(many.matches, [{ role: "ship", count: SETUP_HISTORY_LIMIT, tools: ["Docker"] }]);
  await fixture(
    "ide/sessions/2026/12/16/rollout-newer.jsonl",
    lines(
      ...Array.from({ length: 60 }, (_, i) => ({
        timestamp: new Date(Date.parse("2026-12-16T09:00:00Z") + i * 1000).toISOString(),
        type: "event_msg",
        payload: { type: "user_message", message: `Fix a Python crash in feature ${i} ${marker}` },
      })),
    ),
  );
  const mixed = await scan("codex", "Prefer newer desktop prompts over an older full CLI index");
  assert.equal(mixed.requests, SETUP_HISTORY_LIMIT);
  assert.deepEqual(mixed.matches, [
    { role: "debug", count: 60, tools: ["Python"] },
    { role: "ship", count: 40, tools: ["Docker"] },
  ]);
  process.env.CODEX_HOME = join(root, "large");
  await fixture(
    "large/history.jsonl",
    lines(
      { text: "Deploy with Docker" },
      { text: "X".repeat(300000) },
      { text: "/help" },
      { text: "<environment_context>React</environment_context>" },
      { text: "请修复 Python 报错" },
      { text: "Corrige el error de Python" },
    ),
  );
  const tail = await scan("codex", "Use the recent tail of a long index in multiple languages");
  assert.equal(tail.requests, 2);
  assert.deepEqual(tail.matches, [{ role: "debug", count: 2, tools: ["Python"] }]);
  process.env.CODEX_HOME = join(root, "languages");
  await fixture(
    "languages/history.jsonl",
    lines({ text: "Нужен код" }, { text: "Yazılım" }, { text: "Кодекс" }, { text: "Araştır" }, { text: "Toplantı" }),
  );
  const languages = await scan("codex", "Match Cyrillic and Turkish words");
  assert.equal(languages.requests, 5);
  assert.deepEqual(
    new Map(languages.matches.map((item) => [item.role, item.count])),
    new Map([
      ["build", 2],
      ["research", 1],
      ["plan", 1],
    ]),
  );
  process.env.CODEX_HOME = join(root, "office");
  await fixture(
    "office/history.jsonl",
    lines(
      { text: "Review this email in Gmail" },
      { text: "How do I react to a message in Slack?" },
      { text: "Review a draft in Google Docs" },
      { text: "Review my GitHub pull request" },
      { text: "Fix this reply in Gmail" },
    ),
  );
  const office = await scan("codex", "Distinguish correspondence and document edits from code reviews");
  assert.equal(office.requests, 5);
  assert.deepEqual(office.matches[0], { role: "inbox", count: 3, tools: ["Gmail", "Slack"] });
  assert.deepEqual(
    office.matches.find((item) => item.role === "review"),
    { role: "review", count: 1, tools: ["GitHub"] },
  );
  assert.deepEqual(
    office.matches.find((item) => item.role === "write"),
    { role: "write", count: 1, tools: ["Google Docs"] },
  );
  await fixture(
    "gemini/antigravity-cli/history.jsonl",
    lines({ display: "Compare providers in Google Docs", workspace: marker }),
  );
  await fixture(
    "gemini/antigravity-cli/brain/55555555-2222-3333-4444-111111111111/.system_generated/logs/transcript.jsonl",
    lines(
      {
        type: "USER_INPUT",
        source: "USER_EXPLICIT",
        content: "<USER_REQUEST>Research alternate providers</USER_REQUEST><METADATA>fix crash in React</METADATA>",
      },
      { type: "PLANNER_RESPONSE", content: "Write a blog post" },
    ),
  );
  const agy = await scan("antigravity", "Antigravity CLI requests without metadata");
  assert.deepEqual(agy.matches, [{ role: "research", count: 2, tools: ["Google Docs"] }]);
  process.env.GEMINI_HOME = join(root, "cli");
  await fixture(
    "cli/tmp/one/chats/session-one.jsonl",
    lines(
      { sessionId: marker },
      { type: "gemini", content: [{ text: "Fix TypeScript issues" }] },
      { type: "user", content: [{ text: "Chart this month in Google Sheets" }] },
      { type: "user", content: [{ text: "Draft a reply in Gmail" }] },
    ),
  );
  await fixture(
    "cli/tmp/two/chats/session-two.json",
    JSON.stringify({
      messages: [
        { type: "user", content: "Prepare the revenue data in Excel" },
        { type: "gemini", content: "Review these changes".repeat(16000) },
      ],
    }),
  );
  const gemini = await scan("antigravity", "Gemini CLI JSON and JSONL");
  assert.equal(gemini.requests, 3);
  assert.equal(gemini.matches[0]?.role, "data");
  assert.deepEqual(new Set(gemini.matches[0]?.tools), new Set(["Excel", "Google Sheets"]));
  assert.ok(gemini.matches.some((item) => item.role === "inbox"));
  process.env.OPENBOT_CLAUDE_USER_CONFIG_DIR = join(root, "crowded");
  const old = new Date("2026-01-01T00:00:00Z");
  for (let i = 0; i < 400; i++) {
    const path = await fixture(`crowded/projects/old-${i}/session.jsonl`, claudePrompt("Deploy with Docker"));
    await utimes(dirname(path), old, old);
  }
  await fixture("crowded/projects/recent/session.jsonl", claudePrompt("Design a screen in Figma"));
  const crowded = await scan("claude", "Find the most recent project among 400 older projects");
  assert.equal(crowded.matches.find(({ role }) => role === "design")?.count, 1);
  process.env.CODEX_HOME = join(root, "restored");
  const restored = await fixture(
    "restored/sessions/2025/01/01/rollout-old.jsonl",
    lines({ type: "event_msg", payload: { type: "user_message", message: "Deploy with Docker" } }),
  );
  for (const day of ["10", "11", "12", "13"]) {
    const name = `restored/sessions/2026/12/${day}/rollout-${day}.jsonl`;
    const message = `Design screen ${day} in Figma`;
    const path = await fixture(name, lines({ type: "event_msg", payload: { type: "user_message", message } }));
    await utimes(dirname(path), old, old);
  }
  await utimes(dirname(restored), new Date(), new Date());
  assert.equal((await scan("codex", "Use dates in folder names after a restore")).matches[0]?.role, "design");
  await symlink(join(root, "ide"), join(root, "linked"), "dir");
  process.env.CODEX_HOME = join(root, "linked");
  assert.equal((await scan("codex", "Follow a linked provider folder")).requests, SETUP_HISTORY_LIMIT);
  report.passed = true;
} finally {
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  process.stdout.write(`${JSON.stringify(report)}\n`);
  await rm(root, { force: true, recursive: true });
}
