<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Anchor, LocateFixed, RotateCcw, Minus, Plus, LoaderCircle, RefreshCw, Ship } from "lucide-vue-next";
import type { DashboardKpis, DashboardMeta } from "../api/dashboard";
import { ecologyStatus, formatNumber } from "../dashboard/data";

const props = defineProps<{ meta?: DashboardMeta; kpis?: DashboardKpis; reducedMotion: boolean }>();
const stats = computed(() => props.kpis ? ecologyStatus(props.kpis) : []);
const root = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const canvasKey = ref(0);
const loading = ref(true);
const failed = ref(false);
const cruising = ref(!props.reducedMotion);
const base = import.meta.env.BASE_URL;

let renderer: THREE.WebGLRenderer | undefined;
let scene: THREE.Scene | undefined;
let camera: THREE.PerspectiveCamera | undefined;
let controls: OrbitControls | undefined;
let resizeObserver: ResizeObserver | undefined;
let visibilityObserver: IntersectionObserver | undefined;
let ship: THREE.Group | undefined;
let rings: [THREE.Group, THREE.Group] | undefined;
let water: THREE.ShaderMaterial | undefined;
let dust: THREE.ShaderMaterial | undefined;
let visible = true;
let frame = 0;
let session = 0;
let lastTime = 0;
let sceneTime = 0;
let initialDistance = 5.05;
const pivot = new THREE.Vector3(0, -.48, 0);
const view = new THREE.Vector3(-.94, .37, 1).normalize();

function disposeScene(object: THREE.Object3D) {
  const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points)) return;
    resources.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      resources.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.add(value);
    }
  });
  const bitmaps = new Set<ImageBitmap>();
  for (const resource of resources) {
    if (resource instanceof THREE.Texture && typeof ImageBitmap !== "undefined" && resource.image instanceof ImageBitmap) {
      bitmaps.add(resource.image);
    }
    resource.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
}

function release() {
  session++;
  cancelAnimationFrame(frame);
  resizeObserver?.disconnect();
  resizeObserver = undefined;
  controls?.removeEventListener("change", draw);
  controls?.dispose();
  if (scene) disposeScene(scene);
  renderer?.dispose();
  renderer = undefined;
  scene = undefined;
  camera = undefined;
  controls = undefined;
  ship = undefined;
  rings = undefined;
  water = undefined;
  dust = undefined;
}

function compassRing(radius: number, tickCount: number, color: number, opacity: number) {
  const group = new THREE.Group();
  const vertices: number[] = [];
  const turn = Math.PI * 2;
  for (let index = 0; index < tickCount; index++) {
    const angle = index / tickCount * turn;
    const inset = index % 10 === 0 ? .2 : index % 5 === 0 ? .13 : .05;
    vertices.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    vertices.push(Math.cos(angle) * (radius - inset), 0, Math.sin(angle) * (radius - inset));
  }
  const marks = new THREE.BufferGeometry();
  marks.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  group.add(new THREE.LineSegments(marks, new THREE.LineBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, toneMapped: false,
  })));
  for (const [distance, width] of [[radius, .021], [radius + .052, .009], [radius - .24, .009]] as const) {
    const material = new THREE.MeshBasicMaterial({
      color, side: THREE.DoubleSide, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const band = new THREE.Mesh(new THREE.RingGeometry(distance - width, distance, 128), material);
    band.rotation.x = -Math.PI / 2;
    group.add(band);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(distance - .046, distance + .032, 128),
      new THREE.MeshBasicMaterial({
        color, side: THREE.DoubleSide, transparent: true, opacity: opacity * .2,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    group.add(halo);
  }
  return group;
}

function compassFace() {
  const face = document.createElement("canvas");
  face.width = face.height = 1024;
  const ctx = face.getContext("2d")!;
  ctx.scale(2, 2);
  ctx.translate(256, 256);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "#ffb52f";
  ctx.shadowBlur = 12;
  for (let index = 0; index < 8; index++) {
    const cardinal = index % 2 === 0;
    const length = cardinal ? 194 : 164;
    const width = cardinal ? 22 : 11;
    ctx.save();
    ctx.rotate(index * Math.PI / 4);
    const brass = ctx.createLinearGradient(0, -length, 0, 0);
    brass.addColorStop(0, "#fff2b7");
    brass.addColorStop(.38, "#ffd875");
    brass.addColorStop(1, "#70421b");
    ctx.beginPath();
    ctx.moveTo(0, -length);
    ctx.lineTo(width, -width);
    ctx.lineTo(0, 0);
    ctx.lineTo(-width, -width);
    ctx.closePath();
    ctx.fillStyle = brass;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#fff0ad";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -length);
    ctx.lineTo(width, -width);
    ctx.lineTo(0, 0);
    ctx.fillStyle = "#71471cb8";
    ctx.fill();
    ctx.restore();
  }
  ctx.font = "bold 26px Georgia, serif";
  ctx.fillStyle = "#fff0ae";
  const bearings = [[0, -221], [221, 0], [0, 221], [-221, 0]] as const;
  for (const [index, label] of ["N", "E", "S", "W"].entries()) {
    const [x, y] = bearings[index]!;
    ctx.fillText(label, x, y);
  }
  const texture = new THREE.CanvasTexture(face);
  texture.colorSpace = THREE.SRGBColorSpace;
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(5.18, 5.18), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false,
  }));
  surface.rotation.x = -Math.PI / 2;
  return surface;
}

