// Builds site/engine/ for sponli.com: the page, link preview and home page card images.
import { copyFileSync, mkdirSync } from "node:fs";
import { openFilm } from "./browser.mjs";

const RUNNING = {
  cut: 0.95, heat: 1, spin1: 0.4, spin2: 0.9,
  flow: { phase: 3.3, stream: 0.85, flame: 1, exhaust: 1 },
};
const SHOTS = {
  cover: { size: [1200, 630], camera: { position: [-1.0, 2.5, 6.4], target: [1.25, 0, 0], fov: 27 } },
  card: { size: [2000, 800], camera: { position: [-1.7, 2.3, 5.9], target: [0.45, 0, 0], fov: 25 } },
  "card-m": { size: [900, 1100], camera: { position: [-0.9, 1.6, 9.4], target: [1.3, -1.25, 0], fov: 32 } },
};
const DIR = "site/engine";
mkdirSync(DIR, { recursive: true });
copyFileSync("jet-engine.html", `${DIR}/index.html`);
for (const [name, { size, camera }] of Object.entries(SHOTS)) {
  const film = await openFilm({ width: size[0], height: size[1] });
  await film.page.evaluate((view) => {
    document.getElementById("frame").classList.add("wide");
    window.dispatchEvent(new Event("resize"));
    window.film.debug(view);
  }, { camera, state: RUNNING });
  await film.page.screenshot({ path: `${DIR}/${name}.jpg`, type: "jpeg", quality: 86 });
  await film.close();
}
console.log("site ready: site/engine/");
process.exit(0);
