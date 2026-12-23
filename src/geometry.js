// Procedural geometry helpers. The engine axis is X; angle 0 points to +Y,
// so a point of revolution is (x, r*cos(phi), r*sin(phi)).
import * as THREE from "three";

const lerp = (a, b, t) => a + (b - a) * t;

// Smooth polyline through [x, r] control points.
export function smooth(points, samples = 48) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, r]) => new THREE.Vector3(x, r, 0)),
    false,
    "centripetal",
  );
  return curve.getPoints(samples).map((p) => [p.x, Math.max(0, p.y)]);
}

// Closed wall profile between an outer and an inner contour.
export function wall(outer, inner) {
  return [...outer, ...[...inner].reverse()];
}

// Gives a contour a constant wall thickness measured inwards along the radius.
export function shell(contour, thickness) {
  return wall(
    contour,
    contour.map(([x, r]) => [x, Math.max(0.001, r - thickness)]),
  );
}

// NACA-style half thickness, u in 0..1 along the chord.
const halfThickness = (u, t) =>
  5 *
  t *
  (0.2969 * Math.sqrt(u) -
    0.126 * u -
    0.3516 * u ** 2 +
    0.2843 * u ** 3 -
    0.1036 * u ** 4);

// Twisted, cambered airfoil lofted from the hub (y = 0) to the tip.
export function bladeGeometry(o) {
  const sections = o.sections ?? 7;
  const n = o.profile ?? 9;
  const taper = o.taper ?? 0;
  const sweep = o.sweep ?? 0;
  const thickRoot = o.thickRoot ?? 0.1;
  const thickTip = o.thickTip ?? 0.05;
  const height = o.tip - o.hub;
  const ring = 2 * n;
  const positions = [];
  const index = [];

  for (let s = 0; s <= sections; s++) {
    const t = s / sections;
    const angle = lerp(o.angleRoot, o.angleTip, t);
    const axial = o.chord * (1 - taper * t * t);
    const chord = axial / Math.max(0.45, Math.cos(angle));
    const thick = lerp(thickRoot, thickTip, t);
    const shift = sweep * (Math.sin(t * Math.PI * 1.15) - 0.9 * t * t);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < ring; i++) {
      const upper = i <= n;
      const k = upper ? i / n : (ring - i) / n;
      const u = (1 - Math.cos(k * Math.PI)) / 2;
      const camber = o.camber * 4 * u * (1 - u);
      const half = halfThickness(u, thick) + 0.004;
      const px = (u - 0.5) * chord;
      const pz = (camber + (upper ? half : -half)) * chord;
      positions.push(
        px * cos - pz * sin + shift,
        height * t,
        px * sin + pz * cos,
      );
    }
  }
  for (let s = 0; s < sections; s++) {
    for (let i = 0; i < ring; i++) {
      const j = (i + 1) % ring;
      const a = s * ring + i;
      const b = s * ring + j;
      index.push(a, a + ring, b, b, a + ring, b + ring);
    }
  }
  // Tip cap: strip between the upper and the lower side
  const top = sections * ring;
  for (let i = 0; i < n; i++) {
    const a = top + i;
    const b = top + i + 1;
    const c = top + ((ring - i) % ring);
    const d = top + ring - i - 1;
    index.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Surface of revolution with hard edges where the profile bends sharply.
export function revolve(profile, options = {}) {
  const { closed = true, segments = 128, crease = 0.6 } = options;
  const pts = closed ? [...profile, profile[0]] : profile;
  const edges = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dr = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dr);
    if (len < 1e-7) continue;
    edges.push({ a: pts[i], b: pts[i + 1], nx: -dr / len, nr: dx / len });
  }
  const blend = (e, f) => {
    if (!f || e.nx * f.nx + e.nr * f.nr < Math.cos(crease)) return [e.nx, e.nr];
    const x = e.nx + f.nx;
    const r = e.nr + f.nr;
    const len = Math.hypot(x, r) || 1;
    return [x / len, r / len];
  };
  const positions = [];
  const normals = [];
  const index = [];
  edges.forEach((e, i) => {
    const prev = edges[i - 1] ?? (closed ? edges[edges.length - 1] : null);
    const next = edges[i + 1] ?? (closed ? edges[0] : null);
    const na = blend(e, prev);
    const nb = blend(e, next);
    const base = positions.length / 3;
    for (let s = 0; s <= segments; s++) {
      const phi = (s / segments) * Math.PI * 2;
      const c = Math.cos(phi);
      const d = Math.sin(phi);
      positions.push(e.a[0], e.a[1] * c, e.a[1] * d);
      positions.push(e.b[0], e.b[1] * c, e.b[1] * d);
      normals.push(na[0], na[1] * c, na[1] * d);
      normals.push(nb[0], nb[1] * c, nb[1] * d);
      if (s < segments) {
        const k = base + s * 2;
        index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(index);
  return g;
}

// Flat section of a closed profile, shown on both faces of the cutaway.
export function sectionCap(profile) {
  const shape = new THREE.Shape(
    profile.map(([x, r]) => new THREE.Vector2(x, r)),
  );
  return new THREE.ShapeGeometry(shape);
}

// Turbomachinery disc: thick bore, thin web, wide rim that carries the blades.
export function discProfile({ x, rim, bore, width }) {
  const h = rim - bore;
  const w = width / 2;
  const rimDepth = Math.min(0.022, h * 0.25);
  const boreDepth = h * 0.24;
  return [
    [x - w, rim],
    [x + w, rim],
    [x + w, rim - rimDepth],
    [x + w * 0.28, rim - rimDepth * 1.7],
    [x + w * 0.24, bore + boreDepth * 1.5],
    [x + w * 0.72, bore + boreDepth],
    [x + w * 0.72, bore],
    [x - w * 0.72, bore],
    [x - w * 0.72, bore + boreDepth],
    [x - w * 0.24, bore + boreDepth * 1.5],
    [x - w * 0.28, rim - rimDepth * 1.7],
    [x - w, rim - rimDepth],
  ];
}

export function tube(points, radius, segments = 48) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    false,
    "centripetal",
  );
  return new THREE.TubeGeometry(curve, segments, radius, 10, false);
}

// Point on a cylinder around the engine axis.
export const polar = (x, r, phi) => [x, r * Math.cos(phi), r * Math.sin(phi)];
