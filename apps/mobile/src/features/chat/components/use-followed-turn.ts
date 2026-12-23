import type { ConversationMessage } from "@openbot/contracts/ipc";
import { useEffect, useRef, useState } from "react";
import { latestTurnId } from "../model/turn-thinking";

const REPLY_START_WAIT_MS = 10_000;
const REPLY_ENDED_WAIT_MS = 1_500;

export interface FollowedReply {
  loaded: boolean;
  replyExpected: boolean;
  runningTurnId: string | null;
  runningTurnMayBeOld: boolean;
  replyMessages: readonly ConversationMessage[];
}

export function useFollowedTurnId(conversation: FollowedReply, openedTurnId: string): string | null {
  const [followed, setFollowed] = useState<string | null>(openedTurnId || null);
  const [knownTurnIds, setKnownTurnIds] = useState<ReadonlySet<string> | null>(null);
  if (followed !== null || !conversation.loaded) return followed;
  const { runningTurnId, replyMessages } = conversation;
  const isNew = (turnId: string | null) => turnId !== null && knownTurnIds !== null && !knownTurnIds.has(turnId);
  const pageReplaced =
    knownTurnIds !== null &&
    knownTurnIds.size > 0 &&
    !replyMessages.some((message) => message.turnId && knownTurnIds.has(message.turnId));
  const latest = conversation.replyExpected || pageReplaced ? null : latestTurnId(replyMessages);
  const running = !conversation.runningTurnMayBeOld || isNew(runningTurnId) ? runningTurnId : null;
  const next = running ?? (isNew(latest) ? latest : null);
  if (next !== null) setFollowed(next);
  else if (knownTurnIds === null)
    setKnownTurnIds(new Set(replyMessages.flatMap((message) => (message.turnId ? [message.turnId] : []))));
  return next;
}

export function useReplyMissing(awaiting: boolean, replyExpected: boolean, online: boolean): boolean {
  const [missing, setMissing] = useState(false);
  const expectedBefore = useRef(false);
  useEffect(() => {
    if (replyExpected) expectedBefore.current = true;
    else if (!online) expectedBefore.current = false;
    if (!awaiting || replyExpected || !online) {
      setMissing(false);
      return;
    }
    const timer = setTimeout(
      () => setMissing(true),
      expectedBefore.current ? REPLY_ENDED_WAIT_MS : REPLY_START_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [awaiting, replyExpected, online]);
  return awaiting && missing;
}
