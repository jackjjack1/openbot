import { rendererDuration } from "./activity-timing";

const MAX_ROOM_PX = 240;
const LAYOUT_CHANGE_WINDOW_MS = 600;
export const CHAT_ROOM_RELEASE_DELAY_MS = 800;

export interface ChatLengthHold {
  readonly tail: HTMLElement;
  keep(following: boolean): void;
  noteScroll(following: boolean): void;
  noteReaderAction(): void;
  notePageChange(): void;
  heldRoom(): number;
  release(): void;
  reset(): void;
}

export function createChatLengthHold(scroller: HTMLElement, tail: HTMLElement): ChatLengthHold {
  let room = 0;
  let heldEnd: number | undefined;
  let width = scroller.clientWidth;
  let steadyTop = scroller.scrollTop;
  let layoutChangedAt = Number.NEGATIVE_INFINITY;

  function setRoom(next: number): void {
    if (next === room) return;
    room = next;
    tail.style.marginBottom = next > 0 ? `${next}px` : "";
  }

  return {
    tail,
    keep(following) {
      const end = Math.round(
        tail.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop,
      );
      if (scroller.clientWidth !== width) {
        width = scroller.clientWidth;
        layoutChangedAt = performance.now();
      }
      const mayGrow = following && performance.now() - layoutChangedAt > LAYOUT_CHANGE_WINDOW_MS;
      const lost = Math.max(0, (heldEnd ?? end + room) - end);
      const next = Math.min(lost, mayGrow ? MAX_ROOM_PX : room);
      setRoom(next);
      heldEnd = end + next;
      if (mayGrow && scroller.scrollTop < steadyTop) scroller.scrollTop = steadyTop;
      steadyTop = Math.min(steadyTop, scroller.scrollHeight - scroller.clientHeight);
    },
    noteScroll(following) {
      steadyTop = following ? Math.max(steadyTop, scroller.scrollTop) : scroller.scrollTop;
    },
    noteReaderAction() {
      layoutChangedAt = performance.now();
    },
    notePageChange() {
      heldEnd = undefined;
      steadyTop = 0;
      layoutChangedAt = performance.now();
    },
    heldRoom: () => room,
    release() {
      if (room === 0) return;
      const from = room;
      setRoom(0);
      heldEnd = undefined;
      const duration = rendererDuration("--openbot-duration-overlay", 240);
      if (duration > 0)
        tail.animate([{ marginBottom: `${from}px` }, { marginBottom: "0px" }], { duration, easing: "ease-out" });
    },
    reset() {
      setRoom(0);
      heldEnd = undefined;
      steadyTop = 0;
    },
  };
}
