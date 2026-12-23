import {
  type DashboardPagePartRef,
  type DashboardPageSection,
  dashboardPageActionGroup,
} from "@openbot/contracts/dashboard-page-document";
import type { DashboardPageView } from "@openbot/contracts/ipc";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { dashboardPageRequest } from "./dashboard-page-request";

const WAIT_MS = 180_000;

interface PageComment {
  id: string;
  part: DashboardPagePartRef;
  text: string;
  sentIn: string | null;
  updatedAt: string;
}

interface PageChoice {
  group: string;
  part: DashboardPagePartRef;
  action: string;
  label: string;
  sentIn: string | null;
  updatedAt: string;
}

type PageStatusKind = "sending" | "waiting" | "sent" | "failed";

interface PageStatus {
  kind: PageStatusKind;
  batch: string;
  updatedAt: string;
  error?: unknown;
}

interface PageDraft {
  comments: readonly PageComment[];
  choices: readonly PageChoice[];
  status: PageStatus | null;
  text: string;
  askOpen: boolean;
  askFocus: boolean;
  failures: number;
  editingId: string | null;
  editingText: string;
}

const EMPTY_DRAFT: PageDraft = {
  comments: [],
  choices: [],
  status: null,
  text: "",
  askOpen: false,
  askFocus: false,
  failures: 0,
  editingId: null,
  editingText: "",
};

function withoutEmptyComment(draft: PageDraft): PageDraft {
  return {
    ...draft,
    editingId: null,
    comments: draft.comments.filter((comment) => comment.id !== draft.editingId || comment.text !== ""),
  };
}

function withSavedComment(draft: PageDraft): PageDraft {
  const { editingId } = draft;
  if (editingId === null) return draft;
  const text = draft.editingText.trim();
  return {
    ...draft,
    editingId: null,
    comments:
      text === ""
        ? draft.comments.filter((comment) => comment.id !== editingId)
        : draft.comments.map((comment) => (comment.id === editingId ? { ...comment, text } : comment)),
  };
}

function joinedLines(first: string, second: string): string {
  return first ? (second ? `${first}\n${second}` : first) : second;
}

