<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

withDefaults(
  defineProps<{
    headingLabel?: string;
  }>(),
  {
    headingLabel: "N · 000°",
  },
);

const containerRef = ref<HTMLElement | null>(null);
const webglReady = ref(false);
const headingDeg = ref(0);

let cleanupScene: (() => void) | null = null;
let mounted = false;

onMounted(() => {
  mounted = true;
  const host = containerRef.value;
  if (!host) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) {
    return;
  }

  void initCompassScene(host);
});

onBeforeUnmount(() => {
  mounted = false;
  cleanupScene?.();
  cleanupScene = null;
});

async function initCompassScene(host: HTMLElement) {
  let THREE: typeof import("three");
  try {
    THREE = await import("three");
  } catch {
    return;
  }
  if (!mounted || !host.isConnected) return;

  let renderer: import("three").WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
  } catch {
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const canvas = renderer.domElement;
  canvas.className = "compass-webgl-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  camera.position.set(0, 0.16, 7.15);

  // 航海黄铜与深海漫反射三点布光
  const ambientLight = new THREE.AmbientLight(0xd9e8e4, 0.65);
  scene.add(ambientLight);

  const keyLight = new THREE.DirectionalLight(0xffe1a8, 2.4);
  keyLight.position.set(3.8, 5.2, 4.6);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7be0d3, 1.45);
  rimLight.position.set(-4.5, -2.0, 2.5);
  scene.add(rimLight);

  const warmGlow = new THREE.PointLight(0xf7c951, 2.0, 12, 1.8);
  warmGlow.position.set(0, 0.4, 2.4);
  scene.add(warmGlow);

  // 共享材质：拉丝黄铜、深海搪瓷、珊瑚航标、海玻璃穹顶
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe6be68,
    metalness: 0.86,
    roughness: 0.24,
  });
  const agedBrassMat = new THREE.MeshStandardMaterial({
    color: 0xa67c37,
    metalness: 0.78,
    roughness: 0.36,
  });
  const deepEnamelMat = new THREE.MeshStandardMaterial({
    color: 0x071a26,
    metalness: 0.25,
    roughness: 0.42,
  });
  const coralMat = new THREE.MeshStandardMaterial({
    color: 0xe66f52,
    emissive: 0x702112,
    emissiveIntensity: 0.5,
    metalness: 0.35,
    roughness: 0.28,
  });
  const seaGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ce3d8,
    metalness: 0.05,
    roughness: 0.08,
    transmission: 0.55,
    transparent: true,
    opacity: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const instrumentGroup = new THREE.Group();
  scene.add(instrumentGroup);

  // 1. 外层平衡环（带方向刻度柱）
  const outerRingGroup = new THREE.Group();
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.075, 24, 96), brassMat);
  outerRingGroup.add(outerRing);

  const outerBezel = new THREE.Mesh(new THREE.TorusGeometry(1.64, 0.025, 16, 80), agedBrassMat);
  outerRingGroup.add(outerBezel);

  // 36 枚黄铜刻度齿
  const tickMajorGeo = new THREE.BoxGeometry(0.036, 0.14, 0.045);
  const tickMinorGeo = new THREE.BoxGeometry(0.018, 0.075, 0.03);
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    const isCardinal = i % 9 === 0;
    const tick = new THREE.Mesh(
      isCardinal ? tickMajorGeo : tickMinorGeo,
      isCardinal ? coralMat : brassMat,
    );
    const radius = isCardinal ? 1.54 : 1.57;
    tick.position.set(Math.sin(angle) * radius, Math.cos(angle) * radius, 0.04);
    tick.rotation.z = -angle;
    outerRingGroup.add(tick);
  }
  instrumentGroup.add(outerRingGroup);

  // 2. 内层子午旋转环（倾斜轨道）
  const meridianRing = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.028, 16, 72), agedBrassMat);
  meridianRing.rotation.x = Math.PI * 0.18;
  instrumentGroup.add(meridianRing);

  // 3. 深海珐琅表盘底面 + 细同心圆刻度
  const dialDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.46, 0.12, 64), deepEnamelMat);
  dialDisc.rotation.x = Math.PI / 2;
  dialDisc.position.z = -0.1;
  instrumentGroup.add(dialDisc);

  const innerTrack = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.012, 12, 64), brassMat);
  innerTrack.position.z = -0.02;
  instrumentGroup.add(innerTrack);

  // 4. 罗盘指针组件（珊瑚红北针 + 黄铜南针）
  const needleGroup = new THREE.Group();
  needleGroup.position.z = 0.08;

  const northNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.05, 4), coralMat);
  northNeedle.position.y = 0.52;
  northNeedle.scale.set(1, 1, 0.35);
  needleGroup.add(northNeedle);

  const southNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.95, 4), brassMat);
  southNeedle.position.y = -0.47;
  southNeedle.rotation.z = Math.PI;
  southNeedle.scale.set(1, 1, 0.35);
  needleGroup.add(southNeedle);

  const centerCap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 24), brassMat);
  centerCap.scale.set(1, 1, 0.65);
  needleGroup.add(centerCap);

  instrumentGroup.add(needleGroup);

  // 5. 海玻璃穹顶罩与环绕星尘粒子
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.42, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.45),
    seaGlassMat,
  );
  dome.rotation.x = Math.PI / 2;
  dome.position.z = -0.04;
  dome.scale.set(1, 1, 0.42);
  instrumentGroup.add(dome);

  const starCount = 28;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = (i / starCount) * Math.PI * 2;
    const r = 1.95 + (i % 4) * 0.16;
    starPositions[i * 3] = Math.cos(a) * r;
    starPositions[i * 3 + 1] = Math.sin(a) * r;
    starPositions[i * 3 + 2] = ((i % 5) - 2) * 0.22;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xf7d57e,
    size: 0.055,
    transparent: true,
    opacity: 0.72,
  });
  const starField = new THREE.Points(starGeo, starMat);
  instrumentGroup.add(starField);

  // 响应式尺寸同步
  const resize = () => {
    const width = Math.max(host.clientWidth, 160);
    const height = Math.max(host.clientHeight, 160);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  resize();

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  // 指针交互：仅在精细指针设备响应，平滑阻尼
  const pointer = { x: 0, y: 0, active: false };
  const smooth = { x: 0, y: 0, needleAngle: 0.35 };

  const handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    pointer.active = true;
  };
  const handlePointerLeave = () => {
    pointer.active = false;
  };

  host.addEventListener("pointermove", handlePointerMove, { passive: true });
  host.addEventListener("pointerleave", handlePointerLeave, { passive: true });

  // 离屏与隐藏标签页自动暂停渲染，避免后台能耗
  let isVisible = true;
  let rafId: number | undefined;
  let lastHeadingTick = 0;

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      isVisible = entries.some((entry) => entry.isIntersecting);
      if (isVisible && !document.hidden && rafId === undefined) {
        rafId = window.requestAnimationFrame(animate);
      }
    },
    { threshold: 0.05 },
  );
  intersectionObserver.observe(host);

  const handleVisibility = () => {
    if (!document.hidden && isVisible && rafId === undefined) {
      rafId = window.requestAnimationFrame(animate);
    }
  };
  document.addEventListener("visibilitychange", handleVisibility);

  const startTime = performance.now();

  const animate = (now: number) => {
    rafId = undefined;
    if (!mounted || !isVisible || document.hidden) return;

    const elapsed = (now - startTime) * 0.001;
    const targetX = pointer.active ? pointer.x * 0.42 : Math.sin(elapsed * 0.55) * 0.16;
    const targetY = pointer.active ? pointer.y * 0.36 : Math.cos(elapsed * 0.42) * 0.12;

    smooth.x += (targetX - smooth.x) * 0.06;
    smooth.y += (targetY - smooth.y) * 0.06;

    instrumentGroup.rotation.y = smooth.x;
    instrumentGroup.rotation.x = -smooth.y + 0.14;
    instrumentGroup.position.y = 0.08 + Math.sin(elapsed * 1.1) * 0.05;

    meridianRing.rotation.y = elapsed * 0.32;
    meridianRing.rotation.x = Math.PI * 0.22 + Math.sin(elapsed * 0.6) * 0.12;
    starField.rotation.z = -elapsed * 0.08;

    const desiredNeedle = pointer.active
      ? Math.atan2(-pointer.x, pointer.y)
      : Math.sin(elapsed * 0.72) * 0.52 + Math.cos(elapsed * 0.31) * 0.22;

    // 最短角差插值，防止跨越 ±π 时指针反转
    let diff = desiredNeedle - smooth.needleAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    smooth.needleAngle += diff * 0.075;
    needleGroup.rotation.z = smooth.needleAngle;

    if (now - lastHeadingTick > 140) {
      const normalized = (((-smooth.needleAngle * 180) / Math.PI) % 360 + 360) % 360;
      headingDeg.value = Math.round(normalized);
      lastHeadingTick = now;
    }

    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(animate);
  };

  webglReady.value = true;
  rafId = window.requestAnimationFrame(animate);

  cleanupScene = () => {
    if (rafId !== undefined) {
      window.cancelAnimationFrame(rafId);
      rafId = undefined;
    }
    document.removeEventListener("visibilitychange", handleVisibility);
    host.removeEventListener("pointermove", handlePointerMove);
    host.removeEventListener("pointerleave", handlePointerLeave);
    resizeObserver.disconnect();
    intersectionObserver.disconnect();

    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    renderer.dispose();
    if (canvas.parentNode === host) {
      host.removeChild(canvas);
    }
    webglReady.value = false;
  };
}
</script>

