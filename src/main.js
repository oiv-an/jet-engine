import { Blueprint } from "./blueprint.js";
import { designEngine } from "./cycle.js";
import { CUT_CENTER, Engine3D } from "./engine3d.js";
import { Explorer } from "./explore.js";
import { Flow } from "./flow.js";
import { polar } from "./geometry.js";
import { lang, tr } from "./i18n.js";
import { layoutEngine } from "./layout.js";
import { Overlay } from "./overlay.js";
import { contextLosses, recoverFrom, showFallback } from "./recover.js";
import { Stage } from "./stage.js";
import { createTimeline } from "./timeline.js";

const rendering = new URLSearchParams(location.search).has("render");
document.documentElement.lang = lang;
document.title = tr("Реактивный двигатель из одной фразы");

const data = designEngine();
const layout = layoutEngine(data);
const timeline = createTimeline(data, layout);
const view = document.getElementById("view");
let stage;
try {
  stage = new Stage(view, rendering);
} catch (error) {
  showFallback();
  throw error;
}
if (!rendering) recoverFrom(view);
const engine = new Engine3D(layout);
const flow = new Flow(data, layout, CUT_CENTER);
const blueprint = new Blueprint(data, layout, engine);
stage.scene.add(engine.root, flow.group, blueprint.group);
const overlay = new Overlay(
  document.getElementById("overlay"),
  data,
  layout,
  blueprint.labels,
  timeline.scenes,
);

const burner = (layout.combustor.start + layout.combustor.end) / 2;
stage.fire.position.set(...polar(burner, 0.3, CUT_CENTER));

const frame = document.getElementById("frame");
// Big screens get at most this many pixels, about 2560 x 1440
const MAX_PIXELS = 3.7e6;
// Lowered on devices that cannot keep up and after a lost graphics context
let quality = contextLosses() > 0 ? 0.6 : 1;
const pixelRatio = () => {
  const area = frame.clientWidth * frame.clientHeight;
  return Math.min(2, devicePixelRatio, Math.sqrt(MAX_PIXELS / area)) * quality;
};
const fit = () =>
  stage.resize(
    frame.clientWidth,
    frame.clientHeight,
    rendering ? 1 : pixelRatio(),
  );
addEventListener("resize", fit);
fit();

function pose(state) {
  engine.update(state.engine);
  flow.update(state.flow);
  blueprint.update(state.blueprint);
  stage.fire.intensity = state.fire;
  stage.look(state.camera);
}

// samples > 1 averages moments across the open shutter (seconds): motion blur
function seek(t, { samples = 1, shutter = 0 } = {}) {
  for (let i = 0; i < samples; i++) {
    pose(timeline.at(t + ((i + 0.5) / samples - 0.5) * shutter));
    stage.render(i, samples);
  }
  const state = timeline.at(t);
  stage.look(state.camera);
  overlay.root.hidden = false;
  overlay.update(state, (point) => stage.project(point));
}

// Renders an arbitrary state, used to inspect the model itself
function debug({ camera, state = {}, only }) {
  const value = (v) => (typeof v === "number" ? () => v : undefined);
  const listed = (list, id) => list.some((k) => id.startsWith(k));
  engine.update({
    ...state,
    cut: value(state.cut),
    fly: value(state.fly),
    reveal:
      value(state.reveal) ??
      (only
        ? (id) => (listed(only, id) ? 1 : 0)
        : (id) => (listed(state.hide ?? [], id) ? 0 : 1)),
  });
  const air = state.flow ?? {};
  flow.update({ ...air, cut: state.cut ?? 0 });
  blueprint.update(state.blueprint ?? {});
  stage.fire.intensity = (air.flame ?? 0) * 0.8;
  stage.look(camera);
  stage.render();
  overlay.root.hidden = true;
}

window.film = { duration: timeline.duration, seek, debug };
seek(0);
window.filmReady = true;

// The page plays the film; any control or a drag switches to the free view
function startPage() {
  const explorer = new Explorer({ stage, engine, flow, blueprint, data });
  const canvas = stage.renderer.domElement;
  let exploring = false;
  let start = performance.now();
  let last = start;

  const setMode = (free) => {
    if (!free) start = performance.now();
    if (free === exploring) return;
    exploring = free;
    if (!free) explorer.leave();
    frame.classList.toggle("wide", free);
    fit();
    overlay.root.hidden = free;
    if (free) explorer.enter();
  };

  const bar = document.createElement("nav");
  bar.className = "bar";
  const titles = { film: "Ролик", explode: "Разобрать", cut: "Разрез", run: "Запуск" };
  const buttons = Object.entries(titles).map(([id, title]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = id;
    button.textContent = tr(title);
    button.addEventListener("click", () => {
      setMode(id !== "film");
      if (id !== "film") explorer.toggle(id);
      showState();
    });
    bar.append(button);
    return button;
  });
  const showState = () => {
    for (const b of buttons) {
      const { id } = b.dataset;
      const on = id === "film" ? !exploring : exploring && explorer.targets[id] === 1;
      b.setAttribute("aria-pressed", String(on));
    }
  };
  const credit = document.createElement("div");
  credit.className = "credit";
  const links = {
    "ivol.pro": "https://ivol.pro",
    "Telegram-канал": "https://t.me/olyanskiy_tech",
    "все проекты": "https://sponli.com/",
  };
  for (const [title, href] of Object.entries(links)) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = tr(title);
    if (!href.includes("sponli.com")) Object.assign(link, { target: "_blank", rel: "noopener" });
    credit.append(link);
  }
  document.body.append(bar, credit);
  showState();

  canvas.addEventListener("pointerdown", (event) => {
    if (exploring) return;
    setMode(true);
    showState();
    // The orbit controls exist only now: hand them the press that started it
    canvas.dispatchEvent(new PointerEvent("pointerdown", event));
  });

  // Below 25 fps for most of 60 frames: render fewer pixels
  let counted = 0;
  let slow = 0;
  const watchSpeed = (ms) => {
    if (ms > 250) return; // the tab was hidden
    counted++;
    if (ms > 40) slow++;
    if (counted < 60) return;
    if (slow > 40 && quality > 0.4) {
      quality *= 0.75;
      fit();
    }
    counted = 0;
    slow = 0;
  };

  const play = (now) => {
    // About 60 frames per second: a 120 Hz screen would double the GPU load
    if (now - last < 12) {
      requestAnimationFrame(play);
      return;
    }
    watchSpeed(now - last);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (exploring) explorer.frame(dt);
    else seek(((now - start) / 1000) % timeline.duration);
    requestAnimationFrame(play);
  };
  requestAnimationFrame(play);
}
if (!rendering) startPage();