export function useDashboardPageDraft(
  serverId: string,
  page: DashboardPageView | null,
  sections: readonly DashboardPageSection[],
) {
  const { t } = useText();
  const { sendMessage } = useMobileWorkspaceActions();
  const [drafts, setDrafts] = useState<Readonly<Record<string, PageDraft>>>({});
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running) clearTimeout(timer);
    };
  }, []);

  const key = page ? `${serverId}/${page.id}` : null;
  const updatedAt = page?.updatedAt;
  const draft = (key === null ? undefined : drafts[key]) ?? EMPTY_DRAFT;
  const updateKey = useCallback((target: string, change: (draft: PageDraft) => PageDraft) => {
    setDrafts((current) => ({ ...current, [target]: change(current[target] ?? EMPTY_DRAFT) }));
  }, []);
  const update = useCallback(
    (change: (draft: PageDraft) => PageDraft) => {
      if (key !== null) updateKey(key, change);
    },
    [key, updateKey],
  );

  const comments = useMemo(
    () => draft.comments.filter((comment) => comment.updatedAt === updatedAt),
    [draft.comments, updatedAt],
  );
  const choices = useMemo(
    () => draft.choices.filter((choice) => choice.updatedAt === updatedAt),
    [draft.choices, updatedAt],
  );
  const pendingComments = comments.filter((comment) => comment.sentIn === null && comment.text !== "");
  const pendingChoices = choices.filter((choice) => choice.sentIn === null);
  const editing = comments.find((comment) => comment.id === draft.editingId) ?? null;
  const awaitsPage = draft.status?.kind === "waiting" || draft.status?.kind === "sent";
  const statusShown = !awaitsPage || draft.status?.updatedAt === updatedAt;
  const status = statusShown ? draft.status : null;
  const sending = status?.kind === "sending";
  const hasNotes = pendingComments.length > 0 || pendingChoices.length > 0;

  const placeComment = (part: DashboardPagePartRef) => {
    if (updatedAt === undefined) return;
    const id = Crypto.randomUUID();
    update((current) => {
      const closed = withSavedComment(current);
      return {
        ...closed,
        editingId: id,
        editingText: "",
        comments: [
          ...closed.comments.filter((comment) => comment.updatedAt === updatedAt),
          { id, part, text: "", sentIn: null, updatedAt },
        ],
      };
    });
  };
  const editComment = (id: string) =>
    update((current) => {
      const saved = withSavedComment(current);
      return {
        ...saved,
        editingId: id,
        editingText: saved.comments.find((comment) => comment.id === id)?.text ?? "",
      };
    });
  const setEditingText = (editingText: string) => update((current) => ({ ...current, editingText }));
  const closeComment = () =>
    update((current) => ({
      ...withoutEmptyComment(current),
      askOpen: current.askOpen && hasNotes,
      askFocus: false,
    }));
  const saveComment = (typed?: string) =>
    update((current) => {
      if (current.editingId === null) return current;
      const editingText = typed ?? current.editingText;
      const saved = withSavedComment({ ...current, editingText });
      return editingText.trim() === "" ? saved : { ...saved, askOpen: true, askFocus: false };
    });
  const removeComment = (id: string) =>
    update((current) => ({
      ...current,
      editingId: current.editingId === id ? null : current.editingId,
      askFocus: false,
      comments: current.comments.filter((comment) => comment.id !== id),
    }));
  const clearComments = () =>
    update((current) => ({
      ...current,
      editingId: null,
      comments: current.comments.filter((comment) => comment.sentIn !== null),
    }));

  const choose = (part: DashboardPagePartRef, raw: string, action: string, label: string) => {
    if (updatedAt === undefined) return;
    const group = dashboardPageActionGroup(part.id, raw, action);
    const existing = choices.find((choice) => choice.group === group);
    if (existing?.sentIn) return;
    void haptics.selection();
    update((current) => {
      const rest = current.choices.filter((choice) => choice.updatedAt === updatedAt && choice.group !== group);
      if (existing?.action === action) return { ...current, choices: rest };
      return {
        ...current,
        askOpen: true,
        askFocus: false,
        choices: [...rest, { group, part, action, label, sentIn: null, updatedAt }],
      };
    });
  };
  const choiceState = (part: DashboardPagePartRef, raw: string, action: string): "chosen" | "other" | null => {
    const group = dashboardPageActionGroup(part.id, raw, action);
    const choice = choices.find((item) => item.group === group);
    if (!choice) return null;
    return choice.action === action ? "chosen" : "other";
  };
  const clearChoices = () =>
    update((current) => ({ ...current, choices: current.choices.filter((choice) => choice.sentIn !== null) }));

  const setText = (text: string) => update((current) => ({ ...current, text }));
  const openAsk = () => update((current) => ({ ...current, askOpen: true, askFocus: true }));
  const closeAsk = () =>
    update((current) => ({
      ...current,
      askOpen: false,
      askFocus: false,
      status: current.askOpen && current.status?.kind !== "failed" ? current.status : null,
    }));
  const addText = (text: string) =>
    update((current) => ({
      ...current,
      askOpen: true,
      askFocus: false,
      text: joinedLines(current.text, text),
    }));

  const send = async (typed: string) => {
    const request = typed.trim();
    if (!page || key === null || sending || (request === "" && !hasNotes)) return;
    const message = dashboardPageRequest(
      page,
      sections,
      { comments: pendingComments, choices: pendingChoices, request },
      t,
    );
    const batch = Crypto.randomUUID();
    const commentIds = new Set(pendingComments.map((comment) => comment.id));
    const groups = new Set(pendingChoices.map((choice) => choice.group));
    const sent = { batch, updatedAt: page.updatedAt };
    void haptics.impact("soft");
    updateKey(key, (current) => ({
      ...withoutEmptyComment(current),
      text: "",
      askOpen: false,
      status: { kind: "sending", ...sent },
      comments: current.comments.map((item) => (commentIds.has(item.id) ? { ...item, sentIn: batch } : item)),
      choices: current.choices.map((item) =>
        groups.has(item.group) && item.updatedAt === page.updatedAt ? { ...item, sentIn: batch } : item,
      ),
    }));
    try {
      await sendMessage(page.agentId, message, [], null, serverId, Crypto.randomUUID());
    } catch (error) {
      void haptics.notification("error");
      updateKey(key, (current) => ({
        ...current,
        askOpen: true,
        askFocus: false,
        failures: current.failures + 1,
        text: joinedLines(request, current.text),
        status: { kind: "failed", error, ...sent },
        comments: current.comments.map((item) => (item.sentIn === batch ? { ...item, sentIn: null } : item)),
        choices: current.choices.map((item) => (item.sentIn === batch ? { ...item, sentIn: null } : item)),
      }));
      return;
    }
    updateKey(key, (current) => ({ ...current, status: { kind: "waiting", ...sent } }));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      updateKey(key, (current) => ({
        ...current,
        status:
          current.status?.batch === batch && current.status.kind === "waiting"
            ? { ...current.status, kind: "sent" }
            : current.status,
        comments: current.comments.filter((comment) => comment.sentIn !== batch),
        choices: current.choices.filter((choice) => choice.sentIn !== batch),
      }));
    }, WAIT_MS);
    timers.current.add(timer);
  };

  return {
    comments,
    pendingComments,
    pendingChoices,
    editing,
    editingText: draft.editingText,
    status,
    sending,
    hasNotes,
    text: draft.text,
    askOpen: draft.askOpen,
    askFocus: draft.askFocus,
    failures: draft.failures,
    placeComment,
    editComment,
    setEditingText,
    closeComment,
    saveComment,
    removeComment,
    clearComments,
    choose,
    choiceState,
    clearChoices,
    setText,
    openAsk,
    closeAsk,
    addText,
    send,
  };
}

export type DashboardPageDraft = ReturnType<typeof useDashboardPageDraft>;
