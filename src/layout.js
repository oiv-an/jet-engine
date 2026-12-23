// Turns the cycle result into a full engine layout: axial positions, blade rows,
// blade counts and flow-path contours. The engine axis is X, air flows towards +X.

const lerp = (a, b, t) => a + (b - a) * t;
const mixRing = (a, b, t) => ({
  hub: lerp(a.hub, b.hub, t),
  tip: lerp(a.tip, b.tip, t),
});

// Samples a radius function r(u), u in 0..1, between two axial positions
const profile = (from, to, radius, steps = 14) =>
  Array.from({ length: steps + 1 }, (_, i) => [
    lerp(from, to, i / steps),
    radius(i / steps),
  ]);

function bladeCount(ring, chord, solidity) {
  const mean = (ring.hub + ring.tip) / 2;
  return Math.max(12, Math.round((2 * Math.PI * mean * solidity) / chord));
}

// Builds rotor/stator pairs along the axis and returns the rows and the end X.
function buildStages(o) {
  const rows = [];
  let x = o.start;
  for (let i = 0; i < o.count; i++) {
    const t = o.count > 1 ? i / (o.count - 1) : 0;
    const ring = mixRing(o.from, o.to, t);
    const chord = lerp(o.chordFrom, o.chordTo, t);
    const kinds = o.statorFirst ? ["stator", "rotor"] : ["rotor", "stator"];
    for (const kind of kinds) {
      const solidity = kind === "rotor" ? o.solidity : o.solidity * 1.12;
      rows.push({
        id: `${o.module}-${i + 1}-${kind}`,
        module: o.module,
        stage: i + 1,
        kind,
        spool: kind === "rotor" ? o.spool : 0,
        x: x + chord / 2,
        chord,
        hub: ring.hub,
        tip: ring.tip,
        count: bladeCount(ring, chord, solidity),
        angleRoot: kind === "rotor" ? o.angles[0] : -o.angles[0] * 0.75,
        angleTip: kind === "rotor" ? o.angles[1] : -o.angles[1] * 0.6,
        camber: o.camber,
      });
      x += chord * (1 + o.gap);
    }
  }
  return { rows, end: x };
}

