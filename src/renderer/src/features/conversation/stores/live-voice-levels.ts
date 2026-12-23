import { SPEECH_LEVEL_COUNT } from "../../speech/speech-playback";

export const LEVEL_INTERVAL_MS = 80;
const LEVEL_FLOOR_DB = -60;
const LEVEL_RANGE_DB = 50;

export type LiveStep = "starting" | "listening" | "thinking" | "speaking";

export interface LiveState {
  step: LiveStep;
  muted: boolean;
  error: string | null;
  levels: number[];
}

export function quietLevels(): number[] {
  return new Array(SPEECH_LEVEL_COUNT).fill(0);
}

export function loudness(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  const db = rms > 0 ? 20 * Math.log10(rms) : Number.NEGATIVE_INFINITY;
  return Math.min(1, Math.max(0, (db - LEVEL_FLOOR_DB) / LEVEL_RANGE_DB));
}
