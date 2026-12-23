import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ConversationMessage, ConversationQuestionPrompt } from "@openbot/contracts/ipc";
import type { AgentMessage } from "@openbot/ui/data";
import {
  type ChatMessage,
  type ProgressUpdates,
  projectChatMessages,
  withQuestionContext as withPhoneQuestionContext,
} from "../apps/mobile/src/features/chat/model/chat-messages";

const { JSDOM }: { JSDOM: new (html: string) => { window: Window & typeof globalThis } } = require("jsdom");
const dom = new JSDOM("<!doctype html><div></div>");
Object.assign(globalThis, { window: dom.window, document: dom.window.document, navigator: dom.window.navigator });
const DESKTOP_STORE = pathToFileURL(
  resolve(import.meta.dirname, "../src/renderer/src/features/conversation/stores/scroll-store.ts"),
).href;
const {
  withQuestionContext: withDesktopQuestionContext,
}: {
  withQuestionContext: (
    shown: AgentMessage[],
    messages: readonly AgentMessage[],
    waitingTurnId: string | undefined,
    narration: (thinking: AgentMessage) => AgentMessage[],
  ) => AgentMessage[];
} = await import(DESKTOP_STORE);

const OUT = resolve(import.meta.dirname, "../.openbot-build/question-card-context");
const REPORT = resolve(OUT, "report.json");
const TURN = "turn-1";
const START = Date.UTC(2026, 11, 19, 3, 0, 0);
const OLD_TEXT = "Option 1 we lived a lot\nOption 2 and we saw you";
const NEW_TEXT = "Here are two new replies to choose from.";
const STEER_TEXT = "I looked at the draft and will ask you which reply to send.";
const PROGRESS: ProgressUpdates = { provider: () => undefined };

function at(minutes: number): string {
  return new Date(START + minutes * 60_000).toISOString();
}

function prompt(id: string, label: string, answered: boolean): ConversationQuestionPrompt {
  return {
    requestId: id,
    questions: [
      {
        id: "action",
        header: "Reply",
        question: "Which reply?",
        isSecret: false,
        options: [{ label, description: "" }],
      },
    ],
    resolution: answered
      ? { status: "answered", responses: { action: { status: "answered", answers: [label] } } }
      : null,
  };
}

interface Step {
  kind: "user" | "text" | "card";
  id: string;
  minute: number;
  text?: string;
  label?: string;
  answered?: boolean;
}

function phoneMessages(steps: readonly Step[]): ConversationMessage[] {
  return steps.map((step): ConversationMessage => {
    const base = { turnId: TURN, createdAt: at(step.minute), status: "completed" as const };
    if (step.kind === "user") return { ...base, id: step.id, author: "user", text: step.text ?? "" };
    if (step.kind === "text")
      return {
        ...base,
        id: `${TURN}:assistant:${step.id}`,
        author: "assistant",
        itemType: "commentary",
        text: step.text ?? "",
      };
    return {
      ...base,
      id: `question-prompt:${TURN}:${step.id}`,
      author: "assistant",
      itemType: "question_prompt",
      text: "",
      questionPrompt: prompt(step.id, step.label ?? "", step.answered === true),
    };
  });
}

function waitingCardText<T extends { id: string }>(
  input: readonly T[],
  output: readonly T[],
  answeredCard: (row: T) => boolean,
  body: (row: T) => string,
): string | null {
  const given = new Set(input.map((row) => row.id));
  const added = output.filter((row, index) => {
    const next = output[index + 1];
    return !given.has(row.id) && !(next && answeredCard(next));
  });
  return added.length > 0 ? added.map(body).join("\n\n") : null;
}

function phoneTextForWaitingCard(steps: readonly Step[]): string | null {
  const projected = projectChatMessages(phoneMessages(steps), null, null, PROGRESS);
  const rows: ChatMessage[] = withPhoneQuestionContext(projected, TURN);
  assert.ok(
    rows.some((row) => row.kind === "question" && !row.prompt.resolution),
    "the phone shows the waiting card",
  );
  return waitingCardText(
    projected,
    rows,
    (row) => row.kind === "question" && Boolean(row.prompt.resolution),
    (row) => (row.kind === "message" ? row.body : ""),
  );
}

