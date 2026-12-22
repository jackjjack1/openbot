import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary, ConversationMessage } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { HistoryTools } from "../src/backend/agent/history-tools";
import { toolProgressText, toolTraceDetail } from "../src/backend/agent/thread-items";
import { claudeBridgedToolName } from "../src/backend/agent/tool-catalog";
import { TurnTraces } from "../src/backend/agent/turn-traces";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const root = await mkdtemp(join(tmpdir(), "openbot-tool-history-"));
const out = resolve(import.meta.dirname, "../.openbot-build/history-tool-steps-e2e");
const threadId = "openbot-thread-artist";
type ToolFixture = string | { name: string; toolKind: string; arguments?: Record<string, string> };
const agent = {
  id: "artist",
  provider: "claude",
  name: "Artist",
  title: "Artist",
  description: "",
  notifications: false,
  model: "claude-opus-5-5",
  reasoningEffort: "medium",
  threadId,
  workspacePath: root,
  preview: "",
  updatedAt: "2026-12-18T04:00:00.000Z",
  avatarSeed: "artist",
  avatarHue: null,
  avatarUrl: null,
} satisfies AgentSummary;

const traces = new TurnTraces();
function reply(turnId: string, createdAt: string, text: string, names: ToolFixture[]): ConversationMessage {
  traces.begin(turnId, createdAt, "claude");
  for (const [index, fixture] of names.entries()) {
    const name = typeof fixture === "string" ? fixture : fixture.name;
    const id = `call-${index}`;
    const item = typeof fixture === "string" ? { type: "toolCall", name } : { type: "toolCall", ...fixture };
    traces.observe(turnId, id, "tool", {
      completed: false,
      text: toolProgressText(item, false),
      ...toolTraceDetail(item, (value) => value.replaceAll("privateName", "•••")),
    });
    if (name.endsWith("pending")) continue;
    const failed = name.endsWith("quote_generation") || name.endsWith("long_error");
    const error = name.endsWith("long_error") ? `${"detail ".repeat(65)}limit reached` : "missing scope privateValue";
    traces.observe(turnId, id, "tool", {
      completed: true,
      failed,
      error: failed ? error : null,
      result: "privateResult",
    });
  }
  const saved = traces.take(turnId, createdAt);
  assert.ok(saved);
  assert.doesNotMatch(JSON.stringify(saved.trace), /private(?:Name|Result|Path)/);
  return {
    id: turnId,
    turnId,
    author: "assistant",
    source: "assistant",
    text,
    createdAt,
    status: "completed",
    trace: saved.trace,
  };
}

