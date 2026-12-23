import { createEffect, createSignal, onSettled, untrack } from "solid-js";
import { stillFacesEnabled } from "../../document-rendering";
import { useText } from "../../text";
import { prefersReducedMotion } from "../../utils";
import type { AppLoadingScreenProps } from "./AppLoadingScreen";
import { LAND_MS, type LayersMotion, RISE_MS, sameMarks, startLayers } from "./layers-motion";
import { takeLayersSeat } from "./layers-run";
import type { AppWindowView, FoundWindow, WindowDrawing } from "./window-drawing";

const SLOW_AFTER_MS = 4000;
const QUICK_EXIT_MS = 600;
const CHAT_LIMIT_MS = 1500;
const WINDOW_LIMIT_MS = 100;
const REST_LIMIT_MS = 600;
const PICTURES_LIMIT_MS = 200;
const EXIT_LIMIT_MS = RISE_MS + WINDOW_LIMIT_MS + CHAT_LIMIT_MS + REST_LIMIT_MS + PICTURES_LIMIT_MS + LAND_MS + 1000;
const EXIT_ANIMATION = "app-loading-exit";

type Phase = "loading" | "land" | "fade";

function wait(duration: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, duration));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
}

async function waitUntil(shown: () => boolean, limit: number): Promise<void> {
  const deadline = performance.now() + limit;
  while (!shown() && performance.now() < deadline) await nextFrame();
}

function keepPictures(drawing: WindowDrawing, found: FoundWindow): void {
  const nths = new Map<string, number>();
  for (const sheet of found.sheets) {
    const nth = nths.get(sheet.name) ?? 0;
    nths.set(sheet.name, nth + 1);
    const drawn = drawing.sheets.filter((other) => other.name === sheet.name)[nth]?.marks;
    const pictures = drawn?.filter((mark) => mark.name === "avatar").map((mark) => mark.picture) ?? [];
    for (const [index, mark] of sheet.marks.filter((other) => other.name === "avatar").entries()) {
      mark.picture ??= pictures[index];
    }
  }
}

