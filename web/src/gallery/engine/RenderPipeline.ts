import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { QualityPreset } from "../types";

class MuseumAmbientOcclusion extends SSAOPass {
  override setSize(width: number, height: number) {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }
}
export class RenderPipeline {
  readonly renderer = new THREE.WebGLRenderer({ powerPreference: "high-performance" });
  readonly canvas = this.renderer.domElement;
  private composer = new EffectComposer(this.renderer);
  private ao: MuseumAmbientOcclusion;
  private bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.265, 0.4, 0.92);
  private environment: THREE.WebGLRenderTarget;
  private shadowTime = -1;
  quality: QualityPreset = "balanced";
  constructor(
    private container: HTMLElement,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    const renderer = this.renderer;
    renderer.info.autoReset = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const generator = new THREE.PMREMGenerator(renderer),
      room = new RoomEnvironment();
    this.environment = generator.fromScene(room, 0.03);
    room.dispose();
    generator.dispose();
    scene.environment = this.environment.texture;
    scene.environmentIntensity = 0.55;
    this.ao = new MuseumAmbientOcclusion(scene, camera, 2, 2, 12);
    this.ao.kernelRadius = 0.35;
    this.ao.minDistance = 0.0003;
    this.ao.maxDistance = 0.012;
    for (const pass of [new RenderPass(scene, camera), this.ao, this.bloom, new OutputPass()])
      this.composer.addPass(pass);
    Object.assign(this.canvas.style, {
      display: "block",
      width: "100%",
      height: "100%",
      touchAction: "none",
    });
    container.append(this.canvas);
    this.resize();
  }
  resize = () => {
    const width = Math.max(2, this.container.clientWidth),
      height = Math.max(2, this.container.clientHeight);
    const high = this.quality === "high",
      low = this.quality === "performance";
    const dpr = Math.min(
      devicePixelRatio,
      high ? 2 : low ? 1 : 1.5,
      Math.sqrt((high ? 3700000 : low ? 840000 : 1840000) / (width * height)),
    );
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.ao.enabled = high;
    this.bloom.enabled = !low;
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.needsUpdate = true;
  };
  render(time: number) {
    this.renderer.info.reset();
    if (time - this.shadowTime >= 1 / 15) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowTime = time;
    }
    this.composer.render();
  }
  dispose() {
    this.scene.environment = null;
    this.environment.dispose();
    this.ao.noiseTexture.dispose();
    this.ao.ssaoMaterial.dispose();
    this.bloom.materialHighPassFilter.dispose();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.renderer.info.reset();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
