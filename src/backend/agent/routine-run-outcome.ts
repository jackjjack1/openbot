import { isDynamicRecord, isOneOf, isString } from "@openbot/contracts/runtime-values";

const ROUTINE_RUN_OUTCOMES = ["shown", "saved"] as const;
export type RoutineRunOutcome = (typeof ROUTINE_RUN_OUTCOMES)[number];

interface OutcomeTool {
  outcome: RoutineRunOutcome;
  readActions?: ReadonlySet<string>;
}

const shown: OutcomeTool = { outcome: "shown" };
const saved: OutcomeTool = { outcome: "saved" };

const OUTCOME_TOOLS: ReadonlyMap<string, OutcomeTool> = new Map([
  ["messaging_post", shown],
  ["messaging_change_post", shown],
  ["email_send", shown],
  ["send_gmail_draft", shown],
  ["send_outlook_draft", shown],
  ["send_to_channel", shown],
  ["channel_reply", shown],
  ["dashboard", { outcome: "shown", readActions: new Set(["list"]) }],
  ["dashboard_page", { outcome: "shown", readActions: new Set(["list", "read"]) }],
  ["home_screen_widget", { outcome: "shown", readActions: new Set(["list", "preview"]) }],
  ["set_backdrop", shown],
  ["publish_site", shown],
  ["replace_site", shown],
  ["delete_site", shown],
  ["pin_message", shown],
  ["crm_propose", shown],
  ["execute_data", saved],
  ["organize_library", saved],
  ["email_update", saved],
  ["email_organize", saved],
  ["save_gmail_attachments", saved],
  ["write_health", saved],
]);

export function isRoutineRunOutcome(value: unknown): value is RoutineRunOutcome {
  return isOneOf(ROUTINE_RUN_OUTCOMES, value);
}

export function outcomeOfTool(tool: string | null): RoutineRunOutcome | null {
  const entry = tool === null ? undefined : OUTCOME_TOOLS.get(tool);
  return entry && !entry.readActions ? entry.outcome : null;
}

export function outcomeOfAction(tool: string, args: unknown): RoutineRunOutcome | null {
  const entry = OUTCOME_TOOLS.get(tool);
  if (!entry?.readActions || !isDynamicRecord(args) || !isString(args.action)) return null;
  return entry.readActions.has(args.action) ? null : entry.outcome;
}

export function strongerOutcome(outcomes: Iterable<RoutineRunOutcome | null | undefined>): RoutineRunOutcome | null {
  let found: RoutineRunOutcome | null = null;
  for (const outcome of outcomes) {
    if (outcome === "shown") return outcome;
    if (outcome) found = outcome;
  }
  return found;
}
