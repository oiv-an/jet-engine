// Text layer above the 3D view. Every figure comes from the calculation.
import { locale, tr } from "./i18n.js";

const PROMPT = ["Спроектируй", "реактивный двигатель"].map(tr);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const number = (v, digits = 0) =>
  v.toLocaleString(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

function el(parent, className, text = "", tag = "div") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = tr(text);
  parent.append(node);
  return node;
}
function show(node, opacity) {
  node.style.opacity = opacity;
  node.style.visibility = opacity > 0.002 ? "visible" : "hidden";
}

export class Overlay {
  constructor(root, data, layout, labels, scenes) {
    this.root = root;
    this.scenes = scenes;
    this.scrimTop = el(root, "scrim scrim-top");
    this.scrimBottom = el(root, "scrim scrim-bottom");
    this.buildPrompt();
    this.buildFigures(data);
    this.buildLabels(labels);
    this.buildCounters();
    const stages = Object.values(data.stages).reduce((a, b) => a + b, 1);
    this.finale = el(root, "finale");
    el(this.finale, "finale-title", "Спроектировал\nи собрал ИИ");
    el(
      this.finale,
      "finale-text",
      `${number(layout.totals.blades)} лопаток, ${stages} ступеней, всё из кода`,
    );
    el(this.finale, "note", "Демонстрация, расчёт упрощённый");
  }

  buildPrompt() {
    this.prompt = el(this.root, "prompt");
    this.lines = PROMPT.map(() => {
      const line = el(this.prompt, "prompt-line");
      return {
        text: el(line, "", "", "span"),
        caret: el(line, "caret", "", "span"),
      };
    });
    this.header = el(this.root, "header");
    el(this.header, "header-prompt", PROMPT.join(" "));
    this.step = el(this.header, "step");
    this.stepNumber = el(this.step, "step-number", "", "span");
    this.stepTitle = el(this.step, "step-title", "", "span");
  }

  buildFigures(data) {
    const { perf, target, spools, stations, stages } = data;
    const total = Object.values(stages).reduce((a, b) => a + b, 1);
    this.calc = el(this.root, "calc");
    this.figures = [
      ["Тяга", perf.thrust / 1000, 0, "кН"],
      ["Расход воздуха", perf.airflow, 0, "кг/с"],
      ["Двухконтурность", target.bypassRatio, 1, ""],
      ["Степень сжатия", target.overallPressureRatio, 0, ""],
      ["Газ перед турбиной", stations[4].T, 0, "K"],
      ["Вал вентилятора", spools.rpm1, 0, "об/мин"],
      ["Вал компрессора", spools.rpm2, 0, "об/мин"],
      ["Ступеней", total, 0, ""],
    ].map(([title, value, digits, unit]) => {
      const row = el(this.calc, "figure");
      el(row, "figure-title", title, "span");
      const text = el(row, "figure-value", "", "span");
      el(row, "figure-unit", unit, "span");
      return { row, text, value, digits };
    });
    this.calcNote = el(this.calc, "note", "Упрощённый термодинамический расчёт");
  }

  buildLabels(labels) {
    this.labels = labels.map((label) => {
      const node = el(this.root, `label label-${label.align}`);
      el(node, "label-title", label.title);
      el(node, "label-value", label.value);
      return { ...label, node };
    });
  }

  buildCounters() {
    this.blades = el(this.root, "blades");
    this.bladeCount = el(this.blades, "blades-count");
    el(this.blades, "blades-title", "лопаток на месте");
    this.gauges = el(this.root, "gauges");
    this.gaugeValues = [
      ["Вентилятор", "об/мин"],
      ["Компрессор", "об/мин"],
      ["Газ", "K"],
      ["Тяга", "кН"],
    ].map(([title, unit]) => {
      const node = el(this.gauges, "gauge");
      el(node, "gauge-title", title);
      const value = el(node, "gauge-value");
      el(node, "gauge-unit", unit);
      return value;
    });
  }

  // project: world point to [left, top] in percent of the frame
  update({ t, scene, overlay: o }, project) {
    this.updatePrompt(t, scene, o.prompt);

    show(this.calc, o.calc.opacity);
    this.figures.forEach(({ row, text, value, digits }, i) => {
      const shown = clamp01((o.calc.time - i * 0.38) / 0.55);
      show(row, clamp01(shown * 3));
      text.textContent = number(value * easeOut(shown), digits);
    });
    show(this.calcNote, clamp01((o.calc.time - 3.4) / 0.4));

    for (const label of this.labels) {
      const shown = clamp01((o.labels.draw - label.draw) * 14);
      show(label.node, shown * o.labels.opacity);
      if (shown * o.labels.opacity <= 0.002) continue;
      const [left, top] = project(label.at);
      label.node.style.left = `${left}%`;
      label.node.style.top = `${top}%`;
    }

    show(this.blades, o.blades.opacity);
    this.bladeCount.textContent = number(o.blades.count);

    const g = o.gauges;
    show(this.gauges, g.opacity);
    [g.n1, g.n2, g.temperature, g.thrust / 1000].forEach((v, i) => {
      this.gaugeValues[i].textContent = number(v);
    });

    show(this.finale, o.finale);
    show(this.scrimBottom, Math.max(o.blades.opacity, g.opacity, o.finale));
    this.finale.style.transform = `translateY(${(1 - easeOut(o.finale)) * 2}cqh)`;
  }

  updatePrompt(t, scene, { typed, dock }) {
    show(this.prompt, 1 - clamp01(dock * 1.6));
    this.prompt.style.transform = `translateY(${-dock * 12}cqh) scale(${1 - dock * 0.3})`;
    const total = PROMPT[0].length + PROMPT[1].length;
    const count = Math.round(typed * total);
    const first = Math.min(count, PROMPT[0].length);
    const second = count - first;
    this.lines[0].text.textContent = PROMPT[0].slice(0, first) || "\u200b";
    this.lines[1].text.textContent = PROMPT[1].slice(0, second) || "\u200b";
    const typing = typed > 0 && typed < 1;
    const blink = typing || (t * 1.8) % 1 < 0.55 ? 1 : 0;
    this.lines[0].caret.style.opacity = second === 0 ? blink : 0;
    this.lines[1].caret.style.opacity = second > 0 ? blink : 0;

    show(this.header, clamp01((dock - 0.4) / 0.6));
    show(this.scrimTop, clamp01((dock - 0.4) / 0.6));
    const index = this.scenes.indexOf(scene);
    const age = clamp01((t - scene.from) / 0.45);
    show(this.step, index > 0 ? age : 0);
    this.stepNumber.textContent = index;
    this.stepTitle.textContent = tr(scene.title);
    this.step.style.transform = `translateX(${(1 - easeOut(age)) * -2}cqh)`;
  }
}