export function LayersLoadingScreen(props: AppLoadingScreenProps) {
  const { t } = useText();
  const still = prefersReducedMotion() || stillFacesEnabled();
  const appWindow: AppWindowView | undefined = untrack(() => props.appWindow);
  const seat = takeLayersSeat(appWindow?.drawing ?? null);
  const mountedAt = seat.age() / 1000;
  const [phase, setPhase] = createSignal<Phase>("loading");
  const [slow, setSlow] = createSignal(false);
  let root: HTMLElement | undefined;
  let room: HTMLElement | undefined;
  let world: HTMLElement | undefined;
  let motion: LayersMotion | undefined;
  let guard: ReturnType<typeof setTimeout> | undefined;
  let ready = false;
  let leaving = false;
  let viewsMounted = false;
  let exited = false;

  function mountViews(): void {
    if (viewsMounted) return;
    viewsMounted = true;
    props.onMountViews?.();
  }

  function finishExit(): void {
    if (exited) return;
    exited = true;
    clearTimeout(guard);
    mountViews();
    props.onExited?.();
  }

  function fade(): void {
    seat.handOver();
    mountViews();
    setPhase("fade");
  }

  function keepLoading(): void {
    seat.stay();
    leaving = false;
    clearTimeout(guard);
  }

  async function waitForRise(): Promise<void> {
    let watched: LayersMotion | undefined;
    while (motion && watched !== motion) {
      watched = motion;
      await watched.risen();
    }
  }

  async function findWindow(view: AppWindowView): Promise<FoundWindow | undefined> {
    await waitUntil(() => view.shows("window"), WINDOW_LIMIT_MS);
    if (!view.shows("window")) return undefined;
    await waitUntil(view.showsPage, CHAT_LIMIT_MS);
    if (seat.remembered) {
      const kinds = [...new Set(seat.drawing.sheets.map((sheet) => sheet.name))].filter((name) => name !== "card");
      await waitUntil(() => kinds.every((name) => view.shows(name)), REST_LIMIT_MS);
    }
    await nextFrame();
    const found = view.read((name) => seat.drawing.sheets.filter((sheet) => sheet.name === name).length);
    if (!found) return undefined;
    const nths = new Map<string, number>();
    const changed = found.sheets.filter((sheet) => {
      const nth = nths.get(sheet.name) ?? 0;
      nths.set(sheet.name, nth + 1);
      const drawn = seat.drawing.sheets.filter((other) => other.name === sheet.name)[nth];
      return drawn && !sameMarks(drawn.marks, sheet.marks);
    });
    await Promise.race([view.drawPictures({ ...found, sheets: changed }), wait(PICTURES_LIMIT_MS)]);
    keepPictures(seat.drawing, found);
    return found;
  }

  async function pageStillLoads(): Promise<boolean> {
    mountViews();
    await nextFrame();
    return appWindow?.shows("window") === true && !appWindow.showsPage();
  }

  async function leave(exit: "now" | "quick" | "land"): Promise<void> {
    if (still || exit === "now" || (exit === "quick" && !(await pageStillLoads()))) {
      if (!exited) fade();
      return;
    }
    if (!seat.alone()) {
      fade();
      return;
    }
    await waitForRise();
    if (exited) return;
    if (!ready) {
      keepLoading();
      return;
    }
    if (!seat.alone()) {
      fade();
      return;
    }
    seat.land();
    mountViews();
    const found = appWindow && (await findWindow(appWindow));
    if (exited) return;
    if (!ready) {
      keepLoading();
      return;
    }
    if (!found || !motion) {
      fade();
      return;
    }
    setPhase("land");
    await motion.land(found);
    finishExit();
  }

  createEffect(phase, (current) => {
    if (current !== "fade") return;
    if (root && !getComputedStyle(root).animationName.includes(EXIT_ANIMATION)) queueMicrotask(finishExit);
  });

  createEffect(
    () => [props.ready === true, untrack(() => props.exit)] as const,
    ([nowReady, exit]) => {
      ready = nowReady;
      if (!ready || leaving) return;
      leaving = true;
      if (document.visibilityState === "hidden") {
        queueMicrotask(finishExit);
        return;
      }
      guard = setTimeout(finishExit, EXIT_LIMIT_MS);
      const quick = exit === undefined && seat.age() < QUICK_EXIT_MS;
      void leave(exit === "fade" ? "now" : quick ? "quick" : "land");
    },
  );

  onSettled(() => {
    const slowTimer = setTimeout(() => setSlow(true), Math.max(0, SLOW_AFTER_MS - seat.age()));
    let width = 0;
    let height = 0;
    const sizes = new ResizeObserver(() => {
      if (!root || !room || !world || exited) return;
      if (root.clientWidth === width && root.clientHeight === height) return;
      width = root.clientWidth;
      height = root.clientHeight;
      if (untrack(phase) === "land") {
        finishExit();
        return;
      }
      motion?.stop();
      motion = startLayers({ root, room, world }, seat, still);
    });
    if (root && room && world) {
      width = root.clientWidth;
      height = root.clientHeight;
      motion = startLayers({ root, room, world }, seat, still);
      sizes.observe(root);
    }
    return () => {
      exited = true;
      clearTimeout(slowTimer);
      clearTimeout(guard);
      sizes.disconnect();
      motion?.stop();
      seat.leave();
    };
  });

  function handleAnimationEnd(event: AnimationEvent): void {
    if (event.animationName === EXIT_ANIMATION && event.target === event.currentTarget) finishExit();
  }

  return (
    <main
      ref={(element) => {
        root = element;
      }}
      class="app-loading"
      style={{ "--app-loading-at": `${mountedAt}s` }}
      data-scene="layers"
      data-phase={phase()}
      data-slow={slow() ? "" : undefined}
      role="status"
      aria-live="polite"
      aria-busy={props.ready ? "false" : "true"}
      onAnimationEnd={handleAnimationEnd}
    >
      <span class="sr-only">{props.label ?? t("webClient.loading")}</span>
      <div
        ref={(element) => {
          room = element;
        }}
        class="app-loading-room"
        aria-hidden="true"
      >
        <div
          ref={(element) => {
            world = element;
          }}
          class="app-loading-world"
        />
      </div>
      <p class="app-loading-slow-status" aria-hidden="true">
        {props.title ?? t("webClient.loading")}
      </p>
    </main>
  );
}
