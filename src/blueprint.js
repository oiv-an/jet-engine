// Technical drawing of the engine in the plane z = 0 of the model space.
// Lines come from the section profiles of the 3D parts, so both always match.
import * as THREE from "three";
import { smooth } from "./geometry.js";
import { PALETTE } from "./materials.js";

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const comma = (v, digits) => v.toFixed(digits).replace(".", ",");
const closed = (points) => [...points, points[0]];

// Drawing order: progress window and line weight for every part
const PLAN = {
  nacelle: { from: 0.05, to: 0.4, weight: 1.5 },
  cowl: { from: 0.12, to: 0.5, weight: 1.2 },
  nozzle: { from: 0.12, to: 0.55, weight: 1.2 },
  fanCase: { from: 0.18, to: 0.4, weight: 0.8 },
  frame: { from: 0.25, to: 0.6, weight: 1 },
  casings: { from: 0.25, to: 0.65, weight: 1 },
  combustor: { from: 0.3, to: 0.75, weight: 1.2 },
  rows: { from: 0.28, to: 0.82, weight: 0.8 },
};

const LINE_VERTEX = /* glsl */ `
attribute vec3 aTangent;
attribute float aSide;
attribute vec2 aDraw;  // progress at which the point is drawn, distance
attribute vec3 aStyle; // half width in px at 1920 px height, dash period, tone
varying float vSide;
varying vec2 vDraw;
varying vec3 vStyle;
void main() {
  vSide = aSide;
  vDraw = aDraw;
  vStyle = aStyle;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 along = (modelViewMatrix * vec4(aTangent, 0.0)).xyz;
  float pixel = 2.0 * -mv.z / (projectionMatrix[1][1] * 1920.0);
  mv.xyz += normalize(cross(along, mv.xyz)) * aSide * aStyle.x * pixel;
  gl_Position = projectionMatrix * mv;
}
`;
const LINE_FRAGMENT = /* glsl */ `
uniform float uDraw;
uniform float uOpacity;
uniform vec3 uColor;
varying float vSide;
varying vec2 vDraw;
varying vec3 vStyle;
void main() {
  float age = uDraw - vDraw.x;
  if (age < 0.0) discard;
  if (vStyle.y > 0.0 && fract(vDraw.y / vStyle.y) > 0.68) discard;
  float head = exp(-age * 45.0);
  vec3 color = mix(uColor, vec3(0.85, 0.97, 1.0), head) * (1.0 + 2.5 * head);
  float a = mix(0.85, 0.4, vStyle.z) * (1.0 - 0.35 * vSide * vSide);
  gl_FragColor = vec4(color, max(a, head) * uOpacity);
}
`;
const GRID_VERTEX = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const GRID_FRAGMENT = /* glsl */ `
uniform float uGrid;
uniform vec3 uColor;
varying vec2 vPos;
float lines(vec2 p, float period) {
  vec2 q = p / period;
  vec2 d = abs(fract(q - 0.5) - 0.5) / fwidth(q);
  return 1.0 - min(min(d.x, d.y), 1.0);
}
void main() {
  float r = length(vPos);
  float reach = uGrid * 6.0;
  float shown = 1.0 - smoothstep(reach - 1.2, reach, r);
  float front = shown * smoothstep(reach - 1.6, reach - 0.6, r) * (1.0 - uGrid);
  float a = lines(vPos, 0.1) * 0.05 + lines(vPos, 0.5) * 0.11;
  a *= shown * exp(-r * r * 0.09) * (1.0 + 5.0 * front);
  gl_FragColor = vec4(uColor, a);
}
`;

export class Blueprint {
  constructor(engine, layout, model) {
    this.layout = layout;
    this.group = new THREE.Group();
    this.labels = [];
    this.buffers = { position: [], tangent: [], side: [], draw: [], style: [] };
    this.index = [];
    this.drawSections(model);
    this.drawRows(model);
    this.drawAxisParts();
    this.drawDimensions();
    this.drawCallouts(engine);
    this.finishLines();
    this.buildGrid();
    this.update({});
  }

  // Position along the engine, 0 at the intake lip and 1 at the plug tip
  along(px) {
    const { inletLip, plugEnd } = this.layout.x;
    return clamp01((px - inletLip) / (plugEnd - inletLip));
  }

