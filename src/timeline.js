// The whole film as a pure function of time: at(t) returns one complete state.
// Nothing here keeps history, so any frame can be rendered in any order.

export const DURATION = 48;
export const SCENES = [
  { id: "prompt", from: 0, to: 4, title: "" },
  { id: "calc", from: 4, to: 10, title: "Расчёт" },
  { id: "blueprint", from: 10, to: 17, title: "Чертёж" },
  { id: "parts", from: 17, to: 25, title: "Детали" },
  { id: "assembly", from: 25, to: 34, title: "Сборка" },
  { id: "run", from: 34, to: DURATION, title: "Запуск" },
];

const CUT = 0.95; // half-angle of the cutaway wedge
const EXPLODE = 0.62;
const VERTICAL = Math.PI / 2;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const linear = (a, b, t) => clamp01((t - a) / (b - a));
const ease = (a, b, t) => {
  const u = linear(a, b, t);
  return u * u * (3 - 2 * u);
};
const pulse = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t));
// Integral of ease(): distance covered while a speed ramps up between a and b
const travelled = (a, b, t) => {
  const u = linear(a, b, t);
  return (b - a) * (u ** 3 - u ** 4 / 2) + Math.max(0, t - b);
};

// Monotone cubic through (time, value) keys: smooth, and never overshoots
function curve(times, values) {
  const n = times.length;
  const h = [];
  const d = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(times[i + 1] - times[i]);
    d.push((values[i + 1] - values[i]) / h[i]);
  }
  const m = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1];
    const w2 = h[i] + 2 * h[i - 1];
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  return (t) => {
    if (t <= times[0]) return values[0];
    if (t >= times[n - 1]) return values[n - 1];
    let i = 0;
    while (t > times[i + 1]) i++;
    const u = (t - times[i]) / h[i];
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * values[i] +
      (u3 - 2 * u2 + u) * h[i] * m[i] +
      (3 * u2 - 2 * u3) * values[i + 1] +
      (u3 - u2) * h[i] * m[i + 1]
    );
  };
}

// Camera orbits a point on the engine axis.
// phi: around the axis (0.44 faces the cutaway), pitch: towards the intake.
const CAMERA_KEYS = [
  // time, target x, distance, phi, pitch, fov
  [0, 1.35, 11, 0.3, 0.42, 34],
  [4, 1.35, 10.4, 0.25, 0.36, 34],
  [10.4, 1.05, 10.1, 0, 0, 34],
  [16.4, 1.05, 9.9, 0, 0, 34],
  [18.4, 0.15, 3.9, 0.44, 0.5, 34],
  [20.6, 1.25, 3.3, 0.66, 0.2, 34],
  [22.6, 2.2, 3.5, 0.3, -0.18, 34],
  [24.8, 1.35, 7.4, 0.44, 0.16, 34],
  [26.8, 1.55, 12, 0.5, 0.2, 34],
  [28.4, 3.1, 4.8, 0.5, -0.1, 34],
  [30.0, 0.9, 5, 0.35, 0.2, 34],
  [31.2, -0.85, 4.7, 0.4, 0.55, 34],
  [33.2, 0.95, 8.4, 0.5, 0.36, 34],
  [34.8, 0.4, 6.8, 0.58, 0.8, 34],
  [36.2, 0.2, 5.6, 0.52, 0.96, 34],
  [38.2, 1.35, 7.6, 0.44, 0.12, 34],
  [39.3, 1.9, 2.8, 0.47, 0.26, 31],
  [41, 1.9, 2.6, 0.5, 0.16, 31],
  [43, 1.45, 7.9, 0.44, 0.1, 34],
  [DURATION, 1.9, 10.6, 0.32, 0.2, 34],
];

// Parts that grow out of the blueprint: [start, end]
const GROW = {
  lowShaft: [17.1, 19.6],
  spinner: [17.3, 18.3],
  boosterCone: [18, 19],
  fanCase: [18.3, 19.6],
  highShaft: [18.6, 20.6],
  frame: [19.2, 20.2],
  combustor: [21, 22.2],
  lptCone: [22.2, 23.2],
  nozzle: [22.8, 23.8],
  plug: [23, 24],
  pipes: [32.4, 33.2],
};
// Shells that wrap around the finished core: [start, end]
const WRAP = {
  casings: [32.1, 32.9],
  cowl: [32.7, 33.4],
  nacelle: [33.1, 34],
};

// Spool-up phases: [share of full speed, start, end]. The starter only cranks
// the engine; most of the speed comes after ignition at 39 s.
const SPOOL1 = [
  [0.08, 35.2, 38.4],
  [0.92, 39.4, 42.3],
];
const SPOOL2 = [
  [0.24, 34.3, 37.6],
  [0.76, 39.2, 41.8],
];
const speed = (spool, t) =>
  spool.reduce((sum, [share, a, b]) => sum + share * ease(a, b, t), 0);
const turned = (spool, t) =>
  spool.reduce((sum, [share, a, b]) => sum + share * travelled(a, b, t), 0);

