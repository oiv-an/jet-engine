// Packs the production build into jet-engine.html, which opens without a server.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(`dist/${path}`, root), "utf8");
let html = read("index.html");
const inline = (pattern, wrap) => {
  const found = html.match(pattern);
  if (!found) throw new Error(`not found in dist/index.html: ${pattern}`);
  html = html.replace(found[0], () => wrap(read(found[1])));
};
inline(
  /<link[^>]*rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/,
  (css) => `<style>${css}</style>`,
);
inline(
  /<script[^>]*src="\.\/([^"]+)"[^>]*><\/script>/,
  (js) =>
    `<script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script>`,
);
writeFileSync(new URL("jet-engine.html", root), html);
console.log(`jet-engine.html: ${Math.round(html.length / 1000)} kB`);
