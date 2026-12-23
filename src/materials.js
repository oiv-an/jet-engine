// Materials with a shared shader patch: axial reveal, cutaway wedge, heat glow.
import * as THREE from "three";

export const PALETTE = {
  background: 0x05070b,
  line: 0x5cc8ff,
  edge: 0x4fb8ff,
  flame: 0xff7a2a,
};

const PRESETS = {
  titanium: { color: 0x8d99a8, metalness: 1, roughness: 0.3 },
  fanBlade: { color: 0x39424f, metalness: 0.95, roughness: 0.26 },
  steel: { color: 0xb9c2cc, metalness: 1, roughness: 0.28 },
  darkSteel: { color: 0x4a525d, metalness: 1, roughness: 0.42 },
  nickel: { color: 0xb59a78, metalness: 1, roughness: 0.33 },
  nozzle: { color: 0x6f5f4e, metalness: 1, roughness: 0.55 },
  bronze: { color: 0x9c6f45, metalness: 1, roughness: 0.36 },
  copper: { color: 0xc77b4a, metalness: 1, roughness: 0.25 },
  casing: { color: 0x7c8794, metalness: 1, roughness: 0.38 },
  paint: { color: 0x2b323b, metalness: 0.45, roughness: 0.34 },
  lip: { color: 0xb4bdc7, metalness: 1, roughness: 0.22 },
  spinner: { color: 0x14181e, metalness: 0.5, roughness: 0.28 },
  section: { color: 0xd8562b, metalness: 0.2, roughness: 0.5 },
};

const VERTEX_HEAD = /* glsl */ `
varying vec3 vPartPos;
`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vPartPos = position;
#ifdef USE_INSTANCING
  vPartPos = (instanceMatrix * vec4(position, 1.0)).xyz;
#endif
`;
const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vPartPos;
uniform float uReveal;
uniform vec2 uRange;
uniform float uCut;
uniform float uCutCenter;
uniform float uHeat;
uniform vec3 uEdgeColor;
float partReveal;
`;
const FRAGMENT_CLIP = /* glsl */ `
#include <clipping_planes_fragment>
{
  float phi = atan(vPartPos.z, vPartPos.y) - uCutCenter;
  float away = abs(mod(phi + 3.14159265, 6.2831853) - 3.14159265);
  if (uCut > 0.001 && away < uCut) discard;
  partReveal = mix(uRange.x - 0.01, uRange.y + 0.01, uReveal) - vPartPos.x;
  if (uReveal < 0.9995 && partReveal < 0.0) discard;
}
`;
const FRAGMENT_GLOW = /* glsl */ `
#include <emissivemap_fragment>
{
  float width = 0.02 + 0.06 * (uRange.y - uRange.x);
  float edge = uReveal < 0.9995 ? exp(-partReveal / width * 3.0) : 0.0;
  totalEmissiveRadiance += uEdgeColor * edge * 2.2;
  vec3 ember = mix(vec3(0.55, 0.03, 0.0), vec3(1.0, 0.42, 0.1), uHeat);
  totalEmissiveRadiance += ember * uHeat * uHeat * 1.15;
}
`;

// Every call returns an independent material, so parts animate separately.
export function partMaterial(preset, overrides = {}) {
  const material = new THREE.MeshStandardMaterial({
    ...PRESETS[preset],
    side: THREE.DoubleSide,
    ...overrides,
  });
  const uniforms = {
    uReveal: { value: 1 },
    uRange: { value: new THREE.Vector2(-1, 1) },
    uCut: { value: 0 },
    uCutCenter: { value: 0 },
    uHeat: { value: 0 },
    uEdgeColor: { value: new THREE.Color(PALETTE.edge) },
  };
  material.userData.uniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      VERTEX_HEAD +
      shader.vertexShader.replace("#include <begin_vertex>", VERTEX_BODY);
    shader.fragmentShader =
      FRAGMENT_HEAD +
      shader.fragmentShader
        .replace("#include <clipping_planes_fragment>", FRAGMENT_CLIP)
        .replace("#include <emissivemap_fragment>", FRAGMENT_GLOW);
  };
  material.customProgramCacheKey = () => "engine-part";
  return material;
}

// Dark studio with long softboxes: gives metal crisp highlights on black.
export function studioEnvironment(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030406);
  const panel = (color, power, size, position) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(...size),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power),
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  panel(0xffffff, 6, [9, 1.6], [0, 7, 1]);
  panel(0xdfeaff, 6, [1.2, 8], [7, 1, 4]);
  panel(0xbfd8ff, 5, [1.2, 8], [-7, 1, 3]);
  panel(0x5d8dff, 3, [8, 1.2], [0, -5, -5]);
  panel(0xffb27a, 3.2, [1.4, 6], [5, 0, -6]);
  panel(0xffffff, 1.2, [10, 5], [0, 3, 9]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  return texture;
}