export function createTimeline(data, layout) {
  const times = CAMERA_KEYS.map((k) => k[0]);
  const track = (i) =>
    curve(
      times,
      CAMERA_KEYS.map((k) => k[i]),
    );
  const [targetX, distance, phi, pitch, fov] = [1, 2, 3, 4, 5].map(track);
  const rowPlace = (row) => clamp01((row.x + 0.05) / (layout.x.lptEnd + 0.05));

  const camera = (t) => {
    const shake = 0.005 * ease(39.2, 42, t) * (1 - ease(44, 46, t));
    const d = distance(t);
    const a = phi(t);
    const p = pitch(t);
    const target = [
      targetX(t) + shake * Math.sin(t * 71),
      shake * Math.sin(t * 83 + 1),
      0,
    ];
    return {
      target,
      position: [
        target[0] - d * Math.sin(p),
        target[1] + d * Math.cos(p) * Math.sin(a),
        target[2] + d * Math.cos(p) * Math.cos(a),
      ],
      up: [-Math.sin(VERTICAL), Math.cos(VERTICAL), 0],
      fov: fov(t),
    };
  };

  const reveal = (t) => (id, row) => {
    if (row) {
      const start = lerp(17.3, 22.6, rowPlace(row));
      return ease(start, start + 1.1, t);
    }
    if (WRAP[id]) return t >= WRAP[id][0] ? 1 : 0;
    return GROW[id] ? ease(...GROW[id], t) : 0;
  };

  // Blades scatter with the explosion, then return row by row, fan last
  const fly = (t) => (id, row) => {
    const start = lerp(30.4, 27.2, rowPlace(row));
    return Math.max(1 - ease(25.1, 26.6, t), linear(start, start + 1.4, t));
  };

  const cut = (t) => (id) => {
    const running = CUT * ease(36.3, 38.1, t);
    if (WRAP[id])
      return Math.max(running, Math.PI * (1 - ease(...WRAP[id], t)));
    if (id === "pipes") return running;
    return Math.max(running, CUT * (1 - ease(24.6, 25.8, t)));
  };

  const bladesSeated = (t) => {
    const at = fly(t);
    return Math.round(
      layout.rows.reduce((sum, row) => sum + row.count * at(row.id, row), 0),
    );
  };

  function at(time) {
    const t = Math.min(DURATION, Math.max(0, time));
    const flame = ease(39, 39.8, t);
    const heat = ease(39.6, 42.4, t);
    const n1 = speed(SPOOL1, t);
    const n2 = speed(SPOOL2, t);
    const flicker = 1 + 0.08 * Math.sin(t * 37) + 0.06 * Math.sin(t * 59 + 2);
    const draw = linear(10.3, 16.2, t);
    const scene = SCENES.findLast((s) => t >= s.from);

    // Streams sketch the flow path during the calculation, then really run
    const sketch = 0.32 * pulse(5, 6.5, 9, 10.3, t);
    const running =
      ease(35, 36.8, t) * (1 - 0.45 * pulse(38.6, 39.3, 41, 42.4, t));

    return {
      t,
      scene,
      camera: camera(t),
      engine: {
        explode: EXPLODE * pulse(25, 26.7, 31.3, 32.5, t),
        // Slowed down for the eye, with the calculated ratio between spools
        spin1: 6.6 * turned(SPOOL1, t),
        spin2:
          6.6 *
          (data.spools.omega2 / data.spools.omega1) *
          turned(SPOOL2, t),
        heat,
        reveal: reveal(t),
        fly: fly(t),
        cut: cut(t),
      },
      flow: {
        phase: 1.1 * t + 2.6 * turned(SPOOL1, t),
        stream: sketch + running,
        flame: flame * flicker,
        ignite: linear(39, 40.6, t),
        exhaust: ease(40.2, 42.6, t),
        cut: CUT * ease(36.3, 38.1, t),
      },
      fire: 0.8 * flame * flicker,
      blueprint: {
        draw,
        opacity: lerp(1, 0.4, ease(17.4, 20, t)) * (1 - ease(23.8, 25, t)),
        grid: ease(4.2, 9.5, t) * (1 - ease(23.8, 26, t)),
      },
      overlay: {
        prompt: { typed: linear(0.6, 3, t), dock: ease(3.5, 4.4, t) },
        calc: {
          time: t - 4.6,
          opacity: pulse(4.4, 4.8, 9.6, 10.2, t),
        },
        labels: { draw: draw * 1.1, opacity: 1 - ease(16.7, 17.3, t) },
        blades: {
          count: bladesSeated(t),
          opacity: pulse(26.9, 27.3, 33.4, 34, t),
        },
        gauges: {
          n1: n1 * data.spools.rpm1,
          n2: n2 * data.spools.rpm2,
          temperature: lerp(data.stations[2].T, data.stations[4].T, heat),
          thrust: n1 ** 2 * data.perf.thrust,
          opacity: pulse(34.6, 35.2, 43.6, 44.1, t),
        },
        finale: ease(44.1, 44.8, t),
      },
    };
  }

  return { duration: DURATION, scenes: SCENES, at };
}
