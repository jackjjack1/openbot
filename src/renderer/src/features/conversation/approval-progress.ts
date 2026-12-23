import type { AgentApproval } from "@openbot/contracts/ipc";
import { sourceTextValues } from "@openbot/i18n/source";
import {
  type MediaApprovalProgress,
  mediaApprovalCandidate,
} from "@openbot/ui/features/conversation/MediaApprovalCard";
import { createMemo } from "solid-js";

const KEPT_RUNS = 20;
const CREDIT_MEDIA_REQUESTS = ["status.agent.creditImageApproval", "status.agent.creditVideoApproval"] as const;

function creditMediaRequest(approval: AgentApproval): boolean {
  const reason = approval.reason;
  if (!mediaApprovalCandidate(approval) || !reason) return false;
  for (let end = reason.indexOf(". "); ; end = reason.indexOf(". ", end + 1)) {
    const request = end < 0 ? reason : reason.slice(0, end + 1);
    if (CREDIT_MEDIA_REQUESTS.some((key) => sourceTextValues(request, key))) return true;
    if (end < 0) return false;
  }
}

interface ApprovalRun {
  seen: Set<string>;
  shown: Set<string>;
  lowerBound: boolean;
}

function turnOf(approval: AgentApproval): string {
  return JSON.stringify([approval.agentId, approval.threadId, approval.turnId]);
}

function fromSnapshot(approval: AgentApproval): boolean {
  return "truncated" in approval;
}

export function createApprovalProgress(
  shown: () => AgentApproval | undefined,
  waiting: () => readonly AgentApproval[] | undefined,
  listComplete: () => boolean,
) {
  const runs = new Map<string, ApprovalRun>();
  return createMemo((): MediaApprovalProgress | undefined => {
    const current = shown();
    if (!current || !creditMediaRequest(current)) return undefined;
    const complete = listComplete();
    const turn = turnOf(current);
    const id = String(current.requestId);
    const sameTurn = (waiting() ?? []).filter((approval) => turnOf(approval) === turn && creditMediaRequest(approval));
    let run = runs.get(turn);
    if (!run?.seen.has(id)) {
      const cut = !complete && [current, ...sameTurn].some(fromSnapshot);
      run = { seen: new Set([id]), shown: new Set(), lowerBound: cut };
      runs.delete(turn);
      runs.set(turn, run);
      for (const old of runs.keys()) if (runs.size > KEPT_RUNS) runs.delete(old);
    }
    for (const approval of sameTurn) {
      const approvalId = String(approval.requestId);
      if (!complete && !run.seen.has(approvalId) && fromSnapshot(approval)) run.lowerBound = true;
      run.seen.add(approvalId);
    }
    if (complete) run.lowerBound = false;
    run.shown.add(id);
    const waitingCount = sameTurn.some((approval) => String(approval.requestId) === id)
      ? sameTurn.length
      : sameTurn.length + 1;
    const position = Math.max(run.shown.size, complete ? run.seen.size - waitingCount + 1 : 0);
    return run.seen.size > 1 ? { position, total: run.seen.size, lowerBound: run.lowerBound } : undefined;
  });
}
