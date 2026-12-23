// Voices the narration and fits it to the film: node scripts/voice.mjs <callum|brian>
// Clips are cached by text, so only changed lines are generated again.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { DURATION } from "../src/timeline.js";
import { LINES, TONE, VOICES } from "./narration.mjs";
import { speak } from "./tts.mjs";

const name = process.argv[2] ?? "callum";
const dir = `out/voice/${name}`;
const MAX_TEMPO = 1.05;
mkdirSync(dir, { recursive: true });
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
const seconds = (file) =>
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]));
const TRIM = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03";

const clips = await Promise.all(
  LINES.map(async ({ at, until, text }) => {
    const hash = createHash("sha1").update(TONE + text).digest("hex").slice(0, 10);
    const raw = `${dir}/${hash}.mp3`;
    if (!existsSync(raw)) await speak(`${TONE} ${text}`, VOICES[name], raw);
    const wav = `${dir}/${hash}.wav`;
    ffmpeg("-i", raw, "-af", `${TRIM},areverse,${TRIM},areverse`, "-ar", "48000", "-ac", "1", wav);
    const length = seconds(wav);
    const tempo = Math.min(MAX_TEMPO, Math.max(1, length / (until - at)));
    return { at, until, text, wav, length, tempo, end: at + length / tempo };
  }),
);
console.table(
  clips.map((c, i) => ({
    at: c.at,
    slot: +(c.until - c.at).toFixed(1),
    length: +c.length.toFixed(2),
    tempo: +c.tempo.toFixed(3),
    end: +c.end.toFixed(2),
    gapAfter: +((clips[i + 1]?.at ?? DURATION) - c.end).toFixed(2),
    text: c.text.slice(0, 34),
  })),
);
const late = clips.filter((c) => c.end > c.until + 0.15);
if (late.length) console.log("TOO LONG:", late.map((c) => c.text.slice(0, 30)).join(" | "));

const chains = clips.map(
  (c, i) => `[${i}]atempo=${c.tempo.toFixed(4)},adelay=${Math.round(c.at * 1000)}[c${i}]`,
);
const mix = clips.map((_, i) => `[c${i}]`).join("");
// A little weight at the bottom and gentle compression, then broadcast loudness
const finish =
  "highpass=f=50,equalizer=f=115:t=q:w=1:g=2.5,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140," +
  "loudnorm=I=-15:TP=-1.5:LRA=9";
ffmpeg(
  ...clips.flatMap((c) => ["-i", c.wav]),
  "-filter_complex",
  `${chains.join(";")};${mix}amix=inputs=${clips.length}:normalize=0,${finish},aresample=48000,apad=whole_dur=${DURATION},atrim=0:${DURATION}[out]`,
  "-map", "[out]", "-ar", "48000", "-ac", "2", `${dir}/track.wav`,
);
console.log(`track: ${dir}/track.wav, ${seconds(`${dir}/track.wav`)} s`);
process.exit(late.length ? 2 : 0);