export function layoutEngine(engine) {
  const { rings, stages } = engine;
  const rad = Math.PI / 180;
  const rows = [];

  rows.push({
    id: "fan-1-rotor",
    module: "fan",
    stage: 1,
    kind: "rotor",
    spool: 1,
    x: 0,
    chord: 0.2,
    hub: rings.fan.hub,
    tip: rings.fan.tip,
    count: 24,
    angleRoot: 18 * rad,
    angleTip: 60 * rad,
    camber: 0.1,
  });

  const booster = buildStages({
    module: "booster",
    spool: 1,
    start: 0.28,
    count: stages.booster,
    from: rings.boosterIn,
    to: rings.boosterOut,
    chordFrom: 0.044,
    chordTo: 0.038,
    gap: 0.22,
    solidity: 1.15,
    angles: [32 * rad, 48 * rad],
    camber: 0.12,
  });
  rows.push(...booster.rows);

  const hpcStart = booster.end + 0.2;
  const hpc = buildStages({
    module: "hpc",
    spool: 2,
    start: hpcStart,
    count: stages.hpc,
    from: rings.hpcIn,
    to: rings.hpcOut,
    chordFrom: 0.05,
    chordTo: 0.02,
    gap: 0.2,
    solidity: 1.2,
    angles: [36 * rad, 54 * rad],
    camber: 0.12,
  });
  rows.push(...hpc.rows);

  const combustor = {
    start: hpc.end + 0.03,
    end: hpc.end + 0.33,
    inner: rings.hpcOut.hub * 0.98,
    outer: rings.hpt.tip * 1.16,
    injectors: 20,
  };

  const hpt = buildStages({
    module: "hpt",
    spool: 2,
    start: combustor.end + 0.01,
    count: stages.hpt,
    from: rings.hpt,
    to: rings.hpt,
    chordFrom: 0.045,
    chordTo: 0.045,
    gap: 0.22,
    solidity: 1.3,
    angles: [-38 * rad, -52 * rad],
    camber: 0.2,
    statorFirst: true,
  });
  rows.push(...hpt.rows);

  const lpt = buildStages({
    module: "lpt",
    spool: 1,
    start: hpt.end + 0.07,
    count: stages.lpt,
    from: rings.lptIn,
    to: rings.lptOut,
    chordFrom: 0.036,
    chordTo: 0.05,
    gap: 0.24,
    solidity: 1.3,
    angles: [-34 * rad, -50 * rad],
    camber: 0.18,
    statorFirst: true,
  });
  rows.push(...lpt.rows);

  const fanTip = rings.fan.tip;
  const coreRadius = rings.lptOut.tip * 1.1;
  const splitter = { x: 0.23, r: rings.boosterIn.tip + 0.015 };

  // Fan outlet guide vanes sit in the bypass duct behind the fan
  const ogv = {
    id: "ogv-1-stator",
    module: "ogv",
    stage: 1,
    kind: "stator",
    spool: 0,
    x: 0.52,
    chord: 0.13,
    hub: coreRadius * 0.93,
    tip: fanTip * 1.0,
    count: 40,
    angleRoot: -14 * rad,
    angleTip: -10 * rad,
    camber: 0.08,
  };
  rows.push(ogv);

  const nozzleEnd = lpt.end + 0.3;
  const x = {
    spinnerTip: -0.42,
    inletLip: -0.62,
    splitter: splitter.x,
    boosterEnd: booster.end,
    hpcStart,
    hpcEnd: hpc.end,
    combustorStart: combustor.start,
    combustorEnd: combustor.end,
    hptEnd: hpt.end,
    lptStart: hpt.end + 0.07,
    lptEnd: lpt.end,
    fanNozzle: hpcStart + (hpc.end - hpcStart) * 0.85,
    nozzleEnd,
    plugEnd: nozzleEnd + 0.32,
  };

  // Contours are [x, r] polylines, used by both the blueprint and the 3D shells
  const contours = {
    nacelleOuter: [
      [x.inletLip, fanTip * 1.07],
      [x.inletLip + 0.05, fanTip * 1.15],
      [x.inletLip + 0.25, fanTip * 1.22],
      [0.1, fanTip * 1.26],
      [x.fanNozzle * 0.6, fanTip * 1.21],
      [x.fanNozzle, fanTip * 1.03],
    ],
    nacelleInner: [
      [x.inletLip, fanTip * 1.07],
      [x.inletLip + 0.06, fanTip * 0.99],
      [x.inletLip + 0.22, fanTip * 0.965],
      [-0.12, fanTip * 1.012],
      [0.7, fanTip * 1.02],
      [x.fanNozzle, fanTip * 1.01],
    ],
    coreCowl: [
      [splitter.x, splitter.r],
      [splitter.x + 0.12, coreRadius * 0.9],
      [0.75, coreRadius * 0.99],
      [x.combustorStart, coreRadius * 1.04],
      [x.lptEnd, coreRadius * 1.0],
      [x.nozzleEnd, coreRadius * 0.84],
    ],
    spinner: [
      ...profile(x.spinnerTip, -0.1, (u) =>
        rings.fan.hub * (1 - (1 - u) ** 1.7) ** 0.85),
      [0.1, rings.fan.hub * 1.03],
    ],
    plug: [
      ...profile(x.lptEnd, x.plugEnd, (u) =>
        0.01 + rings.lptOut.hub * 0.96 * (1 - u ** 1.25) ** 1.1),
    ],
  };

  const shafts = {
    low: { from: -0.05, to: x.lptEnd - 0.03, radius: 0.052 },
    high: { from: hpcStart - 0.02, to: hpt.end, radius: 0.09 },
  };

  const blades = rows.reduce((sum, r) => sum + r.count, 0);
  return {
    rows,
    combustor,
    contours,
    shafts,
    x,
    length: x.plugEnd - x.spinnerTip,
    fanDiameter: fanTip * 2,
    totals: { blades, rows: rows.length },
  };
}
