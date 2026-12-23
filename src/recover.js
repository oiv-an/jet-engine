// What the page does when the browser takes its 3D graphics away.
// First loss: reload once with a lighter picture. After that, or when the browser
// refuses to give graphics at all: a still image and a reload button.
import { tr } from "./i18n.js";

const KEY = "engine-context-losses";

export function contextLosses() {
  try {
    return Number(sessionStorage.getItem(KEY)) || 0;
  } catch {
    return 1; // no storage: never reload automatically, it could loop
  }
}

export function showFallback() {
  if (document.querySelector(".fallback")) return;
  const box = document.createElement("div");
  box.className = "fallback";
  box.style.backgroundImage = "url(cover.jpg)";
  const text = document.createElement("p");
  text.textContent = tr("Браузер отключил 3D-графику на этой странице");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = tr("Перезагрузить");
  button.addEventListener("click", () => location.reload());
  box.append(text, button);
  document.body.append(box);
}

export function recoverFrom(canvas) {
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    canvas.style.visibility = "hidden"; // never show the dead canvas
    if (contextLosses() === 0) {
      try {
        sessionStorage.setItem(KEY, "1");
        setTimeout(() => location.reload(), 500);
        return;
      } catch {}
    }
    showFallback();
  });
}