function addSea(target: THREE.Scene, level: number) {
  const stand = new THREE.Group();
  stand.position.y = level - .055;
  stand.scale.set(.78, 1, .78);
  rings = [compassRing(2.25, 120, 0xffd875, .96), compassRing(1.95, 80, 0xf0c162, .68)];
  rings[0].position.y = .02;
  rings[1].position.y = -.024;
  const glass = compassRing(2.44, 120, 0x62ecd7, .44);
  glass.position.y = -.012;
  stand.add(...rings, glass, compassFace());

  const bounce = new THREE.PointLight(0x4fffe8, 4.5, 9);
  bounce.position.set(view.x * .94, level - .19, view.z * .94);
  target.add(bounce);

  water = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 p; void main() { p = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: [
      "uniform float time; varying vec2 p;",
      "void main() {",
      "  float r = length(p); float a = atan(p.y, p.x);",
      "  float curl = sin(a * 7.0 + r * 17.0 - time * 0.7) * 0.036;",
      "  curl += sin(a * 17.0 - r * 24.0 + time * 0.8) * 0.020;",
      "  curl += cos(a * 37.0 + r * 59.0 - time) * 0.009;",
      "  float surf = pow(0.5 + 0.5 * sin((r + curl) * 79.0 - time * 2.4), 7.0);",
      "  float filaments = pow(0.5 + 0.5 * cos(p.x * 77.0 + p.y * 48.0 + curl * 122.0 - time), 8.0);",
      "  float distanceToWake = (r + curl - 0.40) * 7.8;",
      "  float wake = exp(-distanceToWake * distanceToWake) * (0.56 + 0.44 * sin(a * 3.0 + r * 9.0));",
      "  float edge = (1.0 - smoothstep(0.52, 1.0, r)) * smoothstep(0.05, 0.23, r);",
      "  float foam = clamp(surf * (0.23 + wake) + filaments * wake * 0.48, 0.0, 1.0);",
      "  vec3 color = mix(vec3(0.025, 0.64, 0.67), vec3(0.70, 1.0, 0.96), foam);",
      "  gl_FragColor = vec4(color, (0.035 + 0.16 * wake + 0.74 * foam) * edge);",
      "}",
    ].join("\n"),
  });
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(7.9, 7.9), water);
  disk.rotation.x = -Math.PI / 2;
  disk.scale.setScalar(1.2);
  disk.position.y = -.04;
  stand.add(disk);
  target.add(stand);

  const positions = new Float32Array(150 * 3);
  for (let index = 0; index < positions.length; index += 3) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 1 + Math.random() * 3.6;
    positions[index] = Math.cos(angle) * distance;
    positions[index + 1] = Math.random() * 3.65;
    positions[index + 2] = Math.sin(angle) * distance;
  }
  const points = new THREE.BufferGeometry();
  points.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  dust = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, ratio: { value: 1 }, seaLevel: { value: level } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: [
      "uniform float time, ratio, seaLevel; varying float light, gold;",
      "void main() {",
      "  float phase = position.x * 4.0 + position.z * 2.0;",
      "  float height = mod(position.y + time * (0.055 + fract(phase) * 0.09), 3.65);",
      "  vec3 drift = vec3(position.x + sin(time * 0.16 + phase) * 0.19, seaLevel + height, position.z);",
      "  light = (0.24 + 0.58 * (0.5 + 0.5 * cos(time * 0.72 + phase))) * smoothstep(0.0, 0.28, height) * (1.0 - smoothstep(2.8, 3.65, height));",
      "  gold = step(0.58, fract(phase * 2.71));",
      "  gl_Position = projectionMatrix * modelViewMatrix * vec4(drift, 1.0);",
      "  gl_PointSize = (2.4 + light * 4.0) * ratio;",
      "}",
    ].join("\n"),
    fragmentShader: [
      "varying float light, gold;",
      "void main() {",
      "  float r = length(gl_PointCoord - 0.5);",
      "  vec3 color = mix(vec3(0.27, 0.94, 0.84), vec3(1.0, 0.69, 0.24), gold);",
      "  gl_FragColor = vec4(color, (1.0 - smoothstep(0.04, 0.50, r)) * light);",
      "}",
    ].join("\n"),
  });
  const particles = new THREE.Points(points, dust);
  particles.frustumCulled = false;
  target.add(particles);
}

