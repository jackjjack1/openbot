const SAMPLE_RATE = 44_100;
const DURATION_SECONDS = 0.22;
const SWEEP_SECONDS = 0.18;
const ATTACK_SECONDS = 0.008;
const START_FREQUENCY = 420;
const END_FREQUENCY = 160;
const SILENT_GAIN = 0.0001;
const PEAK_GAIN = 0.16;
const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

let toneUrl: string | undefined;

export async function playCompletionTone(): Promise<void> {
  toneUrl ??= URL.createObjectURL(new Blob([completionToneWav()], { type: "audio/wav" }));
  await new Audio(toneUrl).play();
}

function exponentialRamp(from: number, to: number, progress: number): number {
  return from * (to / from) ** Math.min(1, Math.max(0, progress));
}

function gainAt(seconds: number): number {
  if (seconds < ATTACK_SECONDS) return exponentialRamp(SILENT_GAIN, PEAK_GAIN, seconds / ATTACK_SECONDS);
  return exponentialRamp(PEAK_GAIN, SILENT_GAIN, (seconds - ATTACK_SECONDS) / (DURATION_SECONDS - ATTACK_SECONDS));
}

function completionToneWav(): ArrayBuffer {
  const samples = Math.round(SAMPLE_RATE * DURATION_SECONDS);
  const dataBytes = samples * BYTES_PER_SAMPLE;
  const wav = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(wav);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true);
  writeText(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  let phase = 0;
  for (let index = 0; index < samples; index += 1) {
    const seconds = index / SAMPLE_RATE;
    view.setInt16(
      WAV_HEADER_BYTES + index * BYTES_PER_SAMPLE,
      Math.round(Math.sin(phase) * gainAt(seconds) * 0x7fff),
      true,
    );
    phase += (2 * Math.PI * exponentialRamp(START_FREQUENCY, END_FREQUENCY, seconds / SWEEP_SECONDS)) / SAMPLE_RATE;
  }
  return wav;
}
