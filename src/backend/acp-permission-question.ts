import type { PermissionOption, RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { type DynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { sourceText } from "@openbot/i18n/source";
import { choiceKey } from "./agent/prompts";
import { getArray, getRecord, getString } from "./protocol";

const PERMISSION_QUESTION_ID = "question-0";
const TOOL_KINDS_WITH_EFFECTS = new Set(["execute", "edit", "delete", "move"]);

export interface AcpPermissionQuestion {
  readonly question: DynamicRecord;
  readonly choices: readonly string[];
  optionId(result: unknown): string | null;
}

export function acpPermissionQuestion(
  toolCall: RequestPermissionRequest["toolCall"],
  toolKind: string | null | undefined,
  options: readonly PermissionOption[],
): AcpPermissionQuestion | null {
  if (options.length < 2 || options.some((option) => option.kind !== "allow_once")) return null;
  if (TOOL_KINDS_WITH_EFFECTS.has(toolKind ?? "")) return null;
  const asked = getString(toolCall.rawInput, "question")?.trim();
  if (!asked) return null;
  const labels = getArray(toolCall.rawInput, "options");
  const choices = uniqueLabels(options.map((option, index) => choiceOf(option, labels[index])));
  const optionIds = new Map(choices.map((choice, index) => [choiceKey(choice.label), options[index]?.optionId ?? ""]));
  const title = toolCall.title?.trim() ?? "";
  const header = title.endsWith(`: ${asked}`) ? title.slice(0, -(asked.length + 2)).trim() : "";
  const hidden = choices.slice(INPUT_LIMITS.promptOptions).map((choice) => choice.label);
  const detail =
    hidden.length > 0 ? sourceText("status.agent.elicitationMoreOptions", { options: hidden.join(", ") }) : "";
  return {
    question: {
      id: PERMISSION_QUESTION_ID,
      ...(header ? { header: header.slice(0, INPUT_LIMITS.promptHeader) } : {}),
      question: bounded(asked, INPUT_LIMITS.promptQuestion),
      ...(detail ? { detail: bounded(detail, INPUT_LIMITS.promptQuestion) } : {}),
      isSecret: false,
      options: choices.slice(0, INPUT_LIMITS.promptOptions),
    },
    choices: choices.map((choice) => choice.label),
    optionId: (result) => {
      const answer = getArray(getRecord(getRecord(result, "answers"), PERMISSION_QUESTION_ID), "answers").find(
        isString,
      );
      return (answer && optionIds.get(choiceKey(answer))) || null;
    },
  };
}

function choiceOf(option: PermissionOption, label: unknown): { label: string; description: string } {
  const named = isString(label) && label.trim() !== "" && option.name.startsWith(`${label}: `);
  return {
    label: bounded((named ? label : option.name).trim() || option.optionId, INPUT_LIMITS.promptOptionLabel),
    description: named ? bounded(option.name.slice(label.length + 2), INPUT_LIMITS.promptOptionDescription) : "",
  };
}

function uniqueLabels<T extends { label: string }>(choices: readonly T[]): T[] {
  const seen = new Set<string>();
  return choices.map((choice) => {
    let label = choice.label;
    for (let number = 2; seen.has(choiceKey(label)); number += 1) {
      const suffix = ` (${number})`;
      label = `${bounded(choice.label, INPUT_LIMITS.promptOptionLabel - suffix.length)}${suffix}`;
    }
    seen.add(choiceKey(label));
    return { ...choice, label };
  });
}

function bounded(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
