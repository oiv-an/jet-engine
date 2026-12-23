// Assembles the complete engine from the layout and exposes animation controls.
import * as THREE from "three";
import {
  bladeGeometry,
  polar,
  revolve,
  sectionCap,
  shell,
  smooth,
  tube,
  wall,
} from "./geometry.js";
import { partMaterial } from "./materials.js";
import { BladeRow } from "./rows.js";

// Exploded view: every module slides along the axis, long modules also stretch
const SLIDE = {
  spinner: -2.2,
  fan: -1.6,
  fanCase: -0.95,
  booster: -0.45,
  frame: -0.18,
  hpc: 0.35,
  combustor: 1.05,
  hpt: 1.25,
  lpt: 1.75,
  nozzle: 2.2,
  plug: 2.6,
};
const STRETCH = { booster: 0.8, hpc: 1, hpt: 1, lpt: 1.2 };
export const CUT_CENTER = Math.PI * 0.36;
const TAU = Math.PI * 2;

export class Engine3D {
  constructor(layout) {
    this.layout = layout;
    this.root = new THREE.Group();
    this.parts = {};
    this.rows = [];
    this.sections = []; // wall profiles, for the blueprint
    this.buildRows();
    this.buildShafts();
    this.buildFrame();
    this.buildCombustor();
    this.buildCasings();
    this.buildPipes();
    this.buildNacelle();
    this.update({});
  }

  part(id, { slide = 0, spool = 0, cut = false } = {}) {
    const group = new THREE.Group();
    group.name = id;
    this.root.add(group);
    this.parts[id] = { group, slide, spool, cut, materials: [], caps: [] };
    return this.parts[id];
  }

  add(part, geometry, preset) {
    const material = partMaterial(preset);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    const u = material.userData.uniforms;
    u.uRange.value.set(min.x, max.x);
    u.uCutCenter.value = CUT_CENTER;
    part.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    part.group.add(mesh);
    return mesh;
  }

