import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { haptics } from "./haptics";

const PULL_STEPS = 12;
const DISARM_AT = 0.8;

function pullHaptic(step: number) {
  if (step >= PULL_STEPS) void haptics.impact("heavy");
  else if (step > 0) void haptics.selection();
  else void haptics.impact("soft");
}

export function updatePull(progress: SharedValue<number>, armed: SharedValue<boolean>, fraction: number) {
  "worklet";
  const next = Math.min(1, Math.max(0, fraction));
  const previousStep = Math.floor(progress.get() * PULL_STEPS);
  const step = Math.floor(next * PULL_STEPS);
  const wasArmed = armed.get();
  const nowArmed = next >= 1 || (wasArmed && next >= DISARM_AT);
  progress.set(next);
  armed.set(nowArmed);
  if (nowArmed && !wasArmed) scheduleOnRN(pullHaptic, PULL_STEPS);
  else if (wasArmed && !nowArmed) scheduleOnRN(pullHaptic, 0);
  else if (step > previousStep && step < PULL_STEPS) scheduleOnRN(pullHaptic, step);
  return nowArmed;
}
