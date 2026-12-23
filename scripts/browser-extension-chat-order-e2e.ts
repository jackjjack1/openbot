import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { AgentEvent, ConversationMessage, ConversationSnapshot } from "@openbot/contracts/ipc";
import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";
import { flush } from "solid-js";
import { writeReport } from "./channel-e2e-support";

interface Workspace {
  state: { chat: { messages: ConversationMessage[]; revision: number; activeTurnId: string | null } | null };
  openChat: (agentId: string, taskId: string | null) => void;
  handleEvent: (event: AgentEvent) => void;
  dispose: () => void;
}

interface WorkspaceModule {
  createWorkspace: (
    request: TeamApiRequest,
    capabilities: readonly string[],
    download: () => Promise<never>,
    previewUrl: () => Promise<string>,
  ) => Workspace;
}

interface StoryServerModule {
  installStoryChrome: () => void;
}

const SOURCE = resolve(import.meta.dirname, "../apps/browser-extension/src");
const { createWorkspace }: WorkspaceModule = await import(pathToFileURL(resolve(SOURCE, "workspace.ts")).href);
const { installStoryChrome }: StoryServerModule = await import(
  pathToFileURL(resolve(SOURCE, "stories/story-server.ts")).href
);
const NAME = "browser-extension-chat-order-e2e";
const AGENT = "agent-order";
const THREAD = "thread-order";
const TURN = "turn-order";
const REPLY = "reply-order";
const CREATED_AT = "2026-12-01T00:00:00.000Z";

function message(id: string, author: "user" | "assistant", text: string): ConversationMessage {
  return { id, author, source: author, text, createdAt: CREATED_AT, status: "completed" };
}

function page(revision: number, messages: ConversationMessage[], activeTurnId: string | null = TURN) {
  return { agentId: AGENT, threadId: THREAD, activeTurnId, revision, messages };
}

async function settle(): Promise<void> {
  await new Promise((done) => setTimeout(done, 0));
  flush();
}

function openChat() {
  const reads: ((snapshot: ConversationSnapshot) => Promise<void>)[] = [];
  const workspace = createWorkspace(
    (_method, path, decode) => {
      if (!path.includes("/conversation") || path.endsWith("/read")) return Promise.resolve().then(() => decode({}));
      return new Promise((done, fail) => {
        reads.push(async (snapshot) => {
          try {
            done(decode(snapshot));
          } catch (error) {
            fail(error);
          }
          await settle();
        });
      });
    },
    [],
    () => Promise.reject(new Error("The test has no files.")),
    () => Promise.resolve(""),
  );
  workspace.openChat(AGENT, null);
  const answer = async (index: number, snapshot: ConversationSnapshot) => {
    await settle();
    const read = reads[index];
    assert.ok(read, `The extension did not start read ${index}.`);
    await read(snapshot);
  };
  return { workspace, answer };
}

function delta(workspace: Workspace, revision: number, text: string): void {
  workspace.handleEvent({
    type: "conversation-delta",
    agentId: AGENT,
    threadId: THREAD,
    turnId: TURN,
    messageId: REPLY,
    delta: text,
    createdAt: CREATED_AT,
    revision,
  });
  flush();
}

function changed(workspace: Workspace, revision: number): void {
  workspace.handleEvent({ type: "conversation-invalidated", agentId: AGENT, revision });
  flush();
}

function shown(workspace: Workspace) {
  const chat = workspace.state.chat;
  return {
    texts: chat?.messages.map((entry) => entry.text) ?? [],
    revision: chat?.revision ?? null,
    activeTurnId: chat?.activeTurnId ?? null,
  };
}

const checks: { name: string; passed: boolean; actual: unknown; expected: unknown }[] = [];

function check(name: string, workspace: Workspace, expected: ReturnType<typeof shown>): void {
  const actual = shown(workspace);
  checks.push({ name, passed: Bun.deepEquals(actual, expected), actual, expected });
  workspace.dispose();
}

installStoryChrome();
const question = message("question", "user", "Question");
const steer = message("steer", "user", "Steer");

{
  const { workspace, answer } = openChat();
  await answer(0, page(10, [question]));
  delta(workspace, 11, "one ");
  changed(workspace, 12);
  delta(workspace, 13, "two ");
  delta(workspace, 14, "three ");
  await answer(1, page(12, [question, message(REPLY, "assistant", "one "), steer]));
  delta(workspace, 15, "four");
  check("a page that is older than the live text keeps the text and adds its messages", workspace, {
    texts: ["Question", "one two three four", "Steer"],
    revision: 15,
    activeTurnId: TURN,
  });
}

{
  const { workspace, answer } = openChat();
  await answer(0, page(10, [question]));
  changed(workspace, 11);
  changed(workspace, 12);
  await answer(2, page(12, [question, message(REPLY, "assistant", "Full answer")], null));
  await answer(1, page(11, [question, message(REPLY, "assistant", "Full")]));
  check("two reads that answer out of order keep the newer page", workspace, {
    texts: ["Question", "Full answer"],
    revision: 12,
    activeTurnId: null,
  });
}

{
  const { workspace, answer } = openChat();
  delta(workspace, 11, "one ");
  await answer(0, page(10, [question]));
  delta(workspace, 12, "two");
  check("text that arrives during the first read is not lost", workspace, {
    texts: ["Question", "one two"],
    revision: 12,
    activeTurnId: TURN,
  });
}

{
  const { workspace, answer } = openChat();
  await answer(0, page(10, [question]));
  delta(workspace, 11, "one ");
  changed(workspace, 12);
  delta(workspace, 12, "two");
  await answer(1, page(13, [question, message(REPLY, "assistant", "one two")], null));
  check("a newer page does not get the live text twice", workspace, {
    texts: ["Question", "one two"],
    revision: 13,
    activeTurnId: null,
  });
}

{
  const { workspace, answer } = openChat();
  await answer(0, page(10, [question]));
  changed(workspace, 11);
  delta(workspace, 12, "old chat");
  workspace.openChat(AGENT, null);
  await answer(1, page(11, [question]));
  await answer(2, page(9, [question], null));
  check("a chat that opens again takes nothing from the read before it", workspace, {
    texts: ["Question"],
    revision: 9,
    activeTurnId: null,
  });
}

const passed = checks.every((entry) => entry.passed);
const report = writeReport(NAME, { passed, checks });
for (const entry of checks) process.stdout.write(`${entry.passed ? "PASS" : "FAIL"} ${entry.name}\n`);
process.stdout.write(`${report}\n`);
process.exit(passed ? 0 : 1);