function draw() {
  if (renderer && scene && camera && !loading.value && !document.hidden && visible) renderer.render(scene, camera);
}

function reset() {
  if (!camera || !controls) return;
  controls.target.copy(pivot);
  camera.position.copy(view).multiplyScalar(initialDistance).add(pivot);
  controls.update();
  draw();
}

function resize() {
  if (!root.value || !renderer || !camera || !controls) return;
  const { clientWidth: width, clientHeight: height } = root.value;
  if (!width || !height) return;
  const oldDistance = initialDistance;
  const ratio = Math.min(window.devicePixelRatio, 1.75);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  if (dust) dust.uniforms.ratio!.value = ratio;
  initialDistance = Math.max(5.05, 5.5 / camera.aspect);
  controls.minDistance = initialDistance * .68;
  controls.maxDistance = initialDistance * 1.65;
  if (loading.value) {
    reset();
  } else if (oldDistance !== initialDistance) {
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(initialDistance / oldDistance);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }
  draw();
}

function pose(time: number) {
  if (ship) {
    ship.position.y = Math.sin(time * 1.18) * .063;
    ship.rotation.set(Math.sin(time * .91) * .025, 0, Math.sin(time * .72) * .02);
  }
  if (rings) {
    rings[0].rotation.y = -time * .075;
    rings[1].rotation.y = time * .11;
  }
  if (water) water.uniforms.time!.value = time;
  if (dust) dust.uniforms.time!.value = time;
}

function animate(now: number) {
  frame = requestAnimationFrame(animate);
  const elapsed = now - lastTime;
  if (elapsed < 1000 / 40) return;
  const step = Math.min(elapsed / 1000, .09);
  lastTime = now;
  sceneTime += step;
  pose(sceneTime);
  if (controls) {
    controls.autoRotate = cruising.value;
    controls.update(step);
  }
  draw();
}

function syncMotion() {
  cancelAnimationFrame(frame);
  if (controls) {
    controls.enableDamping = !props.reducedMotion;
    controls.autoRotate = false;
  }
  if (props.reducedMotion) pose(0);
  if (loading.value || failed.value || !visible || document.hidden) return;
  draw();
  if (!props.reducedMotion) {
    lastTime = performance.now();
    frame = requestAnimationFrame(animate);
  }
}

function zoom(factor: number) {
  if (!camera || !controls) return;
  const offset = camera.position.clone().sub(controls.target);
  const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
  camera.position.copy(controls.target).add(offset.setLength(distance));
  controls.update();
  draw();
}

