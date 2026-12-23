// Airflow streamlines, combustor flame and exhaust glow.
// Everything is a pure function of the values passed to update().
import * as THREE from "three";
import { polar, revolve, smooth } from "./geometry.js";

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE = /* glsl */ `
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  return 0.55 * noise(p) + 0.3 * noise(p * 2.1 + 7.0) + 0.15 * noise(p * 4.3 + 19.0);
}
`;

const STREAM_VERTEX = /* glsl */ `
attribute vec3 aTangent;
attribute float aSide;
attribute vec4 aData; // distance, seed, heat, end fade
uniform float uWidth;
varying float vSide;
varying vec4 vData;
void main() {
  vSide = aSide;
  vData = aData;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 along = (modelViewMatrix * vec4(aTangent, 0.0)).xyz;
  mv.xyz += normalize(cross(along, mv.xyz)) * aSide * uWidth;
  gl_Position = projectionMatrix * mv;
}
`;
const STREAM_FRAGMENT = /* glsl */ `
uniform float uPhase;
uniform float uPeriod;
uniform float uOpacity;
varying float vSide;
varying vec4 vData;
vec3 ramp(float h) {
  vec3 c = mix(vec3(0.12, 0.45, 1.0), vec3(0.55, 0.85, 1.0), smoothstep(0.0, 0.2, h));
  c = mix(c, vec3(1.0, 0.55, 0.22), smoothstep(0.2, 0.42, h));
  c = mix(c, vec3(1.0, 0.36, 0.08), smoothstep(0.42, 0.7, h));
  return mix(c, vec3(1.0, 0.72, 0.35), smoothstep(0.7, 1.0, h));
}
void main() {
  float d = fract((vData.x - uPhase) / uPeriod + vData.y);
  float comet = smoothstep(0.3, 0.96, d) * (1.0 - smoothstep(0.96, 1.0, d));
  float body = 1.0 - vSide * vSide;
  float a = (comet + 0.03) * body * vData.w * uOpacity * mix(0.6, 0.38, smoothstep(0.1, 0.5, vData.z));
  if (a < 0.002) discard;
  gl_FragColor = vec4(ramp(vData.z) * (0.85 + 0.25 * vData.z), a);
}
`;

const FIRE_VERTEX = /* glsl */ `
attribute float aLayer;
varying vec3 vPos;
varying float vLayer;
void main() {
  vPos = position;
  vLayer = aLayer;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FIRE_HEAD = /* glsl */ `
