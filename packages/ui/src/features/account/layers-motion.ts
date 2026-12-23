import type { LayersSeat } from "./layers-run";
import type { DrawingBox, DrawingMark, DrawingSheet, FoundMark, FoundWindow, WindowDrawing } from "./window-drawing";

export const RISE_MS = 1150;
export const LAND_MS = 860;

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const EASE_TRAVEL = "cubic-bezier(0.7, 0, 0.16, 1)";
const FLAT = "translateY(0%) scale3d(1, 1, 1) rotateX(0deg) rotateZ(0deg)";
const LARGEST_FIT = 1.4;
const SCALE = 0.6;
const TIP = 52;
const TURN = 34;
const WIDTH_SHARE = 0.69;
const HEIGHT_SHARE = 0.61;
const PERSPECTIVE_SHARE = 1.676;
const EDGES = 5;
const EDGE_STEP = 3;
const GLOW_REACH = 14;
const SHINE_STEP_S = 0.6;

interface BuiltSheet {
  sheet: DrawingSheet;
  element: HTMLElement;
  marks: HTMLElement;
  nth: number;
}

export interface LayersStage {
  root: HTMLElement;
  room: HTMLElement;
  world: HTMLElement;
}

export interface LayersMotion {
  risen: () => Promise<void>;
  land: (found: FoundWindow) => Promise<void>;
  stop: () => void;
}

function pose(down: number, scale: number, tip: number, turn: number): string {
  return `translateY(${down}%) scale3d(${scale}, ${scale}, ${scale / SCALE}) rotateX(${tip}deg) rotateZ(${turn}deg)`;
}

function fitTilted(room: HTMLElement, drawing: WindowDrawing): { fit: number; perspective: number } {
  const across = Math.cos((TURN * Math.PI) / 180);
  const along = Math.sin((TURN * Math.PI) / 180);
  const width = drawing.width * across + drawing.height * along;
  const depth = drawing.width * along + drawing.height * across;
  const height = depth * Math.cos((TIP * Math.PI) / 180);
  const fit = Math.min(
    LARGEST_FIT,
    (room.clientWidth * WIDTH_SHARE) / (width * SCALE),
    (room.clientHeight * HEIGHT_SHARE) / (height * SCALE),
  );
  return { fit, perspective: depth * fit * PERSPECTIVE_SHARE };
}