function onKey(event: KeyboardEvent) {
  if (!camera || !controls || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "-"].includes(event.key)) return;
  event.preventDefault();
  if (event.key === "+" || event.key === "-") {
    zoom(event.key === "+" ? .9 : 1.1);
    return;
  }
  const position = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  if (event.key === "ArrowLeft") position.theta -= .13;
  if (event.key === "ArrowRight") position.theta += .13;
  if (event.key === "ArrowUp") position.phi -= .1;
  if (event.key === "ArrowDown") position.phi += .1;
  position.phi = THREE.MathUtils.clamp(position.phi, controls.minPolarAngle, controls.maxPolarAngle);
  camera.position.setFromSpherical(position).add(controls.target);
  controls.update();
  draw();
}

async function load() {
  release();
  const current = session;
  loading.value = true;
  failed.value = false;
  sceneTime = 0;
  canvasKey.value++;
  await nextTick();
  if (current !== session || !canvas.value || !root.value) return;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas.value, alpha: true, antialias: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(52, 1, .03, 80);
    controls = new OrbitControls(camera, canvas.value);
    controls.enablePan = false;
    controls.autoRotateSpeed = .45;
    controls.minPolarAngle = .36;
    controls.maxPolarAngle = Math.PI * .52;
    controls.addEventListener("change", draw);

    scene.add(new THREE.HemisphereLight(0x91caff, 0x173c4b, 1.05));
    const key = new THREE.DirectionalLight(0xffd092, 3.45);
    key.position.set(-4, 6, 4);
    const rim = new THREE.DirectionalLight(0x5bf2da, 2.2);
    rim.position.set(3, 1.8, -4);
    const fill = new THREE.DirectionalLight(0xffac7e, .72);
    fill.position.set(3, -.4, 4);
    scene.add(key, rim, fill);

    const gltf = await new GLTFLoader().loadAsync(base + "models/one_piece_-going_merry.glb");
    if (current !== session || !scene) {
      disposeScene(gltf.scene);
      return;
    }
    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = 3.1 / Math.max(size.x, size.y, size.z);
    gltf.scene.scale.setScalar(scale);
    gltf.scene.position.sub(bounds.getCenter(new THREE.Vector3()).multiplyScalar(scale));
    ship = new THREE.Group();
    ship.add(gltf.scene);
    scene.add(ship);
    addSea(scene, new THREE.Box3().setFromObject(ship).min.y);
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root.value);
    resize();
    loading.value = false;
    syncMotion();
  } catch (error) {
    if (current !== session) return;
    release();
    loading.value = false;
    failed.value = true;
    console.warn("梅利号 3D 舞台加载失败", error);
  }
}

function contextLost(event: Event) {
  event.preventDefault();
  release();
  failed.value = true;
  loading.value = false;
}

watch(() => props.reducedMotion, (reduced) => {
  if (reduced) cruising.value = false;
  syncMotion();
});

onMounted(() => {
  visibilityObserver = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    syncMotion();
  });
  if (root.value) visibilityObserver.observe(root.value);
  document.addEventListener("visibilitychange", syncMotion);
  void load();
});

onBeforeUnmount(() => {
  release();
  visibilityObserver?.disconnect();
  document.removeEventListener("visibilitychange", syncMotion);
});
</script>

