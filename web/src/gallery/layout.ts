import { artifacts, posterStartZ, type MuseumArtifact } from "./artifacts";
import type { HallLayout } from "./types";
export type { HallLayout } from "./types";
export type Point = { x: number; z: number };
const bayLength = 3.8,
  corridorStartZ = posterStartZ - bayLength / 2;
export function createLayout(count: number): HallLayout {
  const characterCount = Math.min(40, Math.max(0, Math.floor(count)));
  const bays = Math.max(3, Math.ceil(characterCount / 2));
  return {
    rotundaRadius: 11.2,
    rotundaCenterZ: 0,
    corridorStartZ,
    corridorHalfWidth: 3.55,
    bayLength,
    bays,
    minZ: -11.2,
    maxZ: corridorStartZ + bays * bayLength,
    characterCount,
  };
}
export function exhibitPosition(index: number) {
  const side = index % 2 ? 1 : -1;
  return { side, x: side * 3.27, z: posterStartZ + Math.floor(index / 2) * bayLength };
}
export const columns = Array.from({ length: 12 }, (_, index) => {
  const angle = ((index + 0.5) * Math.PI) / 6;
  return { angle, x: 10.86 * Math.sin(angle), z: 10.86 * Math.cos(angle) };
});
export function artifactView(item: MuseumArtifact) {
  const distance = item.width / 2 + 1.95;
  return {
    x: item.x + Math.sin(item.displayYaw) * distance,
    z: item.z + Math.cos(item.displayYaw) * distance,
  };
}
export function isWalkable(x: number, z: number, hall: HallLayout) {
  const wing = z >= 9.8 && z <= hall.maxZ - 0.55 && Math.abs(x) <= (z < 11.45 ? 2.14 : 2.86);
  if (!wing && !(Math.hypot(x, z) <= 10.32)) return false;
  return (
    !columns.some((post) => Math.hypot(x - post.x, z - post.z) < 0.88) &&
    !artifacts.some((item) => Math.hypot(x - item.x, z - item.z) < item.width / 2 + 0.53)
  );
}
export function projectPoint(x: number, z: number, hall: HallLayout): Point {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { x: 0, z: 5 };
  if (isWalkable(x, z, hall)) return { x, z };
  const scale = Math.min(1, 10.28 / Math.hypot(x, z));
  const room = { x: x * scale, z: z * scale },
    wing = { x: Math.min(2.1, Math.max(-2.1, x)), z: Math.max(10, Math.min(hall.maxZ - 0.6, z)) };
  const distance = (point: Point) => Math.hypot(x - point.x, z - point.z);
  const target = distance(room) < distance(wing) ? room : wing;
  for (const obstacle of [
    ...artifacts.map((item) => ({ ...item, radius: item.width / 2 + 0.56 })),
    ...columns.map((post) => ({ ...post, radius: 0.91 })),
  ]) {
    const dx = target.x - obstacle.x,
      dz = target.z - obstacle.z;
    if (Math.hypot(dx, dz) < obstacle.radius) {
      const angle = Math.atan2(dx, dz);
      target.x = obstacle.x + Math.sin(angle) * obstacle.radius;
      target.z = obstacle.z + Math.cos(angle) * obstacle.radius;
    }
  }
  return isWalkable(target.x, target.z, hall) ? target : { x: 0, z: 5 };
}

export function route(start: Point, end: Point, hall: HallLayout) {
  const distance = (first: Point, last: Point) => Math.hypot(last.x - first.x, last.z - first.z);
  function clear(first: Point, last: Point) {
    const steps = Math.ceil(distance(first, last) * 12);
    if (!Number.isSafeInteger(steps)) return false;
    for (let step = 1; step < steps; step++) {
      const fraction = step / steps;
      if (
        !isWalkable(first.x + (last.x - first.x) * fraction, first.z + (last.z - first.z) * fraction, hall)
      )
        return false;
    }
    return true;
  }
  if (clear(start, end)) return [start, end];
  const nodes = [
    start,
    end,
    { x: 0, z: 10 },
    { x: 0, z: 12 },
    ...artifacts.flatMap((item) =>
      Array.from({ length: 12 }, (_, index) => {
        const angle = (index * Math.PI) / 6,
          radius = item.width / 2 + 0.72;
        return { x: item.x + Math.sin(angle) * radius, z: item.z + Math.cos(angle) * radius };
      }),
    ),
  ];
  const costs = nodes.map(() => Infinity),
    previous: number[] = [],
    closed = new Set<number>();
  costs[0] = 0;
  while (closed.size < nodes.length) {
    let current = -1,
      best = Infinity;
    nodes.forEach((node, index) => {
      const cost = costs[index] + distance(node, end);
      if (!closed.has(index) && cost < best) {
        current = index;
        best = cost;
      }
    });
    if (current < 0) return [start];
    if (current === 1) break;
    closed.add(current);
    nodes.forEach((node, index) => {
      if (closed.has(index)) return;
      const cost = costs[current] + distance(nodes[current], node);
      if (cost < costs[index] && clear(nodes[current], node)) {
        costs[index] = cost;
        previous[index] = current;
      }
    });
  }
  const path = [end];
  for (let index = 1; index !== 0;) {
    if (previous[index] === undefined || path.length >= nodes.length) return [start];
    index = previous[index];
    path.unshift(nodes[index]);
  }
  return path;
}