function css(box: DrawingBox): { left: string; top: string; width: string; height: string } {
  return { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` };
}

function piece(parent: HTMLElement, name: string, className: string, box?: DrawingBox): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.dataset.name = name;
  if (box) Object.assign(element.style, css(box));
  parent.appendChild(element);
  return element;
}

function shownBox(mark: FoundMark): DrawingBox {
  return mark.picture ? mark.box : (mark.bare ?? mark.box);
}

function addMarks(layer: HTMLElement, name: string, marks: readonly FoundMark[]): HTMLElement {
  const group = piece(layer, name, "app-loading-layer-marks");
  for (const mark of marks) {
    const element = piece(group, mark.name, "app-loading-layer-mark", shownBox(mark));
    element.dataset.tint = String(mark.tint ?? 0);
    if (!mark.picture) continue;
    element.dataset.picture = "";
    element.style.backgroundImage = `url("${mark.picture}")`;
    if (mark.corner) element.style.borderRadius = mark.corner;
  }
  return group;
}

export function sameMarks(one: readonly DrawingMark[], two: readonly DrawingMark[]): boolean {
  if (one.length !== two.length) return false;
  return one.every((mark, index) => {
    const other = two[index];
    return (
      other?.name === mark.name &&
      other.box.x === mark.box.x &&
      other.box.y === mark.box.y &&
      other.box.width === mark.box.width
    );
  });
}

function buildSheets(world: HTMLElement, drawing: WindowDrawing): BuiltSheet[] {
  const left = (world.clientWidth - drawing.width) / 2;
  const top = (world.clientHeight - drawing.height) / 2;
  const built: BuiltSheet[] = [];
  for (const sheet of drawing.sheets) {
    const { name, box, corner, above } = sheet;
    const under = above === undefined ? undefined : built[above];
    if (under) {
      piece(under.element, name, "app-loading-layer-glow", {
        x: box.x - under.sheet.box.x - GLOW_REACH,
        y: box.y - under.sheet.box.y - GLOW_REACH,
        width: box.width + GLOW_REACH * 2,
        height: box.height + GLOW_REACH * 2,
      });
    }
    const element = piece(world, name, "app-loading-layer", { ...box, x: box.x + left, y: box.y + top });
    element.style.borderRadius = corner;
    const nth = built.filter((other) => other.sheet.name === name).length;
    element.style.setProperty("--app-loading-turn", `${-nth * SHINE_STEP_S}s`);
    for (let step = 1; step <= EDGES; step += 1) {
      piece(element, "edge", "app-loading-layer-edge").style.translate = `0 0 ${-step * EDGE_STEP}px`;
    }
    piece(element, "face", "app-loading-layer-face");
    built.push({ sheet, element, marks: addMarks(element, "first", sheet.marks), nth });
  }
  return built;
}

function whenDone(animation: Animation): Promise<void> {
  return animation.finished.then(
    () => undefined,
    () => undefined,
  );
}

export function startLayers(stage: LayersStage, seat: LayersSeat, still: boolean): LayersMotion {
  const { root, room, world } = stage;
  const { drawing } = seat;
  const running = new Set<Animation>();
  const { fit, perspective } = fitTilted(room, drawing);
  const tilted = pose(6, SCALE * fit, TIP, -TURN);
  const sheets = buildSheets(world, drawing);
  room.style.perspective = `${perspective}px`;
  root.dataset.shown = "";

  function play(element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
    const animation = element.animate(keyframes, { fill: "both", easing: EASE_OUT, ...options });
    running.add(animation);
    return animation;
  }

  function loop(element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): void {
    play(element, keyframes, {
      fill: "none",
      easing: "ease-in-out",
      direction: "alternate",
      iterations: Number.POSITIVE_INFINITY,
      ...options,
    });
  }

  function stop(): void {
    for (const animation of running) animation.cancel();
    running.clear();
    world.replaceChildren();
  }

  function fadeGlow(from: number, to: number, duration: number): void {
    for (const glow of world.querySelectorAll(".app-loading-layer-glow")) {
      play(glow, [{ opacity: from }, { opacity: to }], { duration });
    }
  }

  function rise(): Animation {
    play(room, [{ opacity: 0 }, { opacity: 1 }], { duration: 420 });
    fadeGlow(0, 1, RISE_MS);
    for (const { sheet, element } of sheets) {
      play(element, [{ translate: "0 0 0" }, { translate: `0 0 ${sheet.height}px` }], {
        duration: RISE_MS - 150,
        delay: sheet.height * 0.45,
      });
    }
    const risen = play(world, [{ transform: pose(0, 0.54 * fit, 16, -8) }, { transform: tilted }], {
      duration: RISE_MS,
    });
    loop(world, [{ transform: tilted }, { transform: pose(6, SCALE * fit, 48, -27) }], {
      duration: 6000,
      delay: RISE_MS,
    });
    sheets.forEach(({ sheet, element }, index) => {
      loop(element, [{ translate: `0 0 ${sheet.height}px` }, { translate: `0 0 ${sheet.height * 1.22}px` }], {
        duration: 2400,
        delay: RISE_MS + index * 90,
      });
    });
    return risen;
  }

  function landSheet({ sheet, element, marks }: BuiltSheet, place: DrawingSheet, box: DrawingBox): void {
    const now = getComputedStyle(element);
    if (!sameMarks(sheet.marks, place.marks)) {
      const real = addMarks(element, "real", place.marks);
      const options = { duration: LAND_MS * 0.6, easing: "ease-in-out" };
      play(marks, [{ opacity: 1 }, { opacity: 0 }], options);
      play(real, [{ opacity: 0 }, { opacity: 1 }], options);
    }
    play(
      element,
      [
        { ...css(sheet.box), left: now.left, top: now.top, translate: now.translate, borderRadius: now.borderRadius },
        { ...css(box), translate: "0 0 0", borderRadius: place.corner },
      ],
      { duration: LAND_MS - 90, delay: Math.min(90, sheet.height * 0.3), easing: EASE_TRAVEL },
    );
  }

  function vanish({ element }: BuiltSheet): void {
    play(element, [{ translate: getComputedStyle(element).translate }, { translate: "0 0 0" }], {
      duration: LAND_MS,
      easing: EASE_TRAVEL,
    });
    for (const child of element.children) {
      play(child, [{ opacity: 1 }, { opacity: 0 }], { duration: LAND_MS * 0.45 });
    }
  }

  async function land(found: FoundWindow): Promise<void> {
    const origin = root.getBoundingClientRect();
    const from = getComputedStyle(world).transform;
    fadeGlow(1, 0, LAND_MS * 0.3);
    for (const built of sheets) {
      const place = found.sheets.filter((sheet) => sheet.name === built.sheet.name)[built.nth];
      if (place) {
        const { box } = place;
        const x = box.x + found.left - origin.left;
        const y = box.y + found.top - origin.top;
        landSheet(built, place, { ...box, x, y });
      } else vanish(built);
    }
    const gone = play(root, [{ opacity: 1 }, { opacity: 0 }], {
      duration: 260,
      delay: LAND_MS - 160,
      easing: "ease-out",
    });
    play(world, [{ transform: from }, { transform: FLAT }], { duration: LAND_MS, easing: EASE_TRAVEL });
    await whenDone(gone);
  }

  if (still) {
    world.style.transform = tilted;
    for (const { sheet, element } of sheets) element.style.translate = `0 0 ${sheet.height}px`;
    return { risen: () => Promise.resolve(), land: () => Promise.resolve(), stop };
  }

  const risen = rise();
  const start = seat.timelineStart();
  if (start === undefined) {
    void risen.ready.then(
      () => {
        if (typeof risen.startTime === "number") seat.startTimeline(risen.startTime);
      },
      () => undefined,
    );
  } else {
    for (const animation of running) animation.startTime = start;
  }
  return { risen: () => whenDone(risen), land, stop };
}