  // Ring of revolution that gets coloured section faces when it is cut open
  addWall(part, profile, preset, segments = 160) {
    this.sections.push({ id: part.group.name, profile });
    this.add(part, revolve(profile, { segments }), preset);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(sectionCap(profile), partMaterial("section"));
      cap.visible = false;
      part.group.add(cap);
      part.caps.push({ cap, side });
    }
  }

  buildRows() {
    const { rows } = this.layout;
    const span = {};
    for (const r of rows) {
      const s = (span[r.module] ??= { min: Infinity, max: -Infinity });
      s.min = Math.min(s.min, r.x);
      s.max = Math.max(s.max, r.x);
    }
    rows.forEach((r) => {
      const next =
        r.kind === "rotor" && (r.module === "booster" || r.module === "hpc")
          ? rows.find(
              (n) =>
                n.module === r.module &&
                n.kind === "rotor" &&
                n.stage === r.stage + 1,
            )
          : null;
      const blades = new BladeRow(r, next);
      const module = r.module === "ogv" ? "fanCase" : r.module;
      const center = (span[r.module].min + span[r.module].max) / 2;
      blades.slide = SLIDE[module] + (r.x - center) * (STRETCH[r.module] ?? 0);
      blades.setUniform("uCutCenter", CUT_CENTER);
      this.rows.push(blades);
      this.root.add(blades.group);
    });
  }

  buildShafts() {
    const { shafts, x, rows } = this.layout;
    const pipe = (s, wallSize) =>
      wall(
        [
          [s.from, s.radius],
          [s.to, s.radius],
        ],
        [
          [s.from, s.radius - wallSize],
          [s.to, s.radius - wallSize],
        ],
      );
    const low = this.part("lowShaft", { spool: 1 });
    this.add(low, revolve(pipe(shafts.low, 0.014)), "steel");
    const high = this.part("highShaft", { spool: 2 });
    this.add(high, revolve(pipe(shafts.high, 0.01)), "darkSteel");

    // Cones that tie the booster drum and the LPT discs to the low shaft
    const boosterHub = rows.find((r) => r.id === "booster-1-rotor");
    const front = this.part("boosterCone", { spool: 1, slide: SLIDE.booster });
    const frontLine = smooth(
      [
        [0.09, 0.06],
        [0.16, 0.12],
        [boosterHub.x - 0.01, boosterHub.hub - 0.055],
      ],
      16,
    );
    this.add(front, revolve(shell(frontLine, 0.01)), "titanium");
    const rear = this.part("lptCone", { spool: 1, slide: SLIDE.lpt });
    const rearLine = smooth(
      [
        [x.lptStart + 0.02, 0.066],
        [x.lptStart + 0.1, 0.09],
        [x.lptEnd - 0.12, 0.17],
      ],
      16,
    );
    this.add(rear, revolve(shell(rearLine, 0.01)), "nickel");
  }

  buildFrame() {
    const { x } = this.layout;
    const last =
      this.layout.rows.find((r) => r.id === "booster-4-stator") ??
      this.layout.rows.filter((r) => r.module === "booster").at(-1);
    const first = this.layout.rows.find((r) => r.id === "hpc-1-rotor");
    const a = x.boosterEnd;
    const b = x.hpcStart - 0.005;
    const duct = (r0, r1) =>
      smooth(
        [
          [a, r0],
          [a + (b - a) * 0.3, r0 - (r0 - r1) * 0.16],
          [a + (b - a) * 0.7, r0 - (r0 - r1) * 0.84],
          [b, r1],
        ],
        20,
      );
    const frame = this.part("frame", { slide: SLIDE.frame, cut: true });
    this.addWall(
      frame,
      shell(duct(last.tip + 0.012, first.tip + 0.012), 0.012),
      "casing",
    );
    this.addWall(frame, shell(duct(last.hub, first.hub), 0.01), "darkSteel");
    const strut = {
      chord: 0.07,
      angleRoot: 0,
      angleTip: 0,
      camber: 0,
      thickRoot: 0.22,
      thickTip: 0.22,
      hub: 0.25,
      tip: 0.37,
    };
    for (let i = 0; i < 8; i++) {
      const g = bladeGeometry(strut);
      g.translate((a + b) / 2, strut.hub, 0);
      g.rotateX((i / 8) * TAU);
      this.add(frame, g, "titanium");
    }
  }

  buildCombustor() {
    const { start: s, end: e, injectors } = this.layout.combustor;
    const part = this.part("combustor", { slide: SLIDE.combustor, cut: true });
    const outer = smooth(
      [
        [s + 0.05, 0.325],
        [s + 0.11, 0.35],
        [s + 0.2, 0.345],
        [e + 0.005, 0.314],
      ],
      28,
    );
    const inner = smooth(
      [
        [s + 0.05, 0.268],
        [s + 0.11, 0.25],
        [s + 0.2, 0.262],
        [e + 0.005, 0.289],
      ],
      28,
    );
    this.addWall(part, shell(outer, 0.006), "copper");
    this.addWall(part, shell(inner, 0.006), "copper");
    this.addWall(
      part,
      [
        [s + 0.042, 0.325],
        [s + 0.052, 0.325],
        [s + 0.052, 0.268],
        [s + 0.042, 0.268],
      ],
      "nickel",
    );
    this.liner = part.materials.slice();

    for (let i = 0; i < injectors; i++) {
      const phi = ((i + 0.5) / injectors) * TAU;
      const stem = tube(
        [
          polar(s + 0.0, 0.425, phi),
          polar(s + 0.0, 0.34, phi),
          polar(s + 0.012, 0.3, phi),
          polar(s + 0.06, 0.296, phi),
        ],
        0.0065,
        18,
      );
      this.add(part, stem, "steel");
    }
    const manifold = new THREE.TorusGeometry(0.427, 0.008, 10, 160);
    manifold.rotateY(Math.PI / 2);
    manifold.translate(s, 0, 0);
    this.add(part, manifold, "copper");
  }

  // Bolted flange ring between two casings
  flange(part, x, radius, bolts) {
    this.addWall(
      part,
      [
        [x - 0.009, radius + 0.024],
        [x + 0.009, radius + 0.024],
        [x + 0.009, radius - 0.004],
        [x - 0.009, radius - 0.004],
      ],
      "steel",
    );
    const geometry = new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 6);
    geometry.rotateZ(Math.PI / 2);
    const material = partMaterial("darkSteel");
    material.userData.uniforms.uRange.value.set(x - 0.03, x + 0.03);
    material.userData.uniforms.uCutCenter.value = CUT_CENTER;
    part.materials.push(material);
    const mesh = new THREE.InstancedMesh(geometry, material, bolts);
    mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    for (let i = 0; i < bolts; i++) {
      m.makeTranslation(...polar(x, radius + 0.013, (i / bolts) * TAU));
      mesh.setMatrixAt(i, m);
    }
    part.group.add(mesh);
  }

  buildCasings() {
    const { x, rows } = this.layout;
    const tip = (id) => rows.find((r) => r.id === id).tip + 0.012;
    const c = this.layout.combustor;
    const part = this.part("casings", { cut: true });
    const hpcR = tip("hpc-1-rotor");
    const lptRows = rows.filter((r) => r.module === "lpt");
    const line = smooth(
      [
        [x.hpcStart, hpcR],
        [x.hpcEnd - 0.03, hpcR],
        [c.start + 0.07, 0.38],
        [c.end - 0.07, 0.385],
        [c.end + 0.03, 0.334],
        [x.lptStart - 0.03, lptRows[0].tip + 0.012],
        [x.lptEnd, lptRows.at(-1).tip + 0.014],
      ],
      90,
    );
    // Offset outwards, so the casing never touches the shrouds
    const outer = line.map(([px, r]) => [px, r + 0.009]);
    this.addWall(part, wall(outer, line), "casing");
    const at = (px) =>
      outer.reduce((best, p) =>
        Math.abs(p[0] - px) < Math.abs(best[0] - px) ? p : best,
      )[1];
    const joints = [
      [x.hpcStart + 0.01, 48],
      [x.hpcStart + 0.42, 48],
      [x.hpcEnd - 0.04, 48],
      [c.end - 0.05, 64],
      [x.lptStart, 72],
      [x.lptEnd - 0.01, 84],
    ];
    for (const [px, bolts] of joints) this.flange(part, px, at(px), bolts);
    this.casingRadius = at;
  }

  buildPipes() {
    const { x, combustor: c } = this.layout;
    const part = this.part("pipes", { cut: true });
    const r = (px, lift) => this.casingRadius(px) + lift;
    const runs = [
      [0.4, 0.05, 0.011, 0.5],
      [1.5, 0.07, 0.016, -0.35],
      [2.2, 0.045, 0.008, 0.7],
      [2.9, 0.06, 0.02, 0.25],
      [3.5, 0.05, 0.012, -0.6],
      [4.1, 0.075, 0.017, 0.4],
      [4.8, 0.045, 0.009, -0.5],
      [5.6, 0.06, 0.013, 0.35],
    ];
    runs.forEach(([phi, lift, radius, turn], i) => {
      const from = x.hpcStart + 0.05 + (i % 3) * 0.06;
      const to = i % 2 ? x.lptStart + 0.08 : c.start + 0.12;
      const mid = from + (to - from) * 0.45;
      const points = [
        polar(from, r(from, 0.0), phi),
        polar(from + 0.03, r(from, lift), phi),
        polar(mid - 0.08, r(mid, lift), phi),
        polar(mid + 0.08, r(mid, lift), phi + turn),
        polar(to - 0.04, r(to, lift), phi + turn),
        polar(to, r(to, 0.0), phi + turn),
      ];
      this.add(part, tube(points, radius, 90), i % 3 ? "steel" : "copper");
    });
    // Accessory gearbox under the compressor
    const boxes = [
      [1.12, 0.34, 0.24, 0.09, 0.3],
      [1.33, 0.34, 0.14, 0.11, 0.2],
      [0.98, 0.35, 0.08, 0.12, 0.13],
    ];
    for (const [px, radius, length, height, width] of boxes) {
      const g = new THREE.BoxGeometry(length, height, width, 2, 2, 2);
      g.translate(px, -radius, 0);
      this.add(part, g, "darkSteel");
    }
  }

  buildNacelle() {
    const { contours: k, x, fanDiameter } = this.layout;
    const fanTip = fanDiameter / 2;
    const spinner = this.part("spinner", { slide: SLIDE.spinner, spool: 1 });
    this.add(
      spinner,
      revolve(smooth(k.spinner, 40), { closed: false }),
      "spinner",
    );
    const fanCase = this.part("fanCase", { slide: SLIDE.fanCase, cut: true });
    this.addWall(
      fanCase,
      shell(
        [
          [-0.17, fanTip * 1.035],
          [0.62, fanTip * 1.035],
        ],
        fanTip * 0.03,
      ),
      "casing",
    );
    this.flange(fanCase, -0.16, fanTip * 1.035, 96);
    this.flange(fanCase, 0.6, fanTip * 1.035, 96);

    const nacelle = this.part("nacelle", { cut: true });
    const outer = smooth(k.nacelleOuter, 80);
    const inner = smooth(k.nacelleInner, 80);
    const lipEnd = x.inletLip + 0.1;
    const split = (line, front) =>
      line.filter(([px]) => (front ? px <= lipEnd : px >= lipEnd - 0.012));
    this.addWall(nacelle, wall(split(outer, true), split(inner, true)), "lip");
    this.addWall(
      nacelle,
      wall(split(outer, false), split(inner, false)),
      "paint",
    );

    const cowlLine = smooth(k.coreCowl, 90);
    const cowl = this.part("cowl", { cut: true });
    this.addWall(
      cowl,
      shell(
        cowlLine.filter(([px]) => px <= x.lptEnd),
        0.008,
      ),
      "paint",
    );
    const nozzle = this.part("nozzle", { slide: SLIDE.nozzle, cut: true });
    this.addWall(
      nozzle,
      shell(
        cowlLine.filter(([px]) => px >= x.lptEnd - 0.01),
        0.01,
      ),
      "nozzle",
    );
    const plug = this.part("plug", { slide: SLIDE.plug });
    this.add(plug, revolve(smooth(k.plug, 40), { closed: false }), "nickel");
  }

  // Applies one complete state. Missing values mean "fully assembled".
  update(state) {
    const { explode = 0, spin1 = 0, spin2 = 0, heat = 0 } = state;
    const reveal = state.reveal ?? (() => 1);
    const cut = state.cut ?? (() => 0);
    const fly = state.fly ?? (() => 1);
    const angle = (spool) => (spool === 1 ? spin1 : spool === 2 ? spin2 : 0);

    for (const [id, p] of Object.entries(this.parts)) {
      const shown = reveal(id);
      const opened = p.cut ? cut(id) : 0;
      p.group.visible = shown > 0.001 && opened < Math.PI - 0.01;
      p.group.position.x = p.slide * explode;
      p.group.rotation.x = angle(p.spool);
      for (const m of p.materials) {
        m.userData.uniforms.uReveal.value = shown;
        m.userData.uniforms.uCut.value = opened;
      }
      for (const { cap, side } of p.caps) {
        cap.visible = opened > 0.004 && shown > 0.999;
        cap.rotation.x = CUT_CENTER + side * opened;
      }
    }
    const heatOf = { hpt: 0.85, lpt: 0.5 };
    for (const r of this.rows) {
      const { module, stage, spool, x } = r.row;
      const shown = reveal(r.row.id, r.row);
      r.group.visible = shown > 0.001;
      r.group.position.x = x + r.slide * explode;
      r.group.rotation.x = angle(spool);
      r.setUniform("uReveal", shown);
      r.setUniform("uCut", r.isRotor ? 0 : cut(r.row.id, r.row));
      const fade = module === "lpt" ? 1 - (stage - 1) * 0.22 : 1;
      r.setHeat(heat * (heatOf[module] ?? 0) * fade);
      r.setFly(fly(r.row.id, r.row));
    }
    for (const m of this.liner) m.userData.uniforms.uHeat.value = heat * 0.3;
  }
}
