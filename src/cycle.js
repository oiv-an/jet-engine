// Simplified design-point calculation of a two-spool, separate-flow turbofan.
// Sea level static. The result drives every dimension of the 3D model.
// Units: SI (K, Pa, kg/s, m, rad/s) unless a name says otherwise.

const R = 287;
const AIR = { cp: 1005, g: 1.4 };
const GAS = { cp: 1148, g: 1.333 };

export const TARGET = {
  thrust: 120e3,
  bypassRatio: 5.5,
  fanPressureRatio: 1.65,
  coreInletPressureRatio: 2.6, // fan root + booster
  overallPressureRatio: 32,
  turbineInletTemp: 1650,
};

const EFF = {
  fan: 0.9,
  booster: 0.88,
  hpc: 0.87,
  turbine: 0.9,
  burner: 0.99,
  shaft: 0.99,
};
const BURNER_PRESSURE_KEEP = 0.95;
const FUEL_LHV = 43.1e6;
const FAN_ROOT_PR = 1.45;

const compress = (T, pr, eta) =>
  T * (1 + (pr ** ((AIR.g - 1) / AIR.g) - 1) / eta);
const expandPressure = (P, T, dT) =>
  P * (1 - dT / (EFF.turbine * T)) ** (GAS.g / (GAS.g - 1));

// Flow area for a given mass flow, total state and axial Mach number.
function flowArea(mdot, Tt, Pt, mach, gas) {
  const k = 1 + ((gas.g - 1) / 2) * mach * mach;
  const T = Tt / k;
  const P = Pt / k ** (gas.g / (gas.g - 1));
  return mdot / ((P / (R * T)) * mach * Math.sqrt(gas.g * R * T));
}

// Convergent nozzle: exit velocity plus pressure thrust, per kg/s of flow.
function nozzle(Tt, Pt, P0, gas) {
  const critical = ((gas.g + 1) / 2) ** (gas.g / (gas.g - 1));
  if (Pt / P0 < critical) {
    const v = Math.sqrt(
      2 * gas.cp * Tt * (1 - (P0 / Pt) ** ((gas.g - 1) / gas.g)),
    );
    return { velocity: v, specificThrust: v, choked: false };
  }
  const T = (Tt * 2) / (gas.g + 1);
  const P = Pt / critical;
  const v = Math.sqrt(gas.g * R * T);
  return {
    velocity: v,
    specificThrust: v + ((P - P0) * R * T) / (P * v),
    choked: true,
  };
}

const ringFromHubRatio = (area, ratio) => {
  const tip = Math.sqrt(area / (Math.PI * (1 - ratio * ratio)));
  return { hub: tip * ratio, tip };
};
const ringFromTip = (area, tip) => ({
  hub: Math.sqrt(tip * tip - area / Math.PI),
  tip,
});
const ringFromMean = (area, mean) => {
  const h = area / (2 * Math.PI * mean);
  return { hub: mean - h / 2, tip: mean + h / 2 };
};
const meanOf = (r) => (r.hub + r.tip) / 2;

