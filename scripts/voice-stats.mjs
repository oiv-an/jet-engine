// Measures a voice recording: median pitch (depth) and harmonics-to-noise (huskiness).
import { execFileSync } from "node:child_process";

const RATE = 16000;
export function voiceStats(file) {
  const raw = execFileSync(
    "ffmpeg",
    ["-loglevel", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"],
    { maxBuffer: 1 << 28 },
  );
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const size = 800;
  const pitches = [];
  const ratios = [];
  for (let start = 0; start + size * 2 < x.length; start += 320) {
    let energy = 0;
    for (let i = 0; i < size; i++) energy += x[start + i] ** 2;
    if (energy / size < 1e-4) continue;
    const score = [];
    for (let lag = 50; lag <= 290; lag++) {
      let dot = 0;
      let other = 0;
      for (let i = 0; i < size; i++) {
        dot += x[start + i] * x[start + i + lag];
        other += x[start + i + lag] ** 2;
      }
      score.push(dot / Math.sqrt(energy * other + 1e-12));
    }
    const best = Math.max(...score);
    if (best < 0.6) continue;
    // The first peak close to the best one avoids octave errors
    const k = score.findIndex((v, i) => v > best * 0.93 && v >= (score[i - 1] ?? -1) && v >= (score[i + 1] ?? -1));
    if (k < 0) continue;
    pitches.push(RATE / (k + 50));
    ratios.push(10 * Math.log10(Math.min(best, 0.9999) / (1 - Math.min(best, 0.9999))));
  }
  const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
  return {
    seconds: +(x.length / RATE).toFixed(2),
    pitchHz: Math.round(median(pitches)),
    harmonicsDb: +median(ratios).toFixed(1),
  };
}
