import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { artifacts, type MuseumArtifact } from "../artifacts";
import { batch, box, mesh, plaque, Resources, type MuseumMaterials } from "../materials/MuseumMaterials";
import { focusRing } from "../shaders/AtmosphereShaders";

function fit(model: THREE.Group, item?: MuseumArtifact) {
  const bounds = new THREE.Box3().setFromObject(model, true),
    center = bounds.getCenter(new THREE.Vector3()),
    size = bounds.getSize(new THREE.Vector3());
  const vertex = new THREE.Vector3();
  let radius = 0;
  const calibrated = new Set<THREE.Material>();
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    for (let index = 0; index < part.geometry.attributes.position.count; index++) {
      part.getVertexPosition(index, vertex).applyMatrix4(part.matrixWorld);
      radius = Math.max(radius, Math.hypot(vertex.x - center.x, vertex.z - center.z));
    }
    part.receiveShadow = true;
    part.castShadow = true;
    for (const material of [part.material].flat()) {
      if (material.transparent) {
        material.depthWrite = false;
        part.castShadow = false;
      }
      if (!(material instanceof THREE.MeshStandardMaterial) || calibrated.has(material)) continue;
      calibrated.add(material);
      material.roughness = THREE.MathUtils.clamp(material.roughness, 0.36, 0.85);
      material.metalness = Math.min(0.58, material.metalness);
      material.envMapIntensity = item?.id === "straw-hat" ? 0.42 : 0.66;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.anisotropy = 4;
    }
  });
  const base = item?.plinthHeight ?? 1.05;
  const scale = item
    ? Math.min((item.width / 2 - 0.12) / radius, (item.height - base) / size.y)
    : Math.min(3.78 / size.x, 1.44 / size.y);
  const pivot = new THREE.Group();
  pivot.add(model);
  model.position.sub(center);
  pivot.scale.setScalar(scale);
  pivot.position.y = item ? base + (size.y * scale) / 2 : 4.98;
  if (!item) pivot.position.z = -9.97 + (size.z * scale) / 2;
  return pivot;
}
function showcase(scene: THREE.Scene, mat: MuseumMaterials, item: MuseumArtifact, index: number) {
  const group = new THREE.Group(),
    base = new THREE.Group(),
    radius = item.width / 2,
    top = item.plinthHeight ?? 1.05;
  group.position.set(item.x, 0, item.z);
  group.rotation.y = item.displayYaw;
  scene.add(group);
  const trim = mat.brass.clone();
  for (const [width, bottom, height, material] of [
    [radius + 0.14, 0, 0.09, mat.rock],
    [radius - 0.016, 0.09, 0.055, mat.light],
    [radius, 0.145, top - 0.245, mat.stone],
    [radius + 0.008, top - 0.26, 0.024, trim],
    [radius + 0.03, top - 0.1, 0.065, trim],
    [radius, top - 0.035, 0.035, mat.rock],
  ] as const) {
    mesh(base, new THREE.CylinderGeometry(width, width, height, 64), material, 0, bottom + height / 2);
  }
  if (item.id === "straw-hat") {
    const glassHeight = 0.86;
    const rim = mat.brass.clone();
    rim.metalness = 0.88;
    rim.roughness = 0.22;
    mesh(
      base,
      new THREE.CylinderGeometry(radius - 0.038, radius - 0.038, glassHeight, 80, 1, true),
      mat.glass,
      0,
      top + glassHeight / 2,
    );
    mesh(base, new THREE.TorusGeometry(radius - 0.038, 0.007, 12, 96), rim, 0, top + glassHeight).rotation.x =
      Math.PI / 2;
  }
  const label = new THREE.Group();
  label.position.set(0, top - 0.23, radius + 0.075);
  label.rotation.x = -0.46;
  base.add(label);
  box(label, trim, 1.03, 0.28, 0.058, 0, 0, 0);
  mesh(
    label,
    new THREE.PlaneGeometry(0.98, 0.234),
    plaque(item.title, `NO. 0${index + 1}    /    ${item.subtitle}`, 4.2),
    0,
    0,
    0.032,
  );
  const ring = focusRing(radius + 0.22);
  group.add(batch(base), ring);
  const spot = new THREE.SpotLight(0xffdfac, index ? 15 : 22, 8, 0.43, 0.72, 2);
  spot.position.set(0.62, 5.96, 1.45);
  spot.target.position.y = top;
  group.add(spot, spot.target);
  const suspension = new THREE.Vector3(0.62, 0, 1.45)
    .applyAxisAngle(group.up, item.displayYaw)
    .add(group.position);
  const ceiling = 6.5 + 5.15 * Math.sqrt(1 - suspension.lengthSq() / 126);
  mesh(
    group,
    new THREE.CylinderGeometry(0.016, 0.016, ceiling - 6.24, 8),
    mat.brass,
    0.62,
    (ceiling + 6.24) / 2,
    1.45,
  );
  mesh(group, new THREE.CylinderGeometry(0.095, 0.14, 0.26, 20), mat.rock, 0.62, 6.11, 1.45);
  mesh(group, new THREE.CylinderGeometry(0.12, 0.12, 0.02, 20), mat.light, 0.62, 5.975, 1.45);
  const stand = new THREE.Group();
  group.add(stand);
  return {
    item,
    group,
    base,
    stand,
    ring,
    trim,
    center: new THREE.Vector3(item.x, (top + item.height) / 2, item.z),
  };
}
export class ArtifactShowcase {
  readonly displays: ReturnType<typeof showcase>[];
  readonly fill = new THREE.PointLight(0xffefd9, 0, 6);
  readonly ready: Promise<void>;
  private disposed = false;
  constructor(
    scene: THREE.Scene,
    mat: MuseumMaterials,
    resources: Resources,
    progress: (label: string) => void,
  ) {
    scene.add(this.fill);
    this.displays = artifacts.map((item, index) => showcase(scene, mat, item, index));
    const loader = new GLTFLoader();
    this.ready = Promise.all(
      [...this.displays, undefined].map(async (display) => {
        const item = display?.item,
          id = item?.id ?? "one-piece-logo";
        const path =
          id === "going-merry" ? "models/one_piece_-going_merry.glb" : `gallery/artifacts/${id}.glb`;
        try {
          const { scene: model } = await loader.loadAsync(import.meta.env.BASE_URL + path);
          if (this.disposed) {
            new Resources().track(model).dispose();
            return;
          }
          resources.track(model);
          const pivot = fit(model, item);
          pivot.name = `artifact-model-${id}`;
          if (display) {
            display.center.y = pivot.position.y - (item?.id === "straw-hat" ? 0.1 : 0);
            display.stand.add(pivot);
          } else scene.add(pivot);
        } catch (error) {
          if (this.disposed) return;
          console.warn("展馆模型加载失败", id, error);
          const fallback = mesh(
            display?.group ?? scene,
            new THREE.PlaneGeometry(item ? 1.38 : 3.65, item ? 0.48 : 0.9),
            plaque(item?.title ?? "ONE PIECE", item ? "馆藏模型暂不可用" : "GRAND LINE", 3.5),
            0,
            display?.center.y ?? 4.98,
            display ? 0 : -9.98,
          );
          resources.track(fallback);
        }
        if (!this.disposed) progress(item?.title ?? "航海徽标");
      }),
    ).then(() => undefined);
  }
  update(
    delta: number,
    time: number,
    active: MuseumArtifact | null,
    inspect: MuseumArtifact | null,
    angle: number,
    motion: number,
  ) {
    this.fill.intensity = THREE.MathUtils.damp(this.fill.intensity, inspect ? 6 : 0, 6, delta);
    for (const { item, ring, trim, stand, center } of this.displays) {
      const uniforms = ring.material.uniforms;
      uniforms.uTime.value = time;
      uniforms.power.value = THREE.MathUtils.damp(uniforms.power.value, active === item ? 1 : 0, 9, delta);
      trim.emissive.setRGB(0.48, 0.21, 0.04).multiplyScalar(uniforms.power.value);
      if (item === inspect)
        this.fill.position.set(item.x + Math.sin(angle) * 2, center.y + 1.1, item.z + Math.cos(angle) * 2);
      else if (item.id === "gum-gum" || item.id === "going-merry")
        stand.rotation.y += motion * (item.id === "gum-gum" ? 0.17 : 0.095);
    }
  }
  dispose() {
    this.disposed = true;
    this.displays.length = 0;
  }
}