<template>
  <div ref="containerRef" class="voyage-compass-stage" role="img" :aria-label="`交互式航海记录指针，当前航向 ${headingDeg} 度`">
    <svg
      v-if="!webglReady"
      class="compass-fallback-svg"
      viewBox="0 0 220 220"
      aria-hidden="true"
    >
      <circle cx="110" cy="110" r="96" fill="rgba(7, 26, 38, 0.88)" stroke="rgba(230, 190, 104, 0.65)" stroke-width="2" />
      <circle cx="110" cy="110" r="78" fill="none" stroke="rgba(135, 210, 199, 0.25)" stroke-dasharray="3 6" stroke-width="1.2" />
      <circle cx="110" cy="110" r="52" fill="none" stroke="rgba(230, 190, 104, 0.28)" stroke-width="1" />
      <polygon points="110,32 120,110 110,122 100,110" fill="#e66f52" />
      <polygon points="110,188 120,110 110,98 100,110" fill="#e6be68" />
      <circle cx="110" cy="110" r="8" fill="#f3edda" stroke="#071a26" stroke-width="2" />
    </svg>

    <div class="compass-hud-top" aria-hidden="true">
      <span class="compass-hud-tag">LOG POSE</span>
      <span class="compass-hud-deg">{{ String(headingDeg).padStart(3, "0") }}°</span>
    </div>
    <div class="compass-hud-bottom" aria-hidden="true">
      <span>{{ headingLabel }}</span>
    </div>
  </div>
