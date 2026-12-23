import type { FeedbackOutcome } from "@openbot/contracts/feedback";
import { sourceText } from "./source-english";

export function feedbackCardText(title: string, outcome: FeedbackOutcome | null): string {
  if (!outcome) return sourceText("status.agent.feedbackSent", { title });
  if (outcome.kind === "known")
    return outcome.original === null
      ? sourceText("status.agent.feedbackKnown", { title })
      : sourceText("status.agent.feedbackKnownIssue", { issue: String(outcome.original), title });
  return outcome.version === null
    ? sourceText("status.agent.feedbackDone", { title })
    : sourceText("status.agent.feedbackDoneVersion", { version: outcome.version, title });
}

export function readFeedbackCardText(text: string): { title: string; outcome: FeedbackOutcome | null } {
  const [first = "", second = ""] = text.split("\n");
  const prefix = [
    sourceText("status.agent.feedbackSent", { title: "" }),
    sourceText("status.agent.feedbackWithdrawn", { title: "" }),
  ].find((start) => first.startsWith(start));
  if (prefix === undefined) return { title: "", outcome: null };
  const title = first.slice(prefix.length);
  const value = /\d+(?:\.\d+)*/u.exec(second)?.[0] ?? null;
  const outcomes: FeedbackOutcome[] = [
    { kind: "known", original: null },
    { kind: "done", version: null },
    { kind: "known", original: Number(value) },
    { kind: "done", version: value },
  ];
  return { title, outcome: outcomes.find((outcome) => feedbackCardText(title, outcome) === text) ?? null };
}