uniform float uPhase;
uniform float uPower;
uniform float uIgnite;
uniform float uCut;
uniform float uCutCenter;
uniform float uInjectors;
uniform vec2 uSpan;
varying vec3 vPos;
varying float vLayer;
${NOISE}
`;
const FLAME_FRAGMENT = /* glsl */ `
${FIRE_HEAD}
void main() {
  float u = (vPos.x - uSpan.x) / (uSpan.y - uSpan.x);
  float phi = atan(vPos.z, vPos.y);
  float away = abs(mod(phi - uCutCenter + 3.14159265, 6.2831853) - 3.14159265);

  // Light-round: the fire starts at the igniter and runs around the annulus
  float lit = 1.0 - smoothstep(uIgnite * 3.5 - 0.35, uIgnite * 3.5, away);

  // Separate jets at the injectors that merge into one ring downstream
  float jet = pow(max(0.0, 0.5 + 0.5 * cos(uInjectors * phi - 3.14159265)), 1.6);
  float spread = mix(jet, 1.0, smoothstep(0.12, 0.65, u));
  float n = fbm(vec3(vPos.x * 16.0 - uPhase * 5.0, vPos.yz * 16.0));
  float body = smoothstep(0.3, 0.72, n + 0.22 * (1.0 - u) * jet);
  float ends = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.7, 1.0, u));
  float radial = 1.0 - pow(abs(vLayer * 2.0 - 1.0), 2.0);
  float density = spread * body * ends * radial * lit;
  if (away < uCut) density *= 0.6; // keeps the shaft visible in the opening

  vec3 color = mix(vec3(1.0, 0.2, 0.02), vec3(1.0, 0.55, 0.16), density);
  color = mix(vec3(0.2, 0.42, 1.0), color, smoothstep(0.02, 0.24, u));
  gl_FragColor = vec4(color, density * uPower * 0.32);
}
`;
const EXHAUST_FRAGMENT = /* glsl */ `
${FIRE_HEAD}
void main() {
  float u = (vPos.x - uSpan.x) / (uSpan.y - uSpan.x);
  float n = fbm(vec3(vPos.x * 3.0 - uPhase * 3.0, vPos.yz * 9.0));
  float body = smoothstep(0.2, 0.85, n);
  float fade = smoothstep(0.0, 0.08, u) * exp(-u * 3.4) * (1.0 - smoothstep(0.8, 1.0, u));
  vec3 color = mix(vec3(1.0, 0.45, 0.14), vec3(0.35, 0.4, 0.9), smoothstep(0.0, 0.5, u));
  gl_FragColor = vec4(color, body * fade * uPower * (1.0 - 0.6 * vLayer) * 0.2);
}
`;

const glowing = (options) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    ...options,
  });

export class Flow {
  constructor(engine, layout, cutCenter) {
    this.layout = layout;
    this.group = new THREE.Group();
    this.temperature = this.temperatureLine(engine.stations);
    this.buildStreams(cutCenter);
    this.buildFire(cutCenter);
    this.update({});
  }

  // Total temperature of the core flow along X, straight from the cycle
  temperatureLine(st) {
    const { x, combustor: c } = this.layout;
    const line = [
      [0, st[2].T],
      [x.splitter, st[21].T],
      [x.boosterEnd, st[25].T],
      [x.hpcStart, st[25].T],
      [x.hpcEnd, st[3].T],
      [c.start + 0.05, st[3].T],
      [c.start + 0.18, st[4].T],
      [c.end, st[4].T],
      [x.hptEnd, st[45].T],
      [x.lptStart, st[45].T],
      [x.lptEnd, st[5].T],
      [x.nozzleEnd + 0.4, st[5].T],
      [x.nozzleEnd + 2.6, lerp(st[2].T, st[5].T, 0.45)],
    ];
    const cold = st[2].T;
    const range = st[4].T - cold;
    return (px) => {
      if (px <= line[0][0]) return 0;
      const i = line.findIndex(([lx]) => lx >= px);
      if (i < 0) return (line.at(-1)[1] - cold) / range;
      const [x0, t0] = line[i - 1];
      const [x1, t1] = line[i];
      return (lerp(t0, t1, (px - x0) / (x1 - x0)) - cold) / range;
    };
  }

  // Guide tables are [x, inner radius, outer radius] along each duct
  guides() {
    const { x, combustor: c, rows } = this.layout;
    const at = (id, px) => {
      const r = rows.find((row) => row.id === id);
      const inset = (r.tip - r.hub) * 0.12;
      return [px ?? r.x, r.hub + inset, r.tip - inset];
    };
    const lastOf = (module) => rows.filter((r) => r.module === module).at(-1);
    const core = [
      [-1.5, 0.06, 0.36],
      [x.spinnerTip, 0.1, 0.37],
      [-0.28, 0.175, 0.39],
      [-0.05, 0.262, 0.415],
      at("booster-1-rotor"),
      at(lastOf("booster").id, x.boosterEnd),
      at("hpc-1-rotor", x.hpcStart),
      at(lastOf("hpc").id, x.hpcEnd),
      [c.start + 0.08, 0.28, 0.315],
      [c.start + 0.2, 0.278, 0.33],
      at("hpt-1-stator"),
      at("lpt-1-stator"),
      at(lastOf("lpt").id, x.lptEnd),
      [x.nozzleEnd, 0.25, 0.43],
      [x.nozzleEnd + 1.2, 0.16, 0.42],
      [x.nozzleEnd + 2.6, 0.12, 0.46],
    ];
    const bypass = [
      [-1.5, 0.42, 0.88],
      [x.inletLip, 0.42, 0.73],
      [0, 0.46, 0.74],
      [x.splitter + 0.12, 0.51, 0.75],
      [0.75, 0.562, 0.758],
      [x.fanNozzle, 0.588, 0.762],
      [x.lptEnd, 0.6, 0.77],
      [x.nozzleEnd + 2.2, 0.56, 0.84],
    ];
    return { core, bypass };
  }

  buildStreams(cutCenter) {
    const { x } = this.layout;
    const { core, bypass } = this.guides();
    const next = random(7);
    const positions = [];
    const tangents = [];
    const sides = [];
    const data = [];
    const index = [];

    const stream = (guide, isCore, focused) => {
      const f = next();
      const seed = next();
      // Focused streams start inside the cutaway, where they can be seen
      const phi0 = focused ? cutCenter + (next() - 0.5) * 1.8 : next() * TAU;
      const line = smooth(
        guide.map(([px, inner, outer]) => [px, lerp(inner, outer, f)]),
        170,
      );
      const points = line.map(([px, r]) => {
        const swirl = isCore
          ? 0.22 * clamp01(px / x.lptEnd)
          : 0.2 * clamp01(px / 0.52);
        return new THREE.Vector3(...polar(px, r, phi0 + swirl));
      });
      let distance = 0;
      points.forEach((p, i) => {
        const before = points[Math.max(0, i - 1)];
        const after = points[Math.min(points.length - 1, i + 1)];
        const tangent = after.clone().sub(before).normalize();
        distance += p.distanceTo(before);
        const u = i / (points.length - 1);
        const fade = clamp01(u * 8) * clamp01((1 - u) * 4);
        const heat = isCore ? this.temperature(p.x) : 0;
        const base = positions.length / 3;
        for (const side of [-1, 1]) {
          positions.push(p.x, p.y, p.z);
          tangents.push(tangent.x, tangent.y, tangent.z);
          sides.push(side);
          data.push(distance, seed, heat, fade);
        }
        if (i < points.length - 1)
          index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      });
    };
    for (let i = 0; i < 100; i++) stream(core, true, i % 3 !== 0);
    for (let i = 0; i < 190; i++) stream(bypass, false, i % 2 === 0);

    const g = new THREE.BufferGeometry();
    const attribute = (name, values, size) =>
      g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    attribute("position", positions, 3);
    attribute("aTangent", tangents, 3);
    attribute("aSide", sides, 1);
    attribute("aData", data, 4);
    g.setIndex(index);
    this.streamMaterial = glowing({
      vertexShader: STREAM_VERTEX,
      fragmentShader: STREAM_FRAGMENT,
      uniforms: {
        uPhase: { value: 0 },
        uPeriod: { value: 1.15 },
        uWidth: { value: 0.0032 },
        uOpacity: { value: 0 },
      },
    });
    this.streams = new THREE.Mesh(g, this.streamMaterial);
    this.streams.frustumCulled = false;
    this.streams.renderOrder = 2;
    this.group.add(this.streams);
  }

  // Nested surfaces of revolution blend into a volume
  shells(count, lineAt, material) {
    const group = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const g = revolve(smooth(lineAt(f), 24), {
        closed: false,
        segments: 192,
      });
      const layer = new Float32Array(g.attributes.position.count).fill(f);
      g.setAttribute("aLayer", new THREE.BufferAttribute(layer, 1));
      const mesh = new THREE.Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      group.add(mesh);
    }
    this.group.add(group);
    return group;
  }

  buildFire(cutCenter) {
    const { x, combustor: c } = this.layout;
    const uniforms = (from, to) => ({
      uPhase: { value: 0 },
      uPower: { value: 0 },
      uIgnite: { value: 0 },
      uCut: { value: 0 },
      uCutCenter: { value: cutCenter },
      uInjectors: { value: c.injectors },
      uSpan: { value: new THREE.Vector2(from, to) },
    });
    const from = c.start + 0.054;
    this.flameMaterial = glowing({
      vertexShader: FIRE_VERTEX,
      fragmentShader: FLAME_FRAGMENT,
      uniforms: uniforms(from, c.end),
    });
    this.flame = this.shells(
      9,
      (f) => [
        [from, lerp(0.274, 0.314, f)],
        [c.start + 0.11, lerp(0.258, 0.338, f)],
        [c.start + 0.2, lerp(0.268, 0.334, f)],
        [c.end, lerp(0.291, 0.306, f)],
      ],
      this.flameMaterial,
    );

    const start = x.lptEnd + 0.06;
    this.exhaustMaterial = glowing({
      vertexShader: FIRE_VERTEX,
      fragmentShader: EXHAUST_FRAGMENT,
      uniforms: uniforms(start, x.nozzleEnd + 2.2),
    });
    this.exhaust = this.shells(
      6,
      (f) => [
        [start, lerp(0.4, 0.49, f)],
        [x.nozzleEnd, lerp(0.24, 0.44, f)],
        [x.nozzleEnd + 0.8, lerp(0.1, 0.42, f)],
        [x.nozzleEnd + 2.2, lerp(0.06, 0.4, f)],
      ],
      this.exhaustMaterial,
    );
  }

  // phase: metres travelled by the air; ignite: light-round progress, 0..1
  update({
    phase = 0,
    stream = 0,
    flame = 0,
    ignite = 1,
    exhaust = 0,
    cut = 0,
  }) {
    this.streams.visible = stream > 0.001;
    this.streamMaterial.uniforms.uPhase.value = phase;
    this.streamMaterial.uniforms.uOpacity.value = stream;

    this.flame.visible = flame > 0.001;
    const f = this.flameMaterial.uniforms;
    f.uPhase.value = phase;
    f.uPower.value = flame;
    f.uIgnite.value = ignite;
    f.uCut.value = cut;

    this.exhaust.visible = exhaust > 0.001;
    const e = this.exhaustMaterial.uniforms;
    e.uPhase.value = phase;
    e.uPower.value = exhaust;
  }
}
