// Renderer, lights, camera and post-processing.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { PALETTE, studioEnvironment } from "./materials.js";

export class Stage {
  constructor(canvas, rendering = true) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: rendering, // only frame capture needs it
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.environment = studioEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.7;

    this.camera = new THREE.PerspectiveCamera(30, 9 / 16, 0.05, 80);

    this.key = new THREE.DirectionalLight(0xffffff, 1.4);
    this.key.position.set(-3, 6, 5);
    this.rim = new THREE.DirectionalLight(0x6fa8ff, 1.5);
    this.rim.position.set(4, 1.5, -6);
    // Lives inside the combustor and lights the cutaway while the engine runs
    this.fire = new THREE.PointLight(0xff7a30, 0, 3.5, 1.6);
    this.scene.add(this.key, this.rim, this.fire);

    const target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.45, 1);
    this.composer.addPass(this.bloom);
    const output = new OutputPass();
    // Without the swap only one of the two big multisampled buffers is ever
    // allocated; motion blur is the only thing that needs both
    output.needsSwap = rendering;
    this.composer.addPass(output);

    // Collects sub-frames for motion blur
    this.average = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader:
          "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader:
          "uniform sampler2D tMap; uniform float uWeight; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tMap, vUv).rgb * uWeight, 1.0); }",
        uniforms: { tMap: { value: null }, uWeight: { value: 1 } },
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  resize(width, height, pixelRatio = 1) {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.average.setSize(width * pixelRatio, height * pixelRatio);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  // Camera from a plain description: position, target, up, roll (radians), fov.
  look({ position, target, up = [0, 1, 0], roll = 0, fov = 30 }) {
    const { camera } = this;
    camera.fov = fov;
    camera.up.set(...up);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.rotateZ(roll);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // World point to [left, top] in percent of the frame
  project(point) {
    const p = new THREE.Vector3(...point).project(this.camera);
    return [(p.x + 1) * 50, (1 - p.y) * 50];
  }

  // With count > 1, call once per sub-frame; the last call shows the average
  render(i = 0, count = 1) {
    const { renderer, composer } = this;
    if (count === 1) {
      composer.render();
      return;
    }
    composer.renderToScreen = false;
    composer.render();
    composer.renderToScreen = true;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const first = i === 0;
    this.copy(composer.readBuffer.texture, this.average, 1 / count, !first);
    if (i === count - 1) this.copy(this.average.texture, null, 1, false);
    renderer.autoClear = autoClear;
  }

  copy(texture, target, weight, add) {
    const { material } = this.quad;
    material.uniforms.tMap.value = texture;
    material.uniforms.uWeight.value = weight;
    material.blending = add ? THREE.CustomBlending : THREE.NoBlending;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }
}
