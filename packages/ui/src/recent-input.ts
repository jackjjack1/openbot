import { type Accessor, createSignal, onSettled } from "solid-js";

export const INPUT_REST_MS = 5_000;

export type RecentInputEvent =
  | "pointerover"
  | "pointermove"
  | "pointerdown"
  | "keydown"
  | "wheel"
  | "scroll"
  | "focusin"
  | "focusout";

export interface RecentInputOptions {
  area: () => Element | null | undefined;
  events: readonly RecentInputEvent[];
  inUseAtStart: boolean;
  inputOutsideAreaStops: boolean;
  restMs?: number;
  windowFocusStarts?: boolean;
}

export function createRecentInput(options: RecentInputOptions): Accessor<boolean> {
  const restMs = options.restMs ?? INPUT_REST_MS;
  const [inUse, setInUse] = createSignal(options.inUseAtStart);
  onSettled(() => {
    let restTimer: ReturnType<typeof setTimeout> | undefined;
    let inputAt = performance.now();
    const stopRestTimer = () => {
      if (restTimer !== undefined) clearTimeout(restTimer);
      restTimer = undefined;
    };
    const stop = () => {
      stopRestTimer();
      setInUse(false);
    };
    const stopWhenResting = () => {
      const left = restMs - (performance.now() - inputAt);
      if (left > 0) {
        restTimer = setTimeout(stopWhenResting, left);
        return;
      }
      restTimer = undefined;
      setInUse(false);
    };
    const startRestTimer = () => {
      restTimer ??= setTimeout(stopWhenResting, restMs);
    };
    const start = () => {
      inputAt = performance.now();
      setInUse(true);
      startRestTimer();
    };
    const track = (event: Event) => {
      const inside = event.target instanceof Node && options.area()?.contains(event.target) === true;
      if (!inside) {
        if (options.inputOutsideAreaStops) stop();
        return;
      }
      start();
    };
    const leaveWindow = (event: PointerEvent) => {
      if (event.relatedTarget === null && options.inputOutsideAreaStops) stop();
    };
    const pointerLeft = () => {
      if (options.inputOutsideAreaStops) stop();
    };
    const stopWhenHidden = () => {
      if (document.hidden) stop();
    };
    const listening = { capture: true, passive: true } as const;
    if (options.inUseAtStart) startRestTimer();
    for (const name of options.events) document.addEventListener(name, track, listening);
    document.addEventListener("pointerout", leaveWindow);
    document.addEventListener("pointerleave", pointerLeft);
    document.addEventListener("visibilitychange", stopWhenHidden);
    window.addEventListener("blur", stop);
    if (options.windowFocusStarts) window.addEventListener("focus", start);
    return () => {
      stopRestTimer();
      for (const name of options.events) document.removeEventListener(name, track, listening);
      document.removeEventListener("pointerout", leaveWindow);
      document.removeEventListener("pointerleave", pointerLeft);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      window.removeEventListener("blur", stop);
      window.removeEventListener("focus", start);
    };
  });
  return inUse;
}
