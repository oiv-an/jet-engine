// Renders named model states from a JSON file: node scripts/inspect.mjs views.json
import { mkdirSync, readFileSync } from "node:fs";
import { openFilm } from "./browser.mjs";

const views = JSON.parse(readFileSync(process.argv[2], "utf8"));
mkdirSync("out/inspect", { recursive: true });
const film = await openFilm();
const gpu = await film.page.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
});
console.log("GPU:", gpu);
for (const [name, view] of Object.entries(views)) {
  const ms = await film.page.evaluate((v) => {
    const start = performance.now();
    window.film.debug(v);
    return performance.now() - start;
  }, view);
  await film.page.screenshot({ path: `out/inspect/${name}.png` });
  console.log(name, `${ms.toFixed(0)} ms`);
}
await film.close();
