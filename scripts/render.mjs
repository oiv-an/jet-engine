// Renders the film in resumable segments and joins them into out/video/master.mp4.
// node scripts/render.mjs [--fresh] [--from 0] [--to 48] [--workers 3] [--budget 230]
// Run it again until it reports that the master is ready; finished segments are kept.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DURATION } from "../src/timeline.js";
import { openFilm } from "./browser.mjs";

const { values } = parseArgs({
  options: {
    fresh: { type: "boolean", default: false },
    from: { type: "string", default: "0" },
    to: { type: "string", default: String(DURATION) },
    workers: { type: "string", default: "3" },
    budget: { type: "string", default: "230" },
  },
});
const FPS = 60;
const SEGMENT = 2;
const BLUR = { samples: 8, shutter: 1 / 90 };
const DIR = "out/video";
const COLOR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];

if (values.fresh) rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
const file = (i) => `seg-${String(i).padStart(3, "0")}.mp4`;
const ready = (i) => existsSync(`${DIR}/${file(i)}`);
const started = performance.now();
const elapsed = () => (performance.now() - started) / 1000;

async function renderSegment(page, i) {
  const temp = `${DIR}/part-${i}.mp4`;
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-",
      "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-c:v", "libx264", "-preset", "fast", "-crf", "10", ...COLOR, temp,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const closed = once(ffmpeg, "close");
  const first = i * SEGMENT * FPS;
  const last = Math.min(first + SEGMENT * FPS, Math.round(DURATION * FPS));
  for (let f = first; f < last; f++) {
    await page.evaluate((t, blur) => window.film.seek(t, blur), f / FPS, BLUR);
    const png = await page.screenshot({ type: "png", optimizeForSpeed: true });
    if (!ffmpeg.stdin.write(png)) await once(ffmpeg.stdin, "drain");
  }
  ffmpeg.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg failed on segment ${i}`);
  renameSync(temp, `${DIR}/${file(i)}`);
  return last - first;
}

const queue = [];
for (let i = Math.floor(values.from / SEGMENT); i < Math.ceil(values.to / SEGMENT); i++)
  if (!ready(i)) queue.push(i);
let frames = 0;
const workers = Math.min(Number(values.workers), queue.length);
await Promise.all(
  Array.from({ length: workers }, async () => {
    const film = await openFilm();
    try {
      while (queue.length && elapsed() < Number(values.budget)) {
        // Not "frames += await": parallel workers would overwrite each other
        const done = await renderSegment(film.page, queue.shift());
        frames += done;
      }
    } finally {
      await film.close();
    }
  }),
);
const seconds = elapsed();
console.log(`${frames} frames in ${seconds.toFixed(1)} s, ${(frames / seconds).toFixed(1)} fps`);

const all = Array.from({ length: Math.ceil(DURATION / SEGMENT) }, (_, i) => i);
const missing = all.filter((i) => !ready(i));
if (missing.length) {
  console.log(`segments left: ${missing.length} of ${all.length}`);
} else {
  writeFileSync(`${DIR}/list.txt`, all.map((i) => `file ${file(i)}\n`).join(""));
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-f", "concat", "-i", `${DIR}/list.txt`,
    "-c", "copy", `${DIR}/master.mp4`,
  ]);
  console.log("master ready: out/video/master.mp4");
}
// Once the process stayed alive after this point; everything is on disk by now
process.exit(0);