export function designEngine(target = TARGET) {
  const T2 = 288.15;
  const P2 = 101325;
  const {
    bypassRatio: bpr,
    fanPressureRatio: fpr,
    overallPressureRatio: opr,
  } = target;
  const T4 = target.turbineInletTemp;

  // Compression
  const T13 = compress(T2, fpr, EFF.fan);
  const P13 = P2 * fpr;
  const T21 = compress(T2, FAN_ROOT_PR, EFF.fan);
  const P21 = P2 * FAN_ROOT_PR;
  const T25 = compress(T2, target.coreInletPressureRatio, EFF.booster);
  const P25 = P2 * target.coreInletPressureRatio;
  const T3 = compress(T25, opr / target.coreInletPressureRatio, EFF.hpc);
  const P3 = P2 * opr;

  // Combustion
  const far =
    (GAS.cp * T4 - AIR.cp * T3) / (EFF.burner * FUEL_LHV - GAS.cp * T4);
  const P4 = P3 * BURNER_PRESSURE_KEEP;

  // Turbines: each one supplies exactly the work its shaft needs
  const gasWork = EFF.shaft * (1 + far) * GAS.cp;
  const hpWork = AIR.cp * (T3 - T25);
  const lpWork = AIR.cp * (T25 - T2) + bpr * AIR.cp * (T13 - T2);
  const T45 = T4 - hpWork / gasWork;
  const P45 = expandPressure(P4, T4, T4 - T45);
  const T5 = T45 - lpWork / gasWork;
  const P5 = expandPressure(P45, T45, T45 - T5);

  // Thrust per kg/s of core flow gives the mass flow for the target thrust
  const cold = nozzle(T13, P13, P2, AIR);
  const hot = nozzle(T5, P5, P2, GAS);
  const thrustPerCore =
    bpr * cold.specificThrust + (1 + far) * hot.specificThrust;
  const coreFlow = target.thrust / thrustPerCore;
  const airflow = coreFlow * (1 + bpr);
  const gasFlow = coreFlow * (1 + far);
  const fuelFlow = coreFlow * far;

  // Annulus sizes from continuity
  const fan = ringFromHubRatio(flowArea(airflow, T2, P2, 0.6, AIR), 0.3);
  const boosterMean = fan.tip * 0.5;
  const boosterIn = ringFromMean(
    flowArea(coreFlow, T21, P21, 0.5, AIR),
    boosterMean,
  );
  const boosterOut = ringFromMean(
    flowArea(coreFlow, T25, P25, 0.45, AIR),
    boosterMean * 0.96,
  );
  const hpcIn = ringFromHubRatio(flowArea(coreFlow, T25, P25, 0.5, AIR), 0.6);
  const hpcOut = ringFromTip(flowArea(coreFlow, T3, P3, 0.3, AIR), hpcIn.tip);
  const hptMean = hpcIn.tip * 1.18;
  const hpt = ringFromMean(flowArea(gasFlow, T4, P4, 0.35, GAS), hptMean);
  const lptIn = ringFromMean(
    flowArea(gasFlow, T45, P45, 0.4, GAS),
    hptMean * 1.22,
  );
  const lptOut = ringFromMean(
    flowArea(gasFlow, T5, P5, 0.5, GAS),
    hptMean * 1.5,
  );

  // Shaft speeds from allowed tip speeds
  const omega1 = 430 / fan.tip;
  const omega2 = 400 / hpcIn.tip;

  // Stage counts from the work each stage can carry (loading coefficient)
  const stages = (work, omega, radius, loading) =>
    Math.max(1, Math.ceil(work / (loading * (omega * radius) ** 2)));
  const boosterStages = stages(AIR.cp * (T25 - T21), omega1, boosterMean, 0.45);
  const hpcStages = stages(
    hpWork,
    omega2,
    (meanOf(hpcIn) + meanOf(hpcOut)) / 2,
    0.42,
  );
  const hptStages = stages(hpWork / (1 + far), omega2, hptMean, 2.2);
  const lptStages = stages(
    lpWork / (1 + far),
    omega1,
    (meanOf(lptIn) + meanOf(lptOut)) / 2,
    1.8,
  );

  const rpm = (w) => (w * 60) / (2 * Math.PI);
  return {
    target,
    stations: {
      2: { T: T2, P: P2 },
      13: { T: T13, P: P13 },
      21: { T: T21, P: P21 },
      25: { T: T25, P: P25 },
      3: { T: T3, P: P3 },
      4: { T: T4, P: P4 },
      45: { T: T45, P: P45 },
      5: { T: T5, P: P5 },
    },
    perf: {
      thrust: target.thrust,
      airflow,
      coreFlow,
      fuelFlow,
      fuelAirRatio: far,
      sfc: fuelFlow / target.thrust,
      coldJet: cold.velocity,
      hotJet: hot.velocity,
      hpPower: hpWork * coreFlow,
      lpPower: lpWork * coreFlow,
    },
    spools: { omega1, omega2, rpm1: rpm(omega1), rpm2: rpm(omega2) },
    stages: {
      booster: boosterStages,
      hpc: hpcStages,
      hpt: hptStages,
      lpt: lptStages,
    },
    rings: { fan, boosterIn, boosterOut, hpcIn, hpcOut, hpt, lptIn, lptOut },
  };
}
