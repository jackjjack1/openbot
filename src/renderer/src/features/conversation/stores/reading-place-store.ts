import type { AgentMessage } from "@openbot/ui/data";
import type { VirtualItem } from "@tanstack/virtual-core";
import { createEffect, onCleanup, untrack } from "solid-js";
import { type ChatReadingPlace, chatReadingPlaces } from "../reading-places";

const ROW_WAIT_FRAMES = 30;

export interface ReadingPlaceStoreDeps {
  identity: () => string;
  loaded: () => boolean;
  covered: () => boolean;
  messageFocusPending: () => boolean;
  unreadBoundaryMessageId: () => string | null;
  scrollElement: () => HTMLDivElement | undefined;
  timelineMessages: () => readonly AgentMessage[];
  timelineIndexById: () => ReadonlyMap<VirtualItem["key"], number>;
  scrollToIndex: (index: number) => void;
  followsLatest: () => boolean;
  readerInputSince: (time: number) => boolean;
  leaveLatest: () => void;
  placed: (element: HTMLDivElement) => void;
}

function rowTop(element: HTMLElement, row: HTMLElement): number {
  return row.getBoundingClientRect().top - element.getBoundingClientRect().top;
}

function layoutSize(element: HTMLElement): string {
  return `${element.scrollHeight}:${element.clientHeight}:${element.clientWidth}`;
}

export function createReadingPlaceStore(deps: ReadingPlaceStoreDeps) {
  let shownIdentity: string | undefined;
  let shownCovered = false;
  let placeToRestore: ChatReadingPlace | undefined;
  let shownPlace: ChatReadingPlace | undefined;
  let answerStart: { place: ChatReadingPlace; shownAt: number; scrollTop: number; layout: string } | undefined;
  let restoreFrame: number | undefined;

  function cancelRestore(): void {
    if (restoreFrame !== undefined) cancelAnimationFrame(restoreFrame);
    restoreFrame = undefined;
  }
  onCleanup(cancelRestore);

  function drawnRow(element: HTMLElement, rowId: string): HTMLElement | undefined {
    const index = untrack(deps.timelineIndexById).get(rowId);
    return element.querySelector<HTMLElement>(`.virtual-chat-row[data-index="${index}"]`) ?? undefined;
  }

  function firstVisiblePlace(element: HTMLElement): ChatReadingPlace | undefined {
    const rows = untrack(deps.timelineMessages);
    for (const row of element.querySelectorAll<HTMLElement>(".virtual-chat-row[data-index]")) {
      const offset = rowTop(element, row);
      const rowId = rows[Number(row.dataset.index)]?.id;
      if (offset + row.offsetHeight > 0 && rowId) return { rowId, offset };
    }
    return undefined;
  }

  function markAnswerStart(element: HTMLElement, place: ChatReadingPlace, shownAt: number): void {
    answerStart = { place, shownAt, scrollTop: element.scrollTop, layout: layoutSize(element) };
  }

  function staysAtAnswerStart(element: HTMLElement, place: ChatReadingPlace): boolean {
    if (!answerStart) return false;
    const { place: marked, shownAt, scrollTop, layout } = answerStart;
    const row = drawnRow(element, marked.rowId);
    const rowStays = row !== undefined && Math.abs(rowTop(element, row) - marked.offset) <= 1;
    if (layout !== layoutSize(element) && !deps.readerInputSince(shownAt)) markAnswerStart(element, place, shownAt);
    else if (rowStays) markAnswerStart(element, marked, shownAt);
    else if (Math.abs(element.scrollTop - scrollTop) > 1) answerStart = undefined;
    return answerStart !== undefined;
  }

  function showAnswerStart(element: HTMLElement, start: number): void {
    element.scrollTop = start;
    const place = firstVisiblePlace(element);
    if (place) markAnswerStart(element, place, performance.now());
    remember(element);
  }

  function leaveAnswerStart(): void {
    answerStart = undefined;
  }

  function remember(element: HTMLElement): void {
    const identity = shownIdentity;
    if (identity === undefined || identity !== untrack(deps.identity) || placeToRestore) return;
    if (untrack(deps.covered) || !untrack(deps.loaded)) return;
    if (deps.followsLatest()) {
      shownPlace = undefined;
      leaveAnswerStart();
      chatReadingPlaces.write(identity, undefined);
      return;
    }
    const place = firstVisiblePlace(element);
    if (!place) return;
    shownPlace = place;
    chatReadingPlaces.write(identity, staysAtAnswerStart(element, place) ? undefined : place);
  }

  function restore(place: ChatReadingPlace, frame: number, settling: boolean): void {
    restoreFrame = requestAnimationFrame(() => {
      restoreFrame = undefined;
      const element = deps.scrollElement();
      const index = untrack(deps.timelineIndexById).get(place.rowId);
      if (placeToRestore !== place) return;
      if (!element || index === undefined || frame > ROW_WAIT_FRAMES) {
        placeToRestore = undefined;
        return;
      }
      deps.leaveLatest();
      const row = element.querySelector<HTMLElement>(`.virtual-chat-row[data-index="${index}"]`);
      if (!row) {
        deps.scrollToIndex(index);
        restore(place, frame + 1, settling);
        return;
      }
      element.scrollTop += rowTop(element, row) - place.offset;
      deps.placed(element);
      if (settling) placeToRestore = undefined;
      else restore(place, frame + 1, true);
    });
  }

  createEffect(
    () => ({
      identity: deps.identity(),
      covered: deps.covered(),
      focusing: deps.messageFocusPending(),
      ready: deps.loaded() && deps.timelineMessages().length > 0,
      unread: deps.unreadBoundaryMessageId() !== null,
      indexes: deps.timelineIndexById(),
    }),
    ({ identity, covered, focusing, ready, unread, indexes }) => {
      const uncovered = shownCovered && !covered;
      shownCovered = covered;
      const opened = identity !== shownIdentity;
      if (opened || uncovered) {
        shownIdentity = identity;
        cancelRestore();
        if (opened) shownPlace = chatReadingPlaces.read(identity);
        placeToRestore = shownPlace;
      }
      if (focusing) {
        cancelRestore();
        placeToRestore = undefined;
        return;
      }
      const place = placeToRestore;
      if (!place || covered || !ready || restoreFrame !== undefined) return;
      if (unread || !indexes.has(place.rowId)) {
        placeToRestore = undefined;
        return;
      }
      restore(place, 0, false);
    },
  );

  return { remember, showAnswerStart, leaveAnswerStart };
}
