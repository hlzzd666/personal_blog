<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = defineProps<{ reducedMotion: boolean }>();
const canvas = ref<HTMLCanvasElement>();
const grid = document.createElement("canvas");
const stars = Array.from({ length: 78 }, () => ({
  x: Math.random(), y: Math.random(), phase: Math.random() * Math.PI * 2,
  size: .35 + Math.random() * .9, speed: 2 + Math.random() * 5, gold: Math.random() < .24,
}));
let context: CanvasRenderingContext2D | null | undefined;
let observer: ResizeObserver | undefined;
let width = 0;
let height = 0;
let ratio = 1;
let frame = 0;
let lastDraw = 0;

function drawGrid() {
  const ctx = grid.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(93, 184, 181, .055)";
  ctx.beginPath();
  for (let x = 0.5; x < width; x += 32) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = 0.5; y < height; y += 32) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  ctx.strokeStyle = "rgba(135, 210, 199, .15)";
  ctx.beginPath();
  for (let x = 0.5; x < width; x += 128) {
    for (let y = 0.5; y < height; y += 128) {
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 3, y);
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x, y + 3);
    }
  }
  ctx.stroke();

  const waypoints = [[0, .46], [.16, .59], [.37, .45], [.56, .36], [.73, .53], [.91, .43], [1, .22]];
  ctx.setLineDash([3, 7]);
  ctx.strokeStyle = "rgba(226, 188, 116, .42)";
  ctx.beginPath();
  ctx.moveTo(0, height * .46);
  for (const [x, y] of waypoints.slice(1)) ctx.lineTo(x! * width, y! * height);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [x, y] of waypoints.slice(1, -1)) {
    ctx.beginPath();
    ctx.arc(x! * width, y! * height, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function paint(time: number) {
  if (!context || !width || !height) return;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, grid.width, grid.height);
  context.drawImage(grid, 0, 0);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  for (const star of stars) {
    context.fillStyle = star.gold ? "#ffd875" : "#5ff7df";
    context.globalAlpha = .16 + .48 * (.5 + .5 * Math.sin(time * .85 + star.phase));
    context.beginPath();
    context.arc(star.x * width, (star.y * height + time * star.speed) % height, star.size, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

function animate(now: number) {
  if (now - lastDraw >= 1000 / 24) {
    paint(now / 1000);
    lastDraw = now;
  }
  frame = requestAnimationFrame(animate);
}

function syncMotion() {
  cancelAnimationFrame(frame);
  if (document.hidden) return;
  paint(0);
  if (!props.reducedMotion) frame = requestAnimationFrame(animate);
}

function resize() {
  if (!canvas.value) return;
  width = canvas.value.clientWidth;
  height = canvas.value.clientHeight;
  ratio = Math.min(window.devicePixelRatio, 1.5);
  grid.width = canvas.value.width = Math.round(width * ratio);
  grid.height = canvas.value.height = Math.round(height * ratio);
  drawGrid();
  syncMotion();
}

watch(() => props.reducedMotion, syncMotion);

onMounted(() => {
  if (!canvas.value) return;
  context = canvas.value.getContext("2d");
  if (!context) return;
  observer = new ResizeObserver(resize);
  observer.observe(canvas.value);
  document.addEventListener("visibilitychange", syncMotion);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer?.disconnect();
  document.removeEventListener("visibilitychange", syncMotion);
  grid.width = grid.height = 0;
  context = null;
});
</script>

<template>
  <canvas ref="canvas" class="dashboard-ambient" aria-hidden="true"></canvas>
</template>
