// Contact sheet of film moments: node scripts/frames.mjs <columns> <t1> <t2> ...
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { openFilm } from "./browser.mjs";

const [columns, ...times] = process.argv.slice(2).map(Number);
rmSync("out/frames", { recursive: true, force: true });
mkdirSync("out/frames", { recursive: true });
const film = await openFilm();
for (const [i, t] of times.entries()) {
  await film.page.evaluate((v) => window.film.seek(v, { samples: 8, shutter: 1 / 90 }), t);
  const name = String(i).padStart(2, "0");
  await film.page.screenshot({ path: `out/frames/${name}.png` });
}
await film.close();
const rows = Math.ceil(times.length / columns);
const width = Math.floor(1980 / columns / 2) * 2;
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-i", "out/frames/%02d.png",
  "-vf", `scale=${width}:-2,tile=${columns}x${rows}:padding=4:color=0x444444`,
  "-frames:v", "1", "out/frames/sheet.png",
]);
console.log("frames:", times.length, "sheet: out/frames/sheet.png");
