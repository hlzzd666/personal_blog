import * as THREE from "three";
import type { GalleryCharacter, GalleryChapter } from "../api/gallery";
import { artifacts, type MuseumArtifact } from "./artifacts";
import { artifactView, createLayout, projectPoint } from "./layout";
import { RenderPipeline } from "./engine/RenderPipeline";
import { CameraController } from "./engine/CameraController";
import { MuseumAmbience } from "./engine/MuseumAmbience";
import { MuseumMaterials, Resources } from "./materials/MuseumMaterials";
import { buildRotunda } from "./scene/RotundaArchitecture";
import { PortraitCorridor } from "./scene/PortraitCorridor";
import { ArtifactShowcase } from "./scene/ArtifactShowcase";
import { OceanSky } from "./shaders/OceanSkyShader";
import { atmosphere, focusRing } from "./shaders/AtmosphereShaders";
import type {
  AtmospherePreset,
  QualityPreset,
  GallerySceneCallbacks,
  ControlMode,
  GalleryZoneId,
  WaypointTarget,
  HallLayout,
} from "./types";
export type * from "./types";

const zones = { overview: "星穹全景", rotunda: "中央海穹圆厅", portraits: "伟大航路人物弧廊" };
const mapArtifacts = artifacts.map(({ id, title, x, z }) => ({ id, title, x, z }));
type Frame = PortraitCorridor["frames"][number];
export class GalleryScene {
  readonly ready: Promise<void>;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(74, 1, 0.045, 480);
  private resources = new Resources();
  private pipeline: RenderPipeline;
  private sky: OceanSky;
  private astrolabe: THREE.Group;
  private hall: HallLayout;
  private gallery: PortraitCorridor;
  private showcase: ArtifactShowcase;
  private controller: CameraController;
  private ambience = new MuseumAmbience();
  private observer: ResizeObserver;
  private events = new AbortController();
  private control: ControlMode = "drag";
  private preset: AtmospherePreset = "sunset";
  private sound = false;
  private running = true;
  private disposed = false;
  private frameId = 0;
  private last = 0;
  private time = 0;
  private reportAt = 0;
  private fps = 0;
  private dim = 1;
  private active: MuseumArtifact | null = null;
  private frame: Frame | null = null;
  private pointer = new THREE.Vector2();
  private ray = new THREE.Raycaster();
  private floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ripple = focusRing(0.42);
  private clickedAt = -2;
  private drag?: { x: number; y: number; moved: boolean };
  private wantsLock = false;
  private soundRequest = 0;
  constructor(
    container: HTMLElement,
    characters: GalleryCharacter[],
    private reducedMotion: boolean,
    private callbacks: GallerySceneCallbacks,
    chapters: GalleryChapter[] = [],
  ) {
    const visible = characters
      .filter((record) => record.is_visible !== false)
      .sort((left, right) => left.sort_order - right.sort_order)
      .slice(0, 40);
    this.hall = createLayout(visible.length);
    this.pipeline = new RenderPipeline(container, this.scene, this.camera);
    const mat = new MuseumMaterials();
    this.sky = new OceanSky(this.scene);
    atmosphere(this.scene, this.sky);
    this.astrolabe = buildRotunda(this.scene, mat);
    this.scene.add(this.ripple);
    this.gallery = new PortraitCorridor(this.scene, mat, this.hall, visible, chapters);
    let count = 0;
    this.showcase = new ArtifactShowcase(this.scene, mat, this.resources, (label) =>
      callbacks.onLoadProgress?.(++count / 7, label),
    );
    this.resources.track(this.scene);
    this.controller = new CameraController(
      this.camera,
      this.hall,
      this.showcase.displays,
      reducedMotion,
      callbacks,
    );
    this.observer = new ResizeObserver(this.pipeline.resize);
    this.observer.observe(container);
    this.listen();
    this.sync();
    this.ready = this.showcase.ready.then(() => {
      if (!this.disposed) this.pipeline.renderer.shadowMap.needsUpdate = true;
    });
  }
  enterExhibition(controlMode: ControlMode = "drag") {
    this.controller.explore();
    this.setControlMode(controlMode);
  }
  returnToLanding() {
    this.unlock();
    this.controller.landing();
  }
  private setLock(locked: boolean) {
    const mode = locked ? "pointer" : "drag";
    if (this.control !== mode) {
      this.control = mode;
      this.pointer.set(0, 0);
      this.controller.keys.clear();
      this.callbacks.onControlModeChange?.(mode);
      this.callbacks.onLockChange(locked);
    }
  }
  setControlMode(mode: ControlMode) {
    if (this.disposed) return;
    const canvas = this.pipeline.canvas;
    this.wantsLock = mode === "pointer";
    if (!this.wantsLock) {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      this.setLock(false);
      return;
    }
    if (document.pointerLockElement === canvas) return;
    try {
      canvas.requestPointerLock()?.catch(() => this.unlock());
    } catch {
      this.unlock();
    }
  }
  lock() {
    if (this.controller.mode === "landing") this.controller.explore();
    this.setControlMode("pointer");
  }
  unlock() {
    this.setControlMode("drag");
  }
  setRunning(value: boolean) {
    if (this.running === value || this.disposed) return;
    this.running = value;
    this.sync();
  }
  setAtmosphere(preset: AtmospherePreset) {
    this.preset = preset;
    this.sky.set(preset);
    this.callbacks.onAtmosphereChange?.(preset);
  }
  getAtmosphere() {
    return this.preset;
  }
  setQuality(preset: QualityPreset) {
    if (this.disposed || this.pipeline.quality === preset) return;
    this.pipeline.quality = preset;
    this.pipeline.resize();
    this.callbacks.onQualityChange?.(preset);
  }
  getQuality() {
    return this.pipeline.quality;
  }
  setAutoCruise(enabled: boolean) {
    if (enabled) {
      this.unlock();
      this.controller.cruise();
    } else if (this.controller.mode === "guided") this.controller.cancel();
  }
  teleportToArtifact(id: string) {
    const display = this.showcase.displays.find((record) => record.item.id === id);
    if (display) this.controller.go(artifactView(display.item), display.center);
  }
  teleportToCharacter(id: number) {
    const frame = this.gallery.frames.find((record) => record.character.id === id);
    if (frame) {
      const { x, z } = frame.group.position;
      this.controller.go({ x: Math.sign(x) * 0.67, z }, frame.group.position);
    }
  }
  teleportToZone(zone: GalleryZoneId) {
    if (zone === "overview") this.returnToLanding();
    else if (zone === "rotunda") this.controller.explore();
    else
      this.controller.go(
        { x: 0, z: this.hall.corridorStartZ + 0.7 },
        new THREE.Vector3(0, 2, this.hall.maxZ),
      );
  }
  teleportToWorldPoint(x: number, z: number) {
    this.controller.go({ x, z });
  }
  enterInspect(artifactId: string) {
    const display = this.showcase.displays.find((record) => record.item.id === artifactId);
    if (display) {
      this.unlock();
      this.controller.inspect(display);
    }
  }
  exitInspect() {
    this.controller.exit();
  }
  setInspectAutoRotate(enabled: boolean) {
    this.controller.autoRotate = enabled;
  }
  setInspectLightAngle(radians: number) {
    if (Number.isFinite(radians)) this.controller.lightAngle = radians;
  }
  resetInspectView() {
    this.controller.reset();
  }
  async setSoundEnabled(enabled: boolean) {
    if (this.disposed) return false;
    const request = ++this.soundRequest;
    if (!enabled) this.ambience.stop();
    const result = enabled && this.running && !document.hidden && (await this.ambience.start());
    if (request !== this.soundRequest || this.disposed) return false;
    this.sound = result;
    this.callbacks.onSoundChange?.(result);
    return result;
  }
  getWaypoints(): WaypointTarget[] {
    const targets: WaypointTarget[] = [
      { id: "overview", kind: "zone", label: zones.overview, subtitle: "俯瞰圆厅", x: 0, z: 9.87 },
      { id: "rotunda", kind: "zone", label: zones.rotunda, subtitle: "六件航海信物", x: 0, z: 5.35 },
      {
        id: "portraits",
        kind: "zone",
        label: zones.portraits,
        subtitle: `${this.hall.characterCount} 位人物`,
        x: 0,
        z: this.hall.corridorStartZ + 0.7,
      },
    ];
    for (const item of artifacts)
      targets.push({
        kind: "artifact",
        id: item.id,
        artifactId: item.id,
        label: item.title,
        subtitle: item.subtitle,
        ...artifactView(item),
      });
    for (const { group, character, slot } of this.gallery.frames)
      targets.push({
        kind: "character",
        id: `character-${character.id}`,
        characterId: character.id,
        chapterId: character.chapter_id,
        label: character.name,
        subtitle: character.epithet,
        slot,
        x: Math.sign(group.position.x) * 0.67,
        z: group.position.z,
      });
    return targets;
  }
  getResourceStats() {
    const { calls, triangles } = this.pipeline.renderer.info.render;
    return {
      geometries: this.resources.geometries.size,
      materials: this.resources.materials.size,
      textures: this.resources.textures.size + this.gallery.cache.size,
      drawCalls: calls,
      triangles,
      posterCacheSize: this.gallery.cache.size,
    };
  }
  private sync = () => {
    cancelAnimationFrame(this.frameId);
    this.last = 0;
    this.controller.keys.clear();
    this.drag = undefined;
    if (this.running && !document.hidden && !this.disposed) {
      this.frameId = requestAnimationFrame(this.tick);
      if (this.sound) void this.setSoundEnabled(true);
    } else {
      this.unlock();
      this.soundRequest++;
      this.ambience.stop();
    }
  };
  private locate(event: PointerEvent) {
    if (this.control === "pointer") return;
    const bounds = this.pipeline.canvas.getBoundingClientRect();
    this.pointer.set(
      (2 * (event.clientX - bounds.left)) / bounds.width - 1,
      1 - (2 * (event.clientY - bounds.top)) / bounds.height,
    );
  }
  private listen() {
    const canvas = this.pipeline.canvas,
      options = { signal: this.events.signal };
    document.addEventListener("visibilitychange", this.sync, options);
    document.addEventListener(
      "pointerlockchange",
      () => {
        const locked = document.pointerLockElement === canvas;
        if (locked && !this.wantsLock) document.exitPointerLock();
        else this.setLock(locked);
      },
      options,
    );
    document.addEventListener("pointerlockerror", () => this.unlock(), options);
    canvas.addEventListener(
      "webglcontextlost",
      () => this.callbacks.onUnavailable("图形上下文已丢失，请重新进入展馆"),
      options,
    );
    window.addEventListener(
      "blur",
      () => {
        this.controller.keys.clear();
        this.drag = undefined;
      },
      options,
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (
          !this.running ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          (event.target instanceof HTMLElement &&
            event.target.closest("input,textarea,select,[contenteditable=true],[role=dialog]"))
        )
          return;
        const { code } = event,
          controller = this.controller;
        if (controller.mode === "landing") return;
        if (controller.mode === "guided") controller.cancel();
        if (code === "Escape") {
          if (controller.inspected) this.exitInspect();
          else this.unlock();
          return;
        }
        if (event.repeat) return;
        if (/^Digit[1-6]$/.test(code)) {
          const id = artifacts[Number(code.slice(-1)) - 1].id;
          if (controller.inspected) this.enterInspect(id);
          else this.teleportToArtifact(id);
          return;
        }
        if (controller.inspected) {
          if (code === "ArrowRight" || code === "ArrowLeft")
            this.enterInspect(
              artifacts[
                (artifacts.indexOf(controller.inspected.item) + (code === "ArrowRight" ? 1 : 5)) % 6
              ].id,
            );
          return;
        }
        if (code === "KeyE") this.open();
        if (code === "KeyF" && this.active) this.enterInspect(this.active.id);
        if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(code)) {
          event.preventDefault();
          controller.cancel();
          controller.keys.add(code);
        }
      },
      options,
    );
    window.addEventListener("keyup", (event) => this.controller.keys.delete(event.code), options);
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.running || event.button !== 0 || this.controller.mode === "landing") return;
        this.controller.cancel();
        this.locate(event);
        this.drag = { x: event.clientX, y: event.clientY, moved: false };
        if (this.control === "drag") canvas.setPointerCapture(event.pointerId);
      },
      options,
    );
    canvas.addEventListener(
      "pointermove",
      (event) => {
        if (!this.running) return;
        this.locate(event);
        if (this.control === "pointer") this.controller.turn(event.movementX, event.movementY);
        else if (this.drag) {
          const dx = event.clientX - this.drag.x,
            dy = event.clientY - this.drag.y;
          if (this.drag.moved || Math.hypot(dx, dy) > 3) {
            this.controller.turn(dx, dy);
            this.drag = { x: event.clientX, y: event.clientY, moved: true };
          }
        }
      },
      options,
    );
    canvas.addEventListener(
      "pointercancel",
      () => {
        this.drag = undefined;
      },
      options,
    );
    canvas.addEventListener(
      "pointerup",
      (event) => {
        const click = this.drag && !this.drag.moved;
        this.drag = undefined;
        if (!click || this.controller.mode !== "explore") return;
        this.locate(event);
        this.pick();
        if (this.active || this.frame) this.open();
        else if (this.control === "drag") {
          const hit = this.ray.ray.intersectPlane(this.floor, new THREE.Vector3());
          if (hit) {
            const point = projectPoint(hit.x, hit.z, this.hall);
            this.ripple.position.set(point.x, 0.025, point.z);
            this.clickedAt = performance.now();
            this.controller.go(point, undefined, true);
          }
        }
      },
      options,
    );
    canvas.addEventListener(
      "wheel",
      (event) => {
        if (this.controller.inspected) {
          event.preventDefault();
          this.controller.scroll(event.deltaY);
        }
      },
      { ...options, passive: false },
    );
  }
  private open() {
    if (this.frame) this.callbacks.onOpenCharacter(this.frame.character, this.frame.slot);
    else if (this.active) {
      if (this.callbacks.onOpenArtifact) this.callbacks.onOpenArtifact(this.active);
      else this.enterInspect(this.active.id);
    }
  }
  private throughPortal(point: THREE.Vector3) {
    const { x, z } = this.camera.position;
    const door = 10.52;
    if ((z - door) * (point.z - door) >= 0) return true;
    return Math.abs(x + ((point.x - x) * (door - z)) / (point.z - z)) < 2.33;
  }
  private pick() {
    const controller = this.controller;
    let item = controller.inspected?.item ?? controller.guided?.item ?? null,
      frame: Frame | null = null;
    if (controller.mode === "explore") {
      this.ray.setFromCamera(this.pointer, this.camera);
      let nearest = this.control === "pointer" ? 5 : Infinity;
      const bounds = new THREE.Box3(),
        hit = new THREE.Vector3();
      for (const display of this.showcase.displays) {
        const { x, z, width, height } = display.item;
        const radius = width / 2 + 0.24;
        bounds.min.set(x - radius, 0, z - radius);
        bounds.max.set(x + radius, height, z + radius);
        if (!this.ray.ray.intersectBox(bounds, hit) || hit.distanceTo(this.camera.position) >= nearest)
          continue;
        const surface = this.ray.intersectObjects([display.base, display.stand], true)[0];
        if (surface && surface.distance < nearest && this.throughPortal(surface.point)) {
          nearest = surface.distance;
          item = display.item;
        }
      }
      for (const record of this.gallery.frames) {
        const { x, y, z } = record.group.position;
        bounds.min.set(x - 0.13, y - 1.65, z - 1.03);
        bounds.max.set(x + 0.13, y + 1.35, z + 1.03);
        if (
          this.ray.ray.intersectBox(bounds, hit) &&
          this.throughPortal(hit) &&
          hit.distanceTo(this.camera.position) < nearest
        ) {
          nearest = hit.distanceTo(this.camera.position);
          item = null;
          frame = record;
        }
      }
    }
    if (this.active !== item) {
      this.active = item;
      this.callbacks.onActiveArtifact?.(item);
    }
    if (this.frame !== frame) {
      this.frame?.trim.emissive.setHex(0);
      this.frame = frame;
      frame?.trim.emissive.setHex(0xaa6519);
      this.callbacks.onActiveCharacter(frame?.character ?? null, frame?.slot ?? null);
    }
  }
  private report() {
    const { position, rotation } = this.camera,
      { mode, inspected, autoRotate, lightAngle } = this.controller;
    const zoneId =
      mode === "landing" ? "overview" : position.z >= this.hall.corridorStartZ ? "portraits" : "rotunda";
    const markers = this.gallery.frames.map(({ group, character, slot }) => {
      const { x, z } = group.position,
        screen = group.position.clone().project(this.camera),
        distance = position.distanceTo(group.position);
      const visible =
        screen.z >= -1 && screen.z <= 1 && Math.abs(screen.x) <= 1 && this.throughPortal(group.position);
      return {
        x,
        z,
        slot,
        characterId: character.id,
        name: character.name,
        distance: Math.round(distance * 10) / 10,
        near: distance < 4.5,
        screenX: visible ? (screen.x + 1) * 50 : -1,
        screenY: visible ? (1 - screen.y) * 50 : -1,
      };
    });
    this.callbacks.onNavigation({
      x: position.x,
      z: position.z,
      heading: -rotation.y,
      pitch: rotation.x,
      hall: this.hall,
      markers,
      artifacts: mapArtifacts,
      zone: zones[zoneId],
      zoneId,
      mode,
      controlMode: this.control,
      atmosphere: this.preset,
      quality: this.pipeline.quality,
      autoCruise: mode === "guided",
      soundEnabled: this.sound,
      inspectedArtifactId: inspected?.item.id ?? null,
      inspectAutoRotate: autoRotate,
      inspectLightAngle: lightAngle,
      fps: Math.round(this.fps),
    });
  }
  private tick = (now: number) => {
    if (this.disposed || !this.running || document.hidden) return;
    const elapsed = this.last ? (now - this.last) / 1000 : 1 / 60,
      delta = Math.min(0.1, elapsed);
    this.last = now;
    if (elapsed > 0) this.fps = THREE.MathUtils.lerp(this.fps, 1 / elapsed, 0.12);
    const motion = this.reducedMotion ? 0 : delta;
    this.time += motion;
    this.controller.update(delta);
    this.pick();
    this.astrolabe.rotation.y = this.time * 0.093;
    const inspect = this.controller.inspected?.item ?? null;
    this.dim = THREE.MathUtils.damp(this.dim, inspect ? 0.43 : 1, 5, delta);
    this.scene.environmentIntensity = 0.51 * this.dim * (1 - this.sky.uniforms.night.value * 0.55);
    this.sky.update(delta, this.time, this.dim);
    this.showcase.update(delta, this.time, this.active, inspect, this.controller.lightAngle, motion);
    const age = (now - this.clickedAt) / 1000;
    this.ripple.visible = this.clickedAt >= 0 && age < 0.83;
    this.ripple.material.uniforms.uTime.value = age;
    this.ripple.material.uniforms.power.value = 1 - age;
    if (now >= this.reportAt) {
      this.gallery.update(this.camera.position);
      this.report();
      this.reportAt = now + 100;
    }
    if (this.disposed || !this.running) return;
    this.pipeline.render(this.time);
    this.frameId = requestAnimationFrame(this.tick);
  };
  dispose() {
    if (this.disposed) return;
    this.unlock();
    this.disposed = true;
    this.events.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frameId);
    this.ambience.stop();
    this.showcase.dispose();
    this.gallery.dispose();
    this.sky.key.shadow.dispose();
    this.resources.dispose();
    this.scene.clear();
    this.pipeline.dispose();
  }
}