function desktopRow(step: Step): AgentMessage {
  const base = { turnId: TURN, createdAt: at(step.minute), time: "" };
  if (step.kind === "user") return { ...base, id: step.id, author: "you", body: step.text ?? "" };
  if (step.kind === "text")
    return { ...base, id: `${TURN}:assistant:${step.id}`, author: "agent", body: step.text ?? "" };
  return {
    ...base,
    id: `question-prompt:${TURN}:${step.id}`,
    author: "agent",
    body: "",
    questionPrompt: prompt(step.id, step.label ?? "", step.answered === true),
  };
}

function desktopTextForWaitingCard(steps: readonly Step[]): string | null {
  const textRows = steps.filter((step) => step.kind === "text").map(desktopRow);
  const thinking: AgentMessage = {
    id: `thinking:${TURN}`,
    turnId: TURN,
    author: "agent",
    body: "",
    time: "",
    kind: "thinking",
  };
  const shown = steps.filter((step) => step.kind !== "text").map(desktopRow);
  const rows = withDesktopQuestionContext(shown, [...shown, thinking], TURN, () => textRows);
  assert.ok(
    rows.some((row) => row.questionPrompt && !row.questionPrompt.resolution),
    "the desktop shows the waiting card",
  );
  return waitingCardText(
    shown,
    rows,
    (row) => Boolean(row.questionPrompt?.resolution),
    (row) => row.body,
  );
}

const cases: { name: string; steps: Step[]; expected: string | null }[] = [
  {
    name: "second card after an answered card, no new text",
    steps: [
      { kind: "user", id: "user-1", minute: 0, text: "Write a reply." },
      { kind: "text", id: "1", minute: 1, text: OLD_TEXT },
      { kind: "card", id: "a", minute: 2, label: "we lived a lot", answered: true },
      { kind: "card", id: "b", minute: 3, label: "I saw it", answered: false },
    ],
    expected: null,
  },
  {
    name: "second card after an answered card, with new text",
    steps: [
      { kind: "user", id: "user-1", minute: 0, text: "Write a reply." },
      { kind: "text", id: "1", minute: 1, text: OLD_TEXT },
      { kind: "card", id: "a", minute: 2, label: "we lived a lot", answered: true },
      { kind: "text", id: "2", minute: 3, text: NEW_TEXT },
      { kind: "card", id: "b", minute: 4, label: "I saw it", answered: false },
    ],
    expected: NEW_TEXT,
  },
  {
    name: "first card after a message during the turn keeps the last text",
    steps: [
      { kind: "user", id: "user-1", minute: 0, text: "Write a reply." },
      { kind: "text", id: "1", minute: 1, text: STEER_TEXT },
      { kind: "user", id: "user-2", minute: 2, text: "Make it short." },
      { kind: "card", id: "a", minute: 3, label: "I saw it", answered: false },
    ],
    expected: STEER_TEXT,
  },
  {
    name: "second card after an answered card and a message during the turn keeps the new text",
    steps: [
      { kind: "user", id: "user-1", minute: 0, text: "Write a reply." },
      { kind: "text", id: "1", minute: 1, text: OLD_TEXT },
      { kind: "card", id: "a", minute: 2, label: "we lived a lot", answered: true },
      { kind: "text", id: "2", minute: 3, text: NEW_TEXT },
      { kind: "user", id: "user-2", minute: 4, text: "Make it short." },
      { kind: "card", id: "b", minute: 5, label: "I saw it", answered: false },
    ],
    expected: NEW_TEXT,
  },
];

const results = cases.map((item) => {
  const phone = phoneTextForWaitingCard(item.steps);
  const desktop = desktopTextForWaitingCard(item.steps);
  return { name: item.name, expected: item.expected, phone, desktop };
});

mkdirSync(OUT, { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(results, null, 2)}\nReport: ${REPORT}\n`);
for (const result of results) {
  assert.equal(result.phone, result.expected, `phone: ${result.name}`);
  assert.equal(result.desktop, result.expected, `desktop: ${result.name}`);
}
