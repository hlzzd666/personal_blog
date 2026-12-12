import * as THREE from "three";
import { artifactView, isWalkable, projectPoint, route, type HallLayout, type Point } from "../layout";
import type { GallerySceneCallbacks, TourMode } from "../types";
import type { ArtifactShowcase } from "../scene/ArtifactShowcase";

type Display = ArtifactShowcase["displays"][number];
const eye = 1.68;
const north = new THREE.Vector3(0, 1.69, 0);
export class CameraController {
  readonly keys = new Set<string>();
  mode: TourMode = "landing";
  inspected: Display | null = null;
  guided: Display | null = null;
  autoRotate = false;
  lightAngle = 0.62;
  private saved?: { position: THREE.Vector3; rotation: THREE.Quaternion };
  private orbit = new THREE.Spherical();
  private flight?: {
    curve: THREE.Curve<THREE.Vector3>;
    from: THREE.Quaternion;
    to: THREE.Quaternion;
    duration: number;
    elapsed: number;
  };
  private phase = 0;
  private stop = -1;
  private pause = 0;
  private step = 0;
  private zoom = 1;
  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private hall: HallLayout,
    private displays: Display[],
    private reduced: boolean,
    private callbacks: GallerySceneCallbacks,
  ) {
    camera.rotation.order = "YXZ";
    camera.position.copy(this.panorama());
    camera.lookAt(0, 3.83, 0);
  }
  private panorama() {
    return new THREE.Vector3(
      9.87 * Math.sin(this.phase),
      4.65 + 0.32 * Math.sin(this.phase * 3),
      9.87 * Math.cos(this.phase),
    );
  }
  private change(mode: TourMode) {
    const previous = this.mode;
    this.mode = mode;
    this.flight = undefined;
    this.keys.clear();
    this.guided = null;
    if (mode !== "inspect") {
      this.inspected = null;
      this.saved = undefined;
      if (previous === "inspect") this.callbacks.onInspectChange?.(null);
    }
    if (previous !== mode) {
      this.callbacks.onModeChange?.(mode);
      if (previous === "guided" || mode === "guided")
        this.callbacks.onAutoCruiseChange?.(mode === "guided");
    }
  }
  private fly(
    destination: THREE.Vector3,
    look?: THREE.Vector3,
    duration = 1.1,
    rotation?: THREE.Quaternion,
  ) {
    const origin = this.camera.position.clone();
    const points = route(origin, destination, this.hall);
    const way = points.map(
      (point, index) =>
        new THREE.Vector3(
          point.x,
          THREE.MathUtils.lerp(origin.y, destination.y, index / (points.length - 1)),
          point.z,
        ),
    );
    if (way.length === 2) {
      const mid = origin.clone().lerp(destination, 0.5);
      mid.y += Math.min(0.56, origin.distanceTo(destination) * 0.085);
      way.splice(1, 0, mid);
    }
    const spline = new THREE.CatmullRomCurve3(way);
    let curve: THREE.Curve<THREE.Vector3> = spline;
    if (
      spline
        .getSpacedPoints(Math.ceil(spline.getLength() * 14) + 1)
        .some((point) => !isWalkable(point.x, point.z, this.hall))
    ) {
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let index = 1; index < way.length; index++)
        path.add(new THREE.LineCurve3(way[index - 1], way[index]));
      curve = path;
    }
    const from = this.camera.quaternion.clone();
    const to =
      rotation ??
      (look
        ? new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().lookAt(destination, look, this.camera.up),
          )
        : from);
    this.flight = { curve, from, to, elapsed: 0, duration: this.reduced ? 0.001 : duration };
  }
  landing() {
    this.change("landing");
    this.fly(this.panorama(), new THREE.Vector3(0, 3.83, 0));
  }
  explore() {
    this.change("explore");
    this.fly(new THREE.Vector3(0, eye, 5.35), north);
  }
  go(point: Point, look?: THREE.Vector3, walk = false) {
    this.change("explore");
    const { x, z } = projectPoint(point.x, point.z, this.hall);
    const destination = new THREE.Vector3(x, eye, z);
    this.fly(
      destination,
      look,
      walk ? Math.max(0.28, this.camera.position.distanceTo(destination) / 3.7) : 1.14,
    );
  }
  cancel() {
    if (this.mode === "guided") this.change("explore");
    if (this.mode === "explore") this.flight = undefined;
  }
  cruise() {
    this.change("guided");
    this.stop = -1;
    this.pause = 0;
  }
  private advance() {
    const order = [0, 3, 1, 5, 2, 4];
    const index = this.stop++;
    this.guided = this.displays[order[index]] ?? null;
    if (index < 0) this.fly(new THREE.Vector3(0, 2.8, 6.6), new THREE.Vector3(0, 3.2, -1), 2.6);
    else if (this.guided) {
      const { x, z } = artifactView(this.guided.item);
      this.fly(new THREE.Vector3(x, 1.94, z), this.guided.center, 3.6);
    } else if (index === 6)
      this.fly(new THREE.Vector3(0, eye, 10), new THREE.Vector3(0, 2, this.hall.maxZ), 3.5);
    else if (index === 7)
      this.fly(
        new THREE.Vector3(0, eye, this.hall.maxZ - 2),
        new THREE.Vector3(0, 2, this.hall.maxZ),
        this.hall.bays * 2.2,
      );
    else this.change("explore");
    this.pause = index < 0 ? 1 : 2.45;
  }
  inspect(display: Display) {
    this.saved ??= { position: this.camera.position.clone(), rotation: this.camera.quaternion.clone() };
    this.change("inspect");
    this.inspected = display;
    this.reset();
    this.callbacks.onInspectChange?.(display.item);
  }
  reset() {
    if (!this.inspected) return;
    const { item, center } = this.inspected;
    this.zoom = item.inspectDistance;
    this.orbit.set(this.zoom, 1.29, item.displayYaw);
    this.fly(this.orbitPosition(), center, 0.84);
  }
  private orbitPosition() {
    const { center, item } = this.inspected!;
    const offset = new THREE.Vector3().setFromSpherical(this.orbit);
    const minimum = item.width / 2 + 0.56;
    let radius = Math.max(minimum, Math.hypot(offset.x, offset.z));
    const point = center.clone();
    point.y += offset.y;
    do {
      point.x = center.x + Math.sin(this.orbit.theta) * radius;
      point.z = center.z + Math.cos(this.orbit.theta) * radius;
      radius -= 0.035;
    } while (radius >= minimum && !isWalkable(point.x, point.z, this.hall));
    return point;
  }
  exit() {
    const saved = this.saved;
    if (!saved) return;
    this.change("explore");
    this.fly(saved.position, undefined, 0.88, saved.rotation);
  }
  scroll(delta: number) {
    if (this.inspected)
      this.zoom = THREE.MathUtils.clamp(
        this.zoom * Math.exp(delta * 0.001),
        this.inspected.item.width / 2 + 0.64,
        4.5,
      );
  }
  turn(dx: number, dy: number) {
    this.cancel();
    if (this.inspected) {
      this.orbit.theta -= dx * 0.006;
      this.orbit.phi = THREE.MathUtils.clamp(this.orbit.phi - dy * 0.006, 0.42, 1.61);
      this.autoRotate = false;
      return;
    }
    if (this.mode !== "explore") return;
    this.camera.rotation.y -= dx * 0.003;
    this.camera.rotation.x = THREE.MathUtils.clamp(this.camera.rotation.x - dy * 0.003, -1.38, 1.38);
    this.camera.rotation.z = 0;
  }
  update(delta: number) {
    const camera = this.camera;
    const inspectFov = THREE.MathUtils.radToDeg(2 * Math.atan(0.59 / Math.min(1, camera.aspect)));
    const targetFov =
      this.mode === "landing" ? 74 : this.inspected ? Math.min(112, Math.max(62, inspectFov)) : 62;
    const fov = THREE.MathUtils.damp(camera.fov, targetFov, this.reduced ? 1000 : 5, delta);
    if (Math.abs(fov - camera.fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (this.flight) {
      const flight = this.flight;
      flight.elapsed += delta;
      const fraction = THREE.MathUtils.smoothstep(flight.elapsed, 0, flight.duration);
      camera.position.copy(flight.curve.getPointAt(fraction));
      camera.quaternion.slerpQuaternions(flight.from, flight.to, fraction);
      if (fraction >= 1) this.flight = undefined;
    } else if (this.mode === "landing") {
      if (!this.reduced) this.phase += delta * 0.046;
      camera.position.copy(this.panorama());
      camera.lookAt(0, 3.83, 0);
    } else if (this.inspected) {
      if (this.autoRotate && !this.reduced) this.orbit.theta += delta * 0.31;
      this.orbit.radius = THREE.MathUtils.damp(this.orbit.radius, this.zoom, 8, delta);
      camera.position.copy(this.orbitPosition());
      camera.lookAt(this.inspected.center);
    } else if (this.mode === "guided") {
      this.pause -= delta;
      if (this.pause <= 0) this.advance();
    } else {
      const down = (...codes: string[]) => Number(codes.some((code) => this.keys.has(code)));
      const movement = new THREE.Vector3(
        down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"),
        0,
        down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp"),
      )
        .normalize()
        .applyAxisAngle(camera.up, camera.rotation.y)
        .multiplyScalar(delta * (down("ShiftLeft", "ShiftRight") ? 5.6 : 3));
      const position = camera.position;
      if (isWalkable(position.x + movement.x, position.z, this.hall)) position.x += movement.x;
      if (isWalkable(position.x, position.z + movement.z, this.hall)) position.z += movement.z;
      this.step += movement.length() * 3.1;
      position.y = THREE.MathUtils.damp(
        position.y,
        eye + (this.reduced || !movement.lengthSq() ? 0 : Math.sin(this.step) * 0.035),
        9,
        delta,
      );
      camera.rotation.z = THREE.MathUtils.damp(camera.rotation.z, 0, 9, delta);
    }
    camera.updateMatrixWorld();
  }
}