const database = new OpenBotDatabase(root);
try {
  await runCauseEffect(database.initialize());
  database.replaceAgents("tool-history", [agent], "agents.imported");
  const image = reply("image", "2026-12-17T04:00:00.000Z", "The image is ready.", [
    "mcp__youart__quote_generation",
    "mcp__youart__run_project_workflow",
    "mcp__youart__pending",
    "mcp__privateName__other",
    "mcp__other__long_error",
    { name: "github-create_issue: create_issue", toolKind: "other" },
    { name: "Run mcp_github_search_issues", toolKind: "other" },
    { name: "GitHub MCP call", toolKind: "other", arguments: { ServerName: "github", ToolName: "list_repos" } },
    { name: "github__create_issue", toolKind: "other" },
    { name: "mcp_github.create_issue", toolKind: "other" },
  ]);
  const profile = reply("profile", agent.updatedAt, "Done.", [
    claudeBridgedToolName("mcp__openbot__tool_call", {
      name: "openbot.update_profile",
      arguments: { avatarPath: "privatePath" },
    }),
  ]);
  database.persistConversation(
    { agentId: agent.id, threadId, activeTurnId: null, revision: 0, messages: [image, profile] },
    "conversation.seeded",
  );
  const history = new HistoryTools({
    store: new AgentStore(root, root, database),
    redact: (text) => text.replaceAll("privateValue", "•••"),
    capturedSteps: () => Effect.succeed(null),
    pageText: () => Effect.succeed(null),
    recentThreads: () => [],
  });
  const page = async (
    tool: "history_search" | "history_read",
    args:
      | { query: string; after?: string; limit?: number; cursor?: string }
      | { messageId: string; includeWorkSteps?: boolean },
  ) => {
    const response = await runCauseEffect(history.call(agent.id, threadId, tool, args));
    const item = response.contentItems[0];
    assert.ok(item?.type === "inputText");
    const result = JSON.parse(item.text);
    assert.ok(isDynamicRecord(result) && Array.isArray(result.messages));
    assert.doesNotMatch(item.text, /private(?:Value|Name|Result|Path)/);
    if (tool === "history_search") assert.ok(JSON.stringify(response).length <= 8000);
    return { messages: result.messages.filter(isDynamicRecord), cursor: result.nextCursor };
  };
  const search = (query: string) => page("history_search", { query });
  const workflow = (await search("run_project_workflow")).messages[0];
  assert.deepEqual(workflow?.matchedTools, ["youart.run_project_workflow (completed)"]);
  assert.equal(workflow?.text, image.text);
  assert.equal(workflow?.offset, 0);
  assert.equal(workflow?.totalCharacters, image.text.length);
  assert.deepEqual((await search("image youart completed")).messages, [workflow]);
  const avatar = (await search("update_profile")).messages[0];
  assert.deepEqual(avatar?.matchedTools, ["openbot.update_profile (completed)"]);
  const githubNames = (await search("github.create_issue")).messages[0]?.matchedTools;
  assert.ok(Array.isArray(githubNames) && githubNames.includes("github.create_issue (completed)"));
  assert.deepEqual((await search("github_search_issues")).messages[0]?.matchedTools, [
    "github_search_issues (completed)",
  ]);
  assert.deepEqual((await search("github.list_repos")).messages[0]?.matchedTools, ["github.list_repos (completed)"]);
  assert.deepEqual((await search("github__create_issue")).messages[0]?.matchedTools, [
    "github__create_issue (completed)",
  ]);
  assert.deepEqual((await search("mcp_github.create_issue")).messages[0]?.matchedTools, [
    "mcp_github.create_issue (completed)",
  ]);
  const both = (await search("youart")).messages[0]?.matchedTools;
  assert.deepEqual(both, [
    "youart.run_project_workflow (completed)",
    "youart.quote_generation (failed) missing scope •••",
    "youart.pending (unfinished)",
  ]);
  assert.equal((await search("missing scope")).messages.length, 1);
  const longError = (await search("limit reached")).messages[0]?.matchedTools;
  assert.ok(Array.isArray(longError) && longError.length === 1);
  assert.match(longError[0], /^other\.long_error \(failed\).*limit reached/);
  assert.ok(longError[0].length <= 400);
  assert.equal((await search("quote_generation completed")).messages.length, 0);
  assert.equal((await search("privateValue")).messages.length, 0);
  assert.equal((await search("image")).messages[0]?.matchedTools, undefined);
  const recent = await page("history_search", { query: "completed", limit: 1 });
  assert.equal(recent.messages[0]?.messageId, profile.id);
  assert.ok(typeof recent.cursor === "string" && recent.cursor);
  const earlier = await page("history_search", { query: "completed", limit: 1, cursor: recent.cursor });
  assert.equal(earlier.messages[0]?.messageId, image.id);
  assert.equal((await page("history_search", { query: "youart", after: agent.updatedAt })).messages.length, 0);
  const read = await page("history_read", { messageId: image.id, includeWorkSteps: true });
  assert.match(String(read.messages[0]?.workSteps), /youart\.run_project_workflow .*\(completed\)/);
  assert.equal((await page("history_read", { messageId: image.id })).messages[0]?.matchedTools, undefined);
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), JSON.stringify({ workflow, avatar, both, passed: true }, null, 2));
} finally {
  database.close();
  await rm(root, { recursive: true, force: true });
}