<template>
  <section ref="root" class="dashboard-merry" aria-label="夜航梅利号 · 全息海图罗盘舞台" :aria-busy="loading">
    <div class="merry-chart" aria-hidden="true">
      <svg viewBox="0 0 620 480" preserveAspectRatio="none">
        <g class="merry-chart-grid">
          <path d="M310 24v432M34 247h552M135 87l350 320M485 87 135 407" />
          <circle cx="310" cy="247" r="134" /><circle cx="310" cy="247" r="166" />
          <circle cx="310" cy="247" r="180" pathLength="144" stroke-dasharray=".18 .82" />
        </g>
        <g class="merry-chart-coasts">
          <path d="m20 149 14-8 7 1 7-9-2-10 11-5 5 4 9-6 11 3 3 8 15 4 8 12-6 9-15 7-5 15-17 6-15-10-9 3-8-8-12-1z" />
          <path d="m31 149 14-4 8-13 11 1 12-9 9 10 13 9-17 8-7 15-14 3-13-10z M48 149l12-5 15-13 8 11-15 9-6 9z" />
          <path d="m493 331 15-6 5-15 14 2 14-11 8 8 1 12 18 4 8 14-5 15-16 4-6 11-18-1-6-12-13 4-15-13z" />
          <path d="m503 336 13-5 5-13 11 4 11-12 3 17 18 7 4 9-15 4-9 12-12-9-13 2z M527 337l14-10 14 10-11 10z" />
          <path d="m42 336 5-9 14-4 11 6 3 14 13 7-5 15-20 1-9-10-14-8z M46 341l13-9 8 6 1 9 10 7-13 4z M565 200l13-13 13 4 8 16-9 8-17-4z" />
        </g>
        <path class="merry-chart-route" d="M0 190 60 214 95 272 55 315 146 389 281 373 393 337 475 292 552 267 590 219 620 218" />
        <g v-for="[x, y] in [[60, 214], [146, 389], [552, 267]]" :key="x" class="merry-chart-waypoint">
          <circle :cx="x" :cy="y" r="6" /><circle :cx="x" :cy="y" r="2" />
          <path :d="`M${x! - 9} ${y}h18M${x} ${y! - 9}v18`" />
        </g>
      </svg>
      <div class="merry-coordinates merry-coordinates-port">N 32°02′42″<br />E 118°36′54″</div>
      <div class="merry-coordinates merry-coordinates-starboard">COURSE 074°<br />GRAND LINE</div>
    </div>
    <canvas
      :key="canvasKey" ref="canvas" class="merry-canvas"
      :tabindex="failed || loading ? -1 : 0"
      :aria-hidden="failed || loading"
      aria-label="梅利号三维模型，可拖动旋转，方向键调整视角，加减键缩放"
      @keydown="onKey" @webglcontextlost="contextLost"
    ></canvas>
    <img v-if="loading || failed" class="merry-fallback" :src="base + 'dashboard/going-merry.webp'" alt="梅利号" />
    <div class="merry-hud">
      <div class="merry-identity">
        <h2><Anchor :size="15" /> GOING MERRY <span>· 梅利号</span></h2>
        <p v-if="meta"><LocateFixed :size="12" /> {{ meta.owner_location_name }}</p>
        <p v-if="meta" class="merry-voyage">第 <b class="dashboard-num">{{ formatNumber(meta.voyage_days) }}</b> 天</p>
      </div>
      <div v-if="stats.length" class="merry-status">
        <h3><Ship :size="19" aria-hidden="true" /> 舰船生态状态</h3>
        <p class="merry-status-ready"><i class="dashboard-beacon" aria-hidden="true"></i> 航行正常</p>
        <div v-for="stat in stats" :key="stat.label" class="merry-status-row" :aria-label="stat.label + ' ' + stat.value + '，' + stat.description">
          <span>{{ stat.label }}</span><strong class="dashboard-num">{{ stat.value }}</strong>
          <div class="merry-status-track" aria-hidden="true"><i :style="{ width: stat.progress + '%' }"></i></div>
        </div>
      </div>
      <p v-if="loading" class="merry-message" role="status"><LoaderCircle :size="14" class="dashboard-spin" /> 梅利号加载中</p>
      <p v-else-if="failed" class="merry-message">静态视图</p>
      <div class="merry-actions" aria-label="梅利号模型控制">
        <button v-if="failed" class="dashboard-tool" aria-label="重新加载梅利号" title="重新加载梅利号" @click="load"><RefreshCw :size="16" /></button>
        <template v-else>
          <button class="dashboard-tool" title="复位视角" aria-label="复位视角" :disabled="loading" @click="reset"><RotateCcw :size="16" /></button>
          <button class="dashboard-tool" title="缩小" aria-label="缩小梅利号" :disabled="loading" @click="zoom(1.15)"><Minus :size="16" /></button>
          <button class="dashboard-tool" title="放大" aria-label="放大梅利号" :disabled="loading" @click="zoom(.87)"><Plus :size="16" /></button>
          <label class="merry-rotate">
            <input v-model="cruising" type="checkbox" role="switch" :disabled="loading || reducedMotion" />
            <span>自动巡航</span>
          </label>
        </template>
      </div>
    </div>
  </section>
</template>
