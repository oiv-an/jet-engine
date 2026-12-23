// One blade row: instanced blades plus the disc (rotor) or shrouds (stator).
import * as THREE from "three";
import { bladeGeometry, discProfile, revolve } from "./geometry.js";
import { partMaterial } from "./materials.js";

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 3;

const ROTOR_LOOK = {
  fan: { blade: "fanBlade", disc: "titanium" },
  booster: { blade: "titanium", disc: "darkSteel" },
  hpc: { blade: "steel", disc: "darkSteel" },
  hpt: { blade: "nickel", disc: "nickel" },
  lpt: { blade: "bronze", disc: "nickel" },
};
const STATOR_LOOK = {
  ogv: "darkSteel",
  booster: "casing",
  hpc: "casing",
  hpt: "copper",
  lpt: "copper",
};
// Bore radius leaves room for the shaft that passes through the disc
const BORE = { fan: 0.056, booster: 0.27, hpc: 0.1, hpt: 0.1, lpt: 0.16 };

export class BladeRow {
  constructor(row, nextRotor) {
    this.row = row;
    this.group = new THREE.Group();
    this.group.name = row.id;
    this.materials = [];
    this.sections = []; // ring profiles relative to the row, for the blueprint
    this.seated = -1;
    this.isRotor = row.kind === "rotor";
    this.buildBlades();
    if (this.isRotor) this.buildDisc(nextRotor);
    else this.buildShrouds();
    this.setFly(1);
  }

  material(preset, halfWidth) {
    const m = partMaterial(preset);
    m.userData.uniforms.uRange.value.set(-halfWidth, halfWidth);
    this.materials.push(m);
    return m;
  }

  buildBlades() {
    const { row } = this;
    const isFan = row.module === "fan";
    const clearance = this.isRotor ? 0.003 : -0.002;
    const geometry = bladeGeometry({
      chord: row.chord,
      hub: row.hub - 0.004,
      tip: row.tip - clearance,
      angleRoot: row.angleRoot,
      angleTip: row.angleTip,
      camber: row.camber,
      sections: isFan ? 22 : row.module === "ogv" ? 10 : 6,
      profile: isFan ? 14 : 8,
      taper: isFan ? 0.3 : 0,
      sweep: isFan ? 0.055 : 0,
      thickRoot: isFan ? 0.075 : 0.11,
      thickTip: isFan ? 0.025 : 0.06,
    });
    const look = this.isRotor
      ? ROTOR_LOOK[row.module].blade
      : STATOR_LOOK[row.module];
    const material = this.material(look, row.chord * (isFan ? 0.9 : 0.7));
    this.bladeMaterial = material;
    this.blades = new THREE.InstancedMesh(geometry, material, row.count);
    this.blades.frustumCulled = false;
    this.blades.castShadow = isFan;
    this.group.add(this.blades);
  }

  buildDisc(nextRotor) {
    const { row } = this;
    const width = row.chord * (row.module === "fan" ? 0.95 : 1.05);
    const profile = discProfile({
      x: 0,
      rim: row.hub,
      bore: BORE[row.module],
      width,
    });
    const material = this.material(
      ROTOR_LOOK[row.module].disc,
      row.chord * 0.7,
    );
    this.sections.push(profile);
    this.group.add(new THREE.Mesh(revolve(profile), material));

    // Rim seal: closes the gap between a turbine disc and the stator ahead of it
    if (row.module === "hpt" || row.module === "lpt") {
      const seal = this.material(ROTOR_LOOK[row.module].disc, row.chord * 0.95);
      const outer = row.hub - 0.009;
      const contour = [
        [-row.chord * 0.95, outer],
        [-row.chord * 0.5, outer],
        [-row.chord * 0.5, outer - 0.004],
        [-row.chord * 0.95, outer - 0.004],
      ];
      this.sections.push(contour);
      this.group.add(new THREE.Mesh(revolve(contour), seal));
    }

    // Drum spacer under the stator, reaching to the next rotor of the module
    if (nextRotor) {
      const from = width / 2;
      const to = nextRotor.x - row.x - nextRotor.chord * 0.52;
      const r0 = row.hub - 0.01;
      const r1 = nextRotor.hub - 0.01;
      const drum = this.material(ROTOR_LOOK[row.module].disc, to);
      const contour = [
        [from, r0],
        [to, r1],
        [to, r1 - 0.007],
        [from, r0 - 0.007],
      ];
      this.sections.push(contour);
      this.group.add(new THREE.Mesh(revolve(contour), drum));
    }
  }

  buildShrouds() {
    const { row } = this;
    const w = row.chord * 0.58;
    const band = (inner, outer, preset) => {
      const contour = [
        [-w, outer],
        [w, outer],
        [w, inner],
        [-w, inner],
      ];
      this.sections.push(contour);
      const mesh = new THREE.Mesh(
        revolve(contour),
        this.material(preset, row.chord * 0.7),
      );
      this.group.add(mesh);
    };
    if (row.module !== "ogv") band(row.tip, row.tip + 0.009, "casing");
    band(row.hub - 0.006, row.hub, STATOR_LOOK[row.module]);
  }

  // 0 = every blade is far away and invisible, 1 = every blade is seated.
  setFly(v) {
    if (v === this.seated) return;
    this.seated = v;
    const { row, blades } = this;
    const stagger = 0.65;
    const distance = 0.35 + (row.tip - row.hub) * 1.6;
    const matrix = new THREE.Matrix4();
    const step = new THREE.Matrix4();
    for (let i = 0; i < row.count; i++) {
      const local = clamp01(
        (v * (1 + stagger) - (stagger * i) / row.count) / 1,
      );
      const e = easeOut(local);
      const away = 1 - e;
      const scale = clamp01(local * 5) || 1e-5;
      matrix.makeRotationX((i / row.count) * Math.PI * 2 + away * 0.7);
      step.makeTranslation(0, row.hub - 0.004 + away * distance, 0);
      matrix.multiply(step);
      step.makeRotationY(away * 2.6);
      matrix.multiply(step);
      step.makeScale(scale, scale, scale);
      matrix.multiply(step);
      blades.setMatrixAt(i, matrix);
    }
    blades.instanceMatrix.needsUpdate = true;
  }

  // Blades sit in the hot gas; discs and shrouds stay much cooler
  setHeat(value) {
    for (const m of this.materials)
      m.userData.uniforms.uHeat.value =
        m === this.bladeMaterial ? value : value * 0.25;
  }

  setUniform(name, value) {
    for (const m of this.materials) m.userData.uniforms[name].value = value;
  }
}
