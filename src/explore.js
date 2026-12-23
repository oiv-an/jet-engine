// Free view of the finished engine: orbit, exploded view, cutaway, running.
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const CUT = 0.95;
const EXPLODE = 0.62;
const WRAP = ["nacelle", "cowl", "casings", "pipes"];
const SPIN = 1.4; // fan speed in rad/s, slow enough not to flicker without blur
const RATE = { explode: 2.2, cut: 3, run: 0.9 };

const ease = (a, b, v) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export class Explorer {
  constructor({ stage, engine, flow, blueprint, data }) {
    Object.assign(this, { stage, engine, flow, blueprint });
    this.ratio = data.spools.omega2 / data.spools.omega1;
    this.reset();
  }

  reset() {
    this.values = { explode: 0, cut: 0, run: 0 };
    this.targets = { explode: 0, cut: 0, run: 0 };
    this.angle = 0;
    this.phase = 0;
    this.zoom = 1;
  }

  // Portrait screens show the engine upright, landscape screens lying down
  enter() {
    this.reset();
    const { camera, renderer } = this.stage;
    const portrait = camera.aspect < 1;
    camera.up.set(...(portrait ? [-1, 0, 0] : [0, 1, 0]));
    camera.position.set(...(portrait ? [-0.6, 3.6, 9.4] : [-2.6, 2.9, 6.9]));
    camera.fov = 34;
    camera.updateProjectionMatrix();
    this.controls = new OrbitControls(camera, renderer.domElement);
    this.controls.target.set(1.35, 0, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 22;
  }

  leave() {
    this.controls.dispose();
    this.controls = null;
  }

  toggle(name) {
    const { targets } = this;
    targets[name] = 1 - targets[name];
    // A running engine is assembled, and its fire is only visible when cut open
    if (name === "run" && targets.run) Object.assign(targets, { explode: 0, cut: 1 });
    if (name === "explode" && targets.explode) targets.run = 0;
  }

  frame(dt) {
    const { values, targets, stage, controls } = this;
    for (const key of Object.keys(values)) {
      const left = targets[key] - values[key];
      if (Math.abs(left) < 0.002) values[key] = targets[key];
      else values[key] += left * (1 - Math.exp(-dt * RATE[key]));
    }
    const { explode, run } = values;
    this.angle += SPIN * run * dt;
    this.phase += (0.6 + 1.8 * run) * dt;

    const cut = CUT * ease(0, 1, values.cut);
    const unwrap = Math.PI * ease(0, 0.5, explode);
    const flame = ease(0.35, 0.6, run);
    this.engine.update({
      explode: EXPLODE * ease(0.3, 1, explode),
      spin1: this.angle,
      spin2: this.angle * this.ratio,
      heat: ease(0.45, 0.95, run),
      cut: (id) => (WRAP.includes(id) ? Math.max(cut, unwrap) : cut),
    });
    this.flow.update({
      phase: this.phase,
      stream: ease(0.02, 0.4, run) * (1 - ease(0, 0.2, explode)),
      flame,
      ignite: Math.min(1, Math.max(0, (run - 0.35) / 0.3)),
      exhaust: ease(0.5, 0.9, run),
      cut,
    });
    this.blueprint.update({});
    stage.fire.intensity = 0.8 * flame;

    // Step back while the engine comes apart, keeping the chosen angle
    const zoom = 1 + 0.4 * ease(0.2, 1, explode);
    stage.camera.position
      .sub(controls.target)
      .multiplyScalar(zoom / this.zoom)
      .add(controls.target);
    this.zoom = zoom;
    controls.update();
    stage.render();
  }
}