</template>

<style scoped>
.voyage-compass-stage {
  position: relative;
  width: 100%;
  height: 15.5rem;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 6px;
  background:
    radial-gradient(circle at 50% 48%, rgba(240, 193, 98, 0.14), rgba(135, 210, 199, 0.06) 44%, rgba(6, 22, 33, 0.72) 76%),
    repeating-linear-gradient(90deg, rgba(135, 210, 199, 0.04) 0 1px, transparent 1px 28px),
    repeating-linear-gradient(0deg, rgba(135, 210, 199, 0.04) 0 1px, transparent 1px 28px);
  border: 1px solid rgba(230, 190, 104, 0.22);
  cursor: crosshair;
}

.voyage-compass-stage :deep(.compass-webgl-canvas) {
  display: block;
  width: 100%;
  height: 100%;
}

.compass-fallback-svg {
  width: 12.25rem;
  height: 12.25rem;
  filter: drop-shadow(0 0.75rem 1.8rem rgba(0, 0, 0, 0.45));
}

.compass-hud-top,
.compass-hud-bottom {
  position: absolute;
  left: 0.8rem;
  right: 0.8rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
  font-family: "IBM Plex Mono", monospace;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.compass-hud-top {
  top: 0.65rem;
  color: rgba(240, 193, 98, 0.82);
}

.compass-hud-deg {
  color: #f6ebd4;
  font-variant-numeric: tabular-nums;
}

.compass-hud-bottom {
  bottom: 0.48rem;
  justify-content: center;
  color: rgba(135, 210, 199, 0.84);
  font-size: 0.66rem;
}

.compass-hud-bottom span {
  padding: 0.12rem 0.55rem;
  border-radius: 4px;
  background: rgba(6, 21, 32, 0.72);
  border: 1px solid rgba(135, 210, 199, 0.18);
}

@media (max-width: 680px) {
  .voyage-compass-stage {
    height: 13.5rem;
  }
}
</style>
