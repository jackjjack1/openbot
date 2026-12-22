export type SceneMotion =
  | { kind: "still" }
  | { kind: "cross"; speed: number; cycle: number; bob: number }
  | { kind: "spin"; seconds: number }
  | { kind: "shuttle"; x: number; y: number; seconds: number }
  | { kind: "hover" }
  | { kind: "fall" };

export interface ScenePlace {
  x: number;
  y: number;
  scale: number;
  phase: number;
}

export interface SceneBox {
  left: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ScenePose {
  opacity: number;
  left: number;
  bottom: number;
  tilt: number;
  scale: number;
  facing: number;
}

export const SCENE_HEIGHT_SHARE = 0.72;
export const SCENE_BLEED_LIMIT = 0.076;

const ENTER_SECONDS = 0.72;
const CLEAR_OF_STAGE = -4;

function share(value: number): number {
  "worklet";
  return Math.min(Math.max(value, 0), 1);
}

function enterLift(seconds: number, delay: number): number {
  "worklet";
  return (1 - share((seconds - delay) / ENTER_SECONDS)) ** 3 * -SCENE_HEIGHT_SHARE;
}

export function scenePose(
  motion: SceneMotion,
  box: SceneBox,
  place: ScenePlace,
  delay: number,
  bleed: number,
  seconds: number,
): ScenePose {
  "worklet";
  const left = box.left + place.x;
  const bottom = box.bottom + place.y;
  const offset = place.phase * 20;
  const lift = enterLift(seconds, delay);
  const pose: ScenePose = { opacity: 1, left, bottom: bottom + lift, tilt: 0, scale: place.scale, facing: 1 };
  switch (motion.kind) {
    case "still":
      return pose;
    case "cross": {
      const cycle = motion.cycle + bleed * 2;
      const driven = seconds * Math.abs(motion.speed) - place.phase * cycle;
      const travelled = driven < 0 ? CLEAR_OF_STAGE : (driven % cycle) - bleed - box.width - place.x;
      const wave = seconds * 3 + place.x * 16;
      return {
        ...pose,
        left: motion.speed < 0 ? 1 - box.width - travelled : travelled,
        bottom: bottom + Math.sin(wave) * motion.bob,
        tilt: Math.cos(wave) * motion.bob * 120,
      };
    }
    case "spin":
      return { ...pose, tilt: ((seconds / motion.seconds + place.phase) * 360) % 360 };
    case "shuttle": {
      const along = (1 - Math.cos((seconds / motion.seconds + place.phase) * Math.PI * 2)) / 2;
      return { ...pose, left: left + motion.x * along, bottom: pose.bottom + motion.y * along };
    }
    case "hover": {
      const shown = share((seconds - delay - place.phase * 4) / 0.7);
      return {
        ...pose,
        opacity: shown,
        left: left + Math.sin(seconds * 1.7 + offset) * 0.03,
        bottom: bottom - (1 - shown) * 0.08 + Math.cos(seconds * 2.3 + offset) * 0.018,
        tilt: Math.sin(seconds * 2.1 + offset) * 7,
      };
    }
    case "fall": {
      const length = 3.4 + place.scale * 1.2;
      const since = seconds - place.phase * 9;
      const round = Math.max(Math.floor(since / length), 0);
      const fallen = since < 0 ? 0 : (since % length) / length;
      return {
        opacity: share(fallen * 10) * share((1 - fallen) / 0.15),
        left:
          ((place.x + round * 0.37) % 1) - 0.04 + 0.08 * fallen * place.scale + Math.sin(fallen * 8 + offset) * 0.03,
        bottom: SCENE_HEIGHT_SHARE * (1 - fallen),
        tilt: place.phase * 700 + fallen * 260,
        scale: place.scale,
        facing: Math.cos((fallen * 400 * Math.PI) / 180),
      };
    }
  }
}

export function sceneFrame(beat: number, frameCount: number, phase: number, seconds: number): number {
  "worklet";
  return frameCount < 2 ? 0 : Math.floor(seconds * beat * 2 + phase * 7) % frameCount;
}
