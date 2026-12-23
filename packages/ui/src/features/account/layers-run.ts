import { GENERIC_WINDOW, type WindowDrawing } from "./window-drawing";

const HANDOFF_MS = 1000;

interface LayersRun {
  drawing: WindowDrawing;
  remembered: boolean;
  startedAt: number;
  timelineStart: number | undefined;
  waiting: Set<object>;
  screens: Set<object>;
  leaving: boolean;
}

export interface LayersSeat {
  drawing: WindowDrawing;
  remembered: boolean;
  age: () => number;
  timelineStart: () => number | undefined;
  startTimeline: (time: number) => void;
  alone: () => boolean;
  handOver: () => void;
  land: () => void;
  stay: () => void;
  leave: () => void;
}

const shared: { run: LayersRun | undefined; lastLeft: number } = {
  run: undefined,
  lastLeft: Number.NEGATIVE_INFINITY,
};

export function takeLayersSeat(remembered: WindowDrawing | null): LayersSeat {
  const now = performance.now();
  const last = shared.run;
  const recent = last && (last.screens.size > 0 || now - shared.lastLeft <= HANDOFF_MS);
  const run: LayersRun =
    last && recent && !last.leaving
      ? last
      : {
          drawing: remembered ?? GENERIC_WINDOW,
          remembered: remembered !== null,
          startedAt: now,
          timelineStart: undefined,
          waiting: new Set(),
          screens: new Set(),
          leaving: false,
        };
  shared.run = run;
  const token = {};
  run.screens.add(token);
  run.waiting.add(token);
  return {
    drawing: run.drawing,
    remembered: run.remembered,
    age: () => performance.now() - run.startedAt,
    timelineStart: () => run.timelineStart,
    startTimeline: (time) => {
      run.timelineStart ??= time;
    },
    alone: () => run.waiting.size === 1 && run.waiting.has(token),
    handOver: () => {
      run.waiting.delete(token);
    },
    land: () => {
      run.leaving = true;
    },
    stay: () => {
      run.leaving = false;
    },
    leave: () => {
      run.screens.delete(token);
      run.waiting.delete(token);
      shared.lastLeft = performance.now();
    },
  };
}