  // Polyline through [x, r] points, drawn between two progress values
  line(points, options) {
    const { from, to, weight = 1, dash = 0, tone = 0, mirror = true } = options;
    const lengths = [0];
    for (let i = 1; i < points.length; i++) {
      const [ax, ar] = points[i - 1];
      const [bx, br] = points[i];
      lengths.push(lengths[i - 1] + Math.hypot(bx - ax, br - ar));
    }
    const total = lengths.at(-1) || 1;
    const b = this.buffers;
    for (const sign of mirror ? [1, -1] : [1]) {
      for (let i = 1; i < points.length; i++) {
        const length = lengths[i] - lengths[i - 1];
        if (length < 1e-7) continue;
        const base = b.position.length / 3;
        const tx = (points[i][0] - points[i - 1][0]) / length;
        const tr = ((points[i][1] - points[i - 1][1]) / length) * sign;
        for (const k of [i - 1, i]) {
          for (const side of [-1, 1]) {
            b.position.push(points[k][0], points[k][1] * sign, 0);
            b.tangent.push(tx, tr, 0);
            b.side.push(side);
            b.draw.push(lerp(from, to, lengths[k] / total), lengths[k]);
            b.style.push(weight, dash, tone);
          }
        }
        this.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
  }

  // Closed profile, timed by its place along the engine
  profile(points, plan, tone = 0) {
    const xs = points.map(([px]) => px);
    const span = plan.to - plan.from;
    const from = plan.from + span * this.along(Math.min(...xs));
    const to = plan.from + span * this.along(Math.max(...xs)) + 0.04;
    this.line(closed(points), { from, to, weight: plan.weight, tone });
  }

  drawSections(model) {
    for (const { id, profile } of model.sections)
      this.profile(profile, PLAN[id]);
  }

  drawRows(model) {
    const plan = PLAN.rows;
    for (const blades of model.rows) {
      const { row } = blades;
      const from = lerp(plan.from, plan.to, this.along(row.x));
      const style = { from, to: from + 0.05, weight: plan.weight };
      this.line(closed(this.bladeOutline(row)), style);
      if (row.kind === "rotor") {
        const w = row.chord / 2;
        // A diagonal marks rotating rows
        if (row.module !== "fan")
          this.line(
            [
              [row.x - w, row.hub],
              [row.x + w, row.tip],
            ],
            { ...style, weight: 0.6, tone: 0.6 },
          );
      }
      for (const profile of blades.sections)
        this.profile(
          profile.map(([px, r]) => [px + row.x, r]),
          { ...plan, weight: 0.7 },
          0.5,
        );
    }
  }

  // Side view of a blade; the fan uses the taper and sweep of its 3D blade
  bladeOutline(row) {
    if (row.module !== "fan") {
      const w = row.chord / 2;
      return [
        [row.x - w, row.hub],
        [row.x - w, row.tip],
        [row.x + w, row.tip],
        [row.x + w, row.hub],
      ];
    }
    const edge = (side) =>
      Array.from({ length: 17 }, (_, i) => {
        const t = i / 16;
        const half = (row.chord * (1 - 0.3 * t * t)) / 2;
        const shift = 0.055 * (Math.sin(t * Math.PI * 1.15) - 0.9 * t * t);
        return [row.x + shift + side * half, lerp(row.hub, row.tip, t)];
      });
    return [...edge(-1), ...edge(1).reverse()];
  }

  drawAxisParts() {
    const { x, shafts, contours } = this.layout;
    this.line(
      [
        [x.inletLip - 0.35, 0],
        [x.plugEnd + 0.3, 0],
      ],
      { from: 0, to: 0.14, weight: 0.8, dash: 0.09, tone: 0.5, mirror: false },
    );
    for (const s of [shafts.low, shafts.high])
      this.line(
        [
          [s.from, s.radius],
          [s.to, s.radius],
        ],
        { from: 0.22, to: 0.42, weight: 0.9 },
      );
    const spinner = smooth(contours.spinner, 40);
    this.line(spinner, { from: 0.08, to: 0.2, weight: 1.3 });
    const plug = smooth(contours.plug, 40);
    this.line(plug, { from: 0.46, to: 0.58, weight: 1.3 });
  }

  // Dimension line with arrow heads and extension lines, in [x, y] points
  dimension(a, b, extendA, extendB, from) {
    const style = { weight: 0.8, tone: 0.2, mirror: false };
    this.line([a, b], { ...style, from, to: from + 0.08 });
    this.line([extendA, a], { ...style, tone: 0.8, from, to: from + 0.04 });
    this.line([extendB, b], { ...style, tone: 0.8, from, to: from + 0.04 });
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / length;
    const uy = (b[1] - a[1]) / length;
    for (const [p, dir] of [
      [a, 1],
      [b, -1],
    ]) {
      const wing = (side) => [
        p[0] + (ux * 0.055 - uy * 0.018 * side) * dir,
        p[1] + (uy * 0.055 + ux * 0.018 * side) * dir,
      ];
      const start = dir > 0 ? from : from + 0.07;
      this.line([wing(1), p, wing(-1)], {
        ...style,
        from: start,
        to: start + 0.02,
      });
    }
  }

  drawDimensions() {
    const { x, fanDiameter, length } = this.layout;
    const tip = fanDiameter / 2;
    const top = x.inletLip - 0.2;
    this.dimension([top, -tip], [top, tip], [0, -tip], [0, tip], 0.78);
    this.labels.push({
      id: "diameter",
      title: "Вентилятор",
      value: `Ø ${comma(fanDiameter, 2)} м`,
      at: [top - 0.05, 0, 0],
      align: "center",
      draw: 0.84,
    });
    const side = -1.14;
    this.dimension(
      [x.spinnerTip, side],
      [x.plugEnd, side],
      [x.spinnerTip, 0],
      [x.plugEnd, 0],
      0.82,
    );
    this.labels.push({
      id: "length",
      title: "Длина",
      value: `${comma(length, 2)} м`,
      at: [2.4, side + 0.05, 0],
      align: "left",
      draw: 0.88,
    });
  }

  // Leaders to the free space beside the core, right of the vertical engine
  drawCallouts(engine) {
    const { x, combustor: c } = this.layout;
    const { stages, stations, perf } = engine;
    const edge = 0.7;
    const items = [
      {
        id: "compressor",
        title: "Компрессор",
        value: `ступеней: ${stages.booster + stages.hpc}`,
        from: [x.hpcEnd - 0.2, 0.24],
        to: [x.fanNozzle + 0.14, edge],
      },
      {
        id: "combustor",
        title: "Камера сгорания",
        value: `${Math.round(stations[4].T)} K`,
        from: [(c.start + c.end) / 2, 0.3],
        to: [c.end + 0.02, edge],
      },
      {
        id: "turbine",
        title: "Турбина",
        value: `ступеней: ${stages.hpt + stages.lpt}`,
        from: [(x.lptStart + x.lptEnd) / 2, 0.4],
        to: [x.lptStart + 0.18, edge],
      },
      {
        id: "nozzle",
        title: "Сопло",
        value: `${Math.round(perf.hotJet)} м/с`,
        from: [x.nozzleEnd - 0.06, 0.38],
        to: [x.nozzleEnd - 0.18, edge],
      },
    ];
    items.forEach(({ from: a, to: b, ...label }, i) => {
      const from = 0.8 + i * 0.035;
      const style = { from, to: from + 0.05, tone: 0.1, mirror: false };
      this.line([a, [b[0], b[1] - 0.08], b], { ...style, weight: 0.9 });
      const dot = Array.from({ length: 13 }, (_, k) => {
        const phi = (k / 12) * Math.PI * 2;
        return [a[0] + 0.014 * Math.cos(phi), a[1] + 0.014 * Math.sin(phi)];
      });
      this.line(dot, { ...style, to: from + 0.02, weight: 1.4 });
      this.labels.push({
        ...label,
        at: [b[0], b[1] + 0.03, 0],
        align: "left",
        draw: from + 0.05,
      });
    });
  }

  finishLines() {
    const g = new THREE.BufferGeometry();
    const attribute = (name, values, size) =>
      g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    attribute("position", this.buffers.position, 3);
    attribute("aTangent", this.buffers.tangent, 3);
    attribute("aSide", this.buffers.side, 1);
    attribute("aDraw", this.buffers.draw, 2);
    attribute("aStyle", this.buffers.style, 3);
    g.setIndex(this.index);
    this.buffers = null;
    this.index = null;
    this.lineMaterial = new THREE.ShaderMaterial({
      vertexShader: LINE_VERTEX,
      fragmentShader: LINE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uDraw: { value: 0 },
        uOpacity: { value: 1 },
        uColor: { value: new THREE.Color(PALETTE.line) },
      },
    });
    this.lines = new THREE.Mesh(g, this.lineMaterial);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
  }

  buildGrid() {
    this.gridMaterial = new THREE.ShaderMaterial({
      vertexShader: GRID_VERTEX,
      fragmentShader: GRID_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uGrid: { value: 0 },
        uColor: { value: new THREE.Color(PALETTE.line) },
      },
    });
    this.grid = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      this.gridMaterial,
    );
    // Behind the widest part of the nacelle, centred on the engine
    this.grid.position.set(1.35, 0, -1.3);
    this.grid.renderOrder = -1;
    this.group.add(this.grid);
  }

  // draw: drawing progress 0..1, opacity: line brightness, grid: grid spread
  update({ draw = 0, opacity = 1, grid = 0 }) {
    this.lines.visible = draw > 0 && opacity > 0.001;
    // The margin lets the glowing pen tip fade out after the last line
    this.lineMaterial.uniforms.uDraw.value = draw * 1.1;
    this.lineMaterial.uniforms.uOpacity.value = opacity;
    this.grid.visible = grid > 0.001;
    this.gridMaterial.uniforms.uGrid.value = grid;
  }
}
