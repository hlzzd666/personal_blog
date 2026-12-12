import * as THREE from "three";
import type { GalleryCharacter, GalleryChapter } from "../../api/gallery";
import { museumAsset, portraitIndex, portraitRegion } from "../curation";
import { exhibitPosition, type HallLayout } from "../layout";
import { arch } from "./RotundaArchitecture";
import { batch, box, mesh, plaque, type MuseumMaterials } from "../materials/MuseumMaterials";

function localPosterUrl(url: string | null) {
  if (!url) return url;
  try {
    const { pathname, search } = new URL(url, window.location.origin);
    return pathname.startsWith("/uploads/") ? `${pathname}${search}` : url;
  } catch {
    return url;
  }
}

function frame(
  scene: THREE.Scene,
  mat: MuseumMaterials,
  character: GalleryCharacter,
  index: number,
  atlas: THREE.Texture,
) {
  const { x, z, side } = exhibitPosition(index),
    group = new THREE.Group(),
    slot = index + 1;
  group.position.set(x, 2.16, z);
  group.rotation.y = (-side * Math.PI) / 2;
  scene.add(group);
  const trim = mat.brass.clone(),
    number = String(slot).padStart(3, "0");
  const region = portraitIndex(character.name);
  let poster: THREE.MeshBasicMaterial;
  if (region >= 0) {
    const crop = portraitRegion(region),
      map = atlas.clone();
    map.repeat.set(crop.width, crop.height);
    map.offset.set(crop.x, 1 - crop.y - crop.height);
    poster = new THREE.MeshBasicMaterial({ map });
  } else poster = plaque(character.name, `GRAND LINE   /   ${number}`, 0.76);
  poster.color.setHex(0xececec);
  for (const [width, height, depth, material] of [
    [2.04, 2.57, -0.12, mat.wood],
    [1.94, 2.48, -0.065, trim],
    [1.84, 2.38, -0.02, mat.rock],
    [1.74, 2.28, 0.018, trim],
  ] as const)
    box(group, material, width, height, 0.044, 0, 0, depth);
  mesh(group, new THREE.PlaneGeometry(1.65, 2.19), poster, 0, 0, 0.044);
  mesh(
    group,
    new THREE.PlaneGeometry(1.69, 0.29),
    plaque(character.name, character.epithet || character.faction, 5.8),
    0,
    -1.49,
    0.03,
  );
  mesh(group, new THREE.PlaneGeometry(0.47, 0.2), plaque(number, "", 2.35), 0, 1.27, 0.058);
  box(group, mat.brass, 0.055, 0.085, 0.48, 0, 1.6, 0.08);
  box(group, mat.brass, 1.24, 0.105, 0.18, 0, 1.58, 0.34);
  box(group, mat.light, 1.17, 0.032, 0.134, 0, 1.51, 0.34);
  return {
    group: batch(group),
    character,
    slot,
    poster,
    trim,
    fallback: poster.map!,
    url: localPosterUrl(character.poster_url),
  };
}
export class PortraitCorridor {
  readonly frames: ReturnType<typeof frame>[];
  readonly cache = new Map<string, THREE.Texture>();
  private pending = new Set<string>();
  private failed = new Set<string>();
  private wanted = new Set<string>();
  private loader = new THREE.TextureLoader().setCrossOrigin("anonymous");
  private atlas: THREE.Texture;
  private disposed = false;
  constructor(
    scene: THREE.Scene,
    mat: MuseumMaterials,
    hall: HallLayout,
    characters: GalleryCharacter[],
    chapters: GalleryChapter[],
  ) {
    const { corridorStartZ: start, corridorHalfWidth: width, bayLength: length, maxZ } = hall;
    const end = new THREE.Group();
    box(end, mat.wall, width * 2, 6, 0.2, 0, 3, maxZ);
    const chart = this.loader.load(museumAsset("chapters.webp"));
    chart.colorSpace = THREE.SRGBColorSpace;
    chart.repeat.set(0.5, 0.5);
    chart.offset.set(0, 0.5);
    box(end, mat.brass, 5.13, 2.99, 0.12, 0, 2.53, maxZ - 0.15);
    mesh(
      end,
      new THREE.PlaneGeometry(5, 2.86),
      new THREE.MeshBasicMaterial({ map: chart }),
      0,
      2.53,
      maxZ - 0.23,
    ).rotation.y = Math.PI;
    scene.add(batch(end));
    for (let bay = 0; bay < hall.bays; bay++) {
      const section = new THREE.Group();
      section.position.z = start + (bay + 0.5) * length;
      box(section, mat.floor, width * 2, 0.18, length, 0, -0.09, 0);
      box(section, mat.carpet, 2.9, 0.014, length, 0, 0.002, 0);
      for (const side of [-1, 1]) {
        box(section, mat.wall, 0.15, 5.7, length, side * width, 2.85, 0);
        box(section, mat.wood, 0.16, 0.66, length, side * (width - 0.1), 0.33, 0);
        for (let panel = -3; panel <= 3; panel++)
          box(section, mat.brass, 0.021, 0.49, 0.027, side * 3.36, 0.31, panel * 0.52);
        for (const height of [0.07, 0.64, 3.99])
          box(section, mat.brass, 0.19, 0.044, length, side * 3.42, height, 0);
        for (const edge of [1.31, 1.39])
          box(section, mat.brass, 0.023, 0.012, length, edge * side, 0.006, 0);
      }
      const vault = new THREE.CylinderGeometry(width, width, length, 40, 1, true, -Math.PI / 2, Math.PI);
      vault.scale(1, 1, 0.52);
      mesh(section, vault, mat.wall, 0, 4, 0).rotation.x = -Math.PI / 2;
      arch(section, mat.wood, 3.31, 3.94, length / 2, 0.145, 1.75);
      arch(section, mat.brass, 3.16, 3.94, length / 2, 0.032, 1.59);
      box(section, mat.light, 0.075, 0.054, length, 0, 5.73, 0);
      const starts = characters
        .slice(bay * 2, bay * 2 + 2)
        .filter((record, offset) => record.chapter_id !== characters[bay * 2 + offset - 1]?.chapter_id);
      const titles = starts
        .map(
          (record) =>
            chapters.find((chapter) => chapter.id === record.chapter_id && chapter.is_visible)?.title,
        )
        .filter(Boolean);
      if (titles.length || !bay) {
        for (const side of [-1, 1])
          box(section, mat.brass, 0.035, 1, 0.035, side * 1.36, 5, -length / 2 + 0.37);
        box(section, mat.brass, 3.35, 0.61, 0.12, 0, 4.46, -length / 2 + 0.37);
        mesh(
          section,
          new THREE.PlaneGeometry(3.27, 0.54),
          plaque(titles.join("   ·   ") || "伟大航路人物志", "", 6),
          0,
          4.46,
          -length / 2 + 0.3,
        ).rotation.y = Math.PI;
      }
      scene.add(batch(section));
    }
    this.atlas = this.loader.load(museumAsset("portraits.webp"), () => {
      if (!this.disposed) for (const record of this.frames) record.fallback.needsUpdate = true;
    });
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.frames = characters.map((character, index) => frame(scene, mat, character, index, this.atlas));
  }
  update(position: THREE.Vector3) {
    const nearby = this.frames
      .filter((record) => record.url && record.group.position.distanceTo(position) < 13)
      .sort(
        (left, right) =>
          left.group.position.distanceToSquared(position) -
          right.group.position.distanceToSquared(position),
      );
    this.wanted = new Set(nearby.slice(0, 12).map((record) => record.url!));
    for (const url of this.wanted) {
      const known = this.cache.get(url);
      if (known) {
        this.cache.delete(url);
        this.cache.set(url, known);
        continue;
      }
      if (this.pending.has(url) || this.failed.has(url) || this.pending.size >= 4) continue;
      this.pending.add(url);
      const texture = this.loader.load(
        url,
        (map) => {
          this.pending.delete(url);
          if (this.disposed || !this.wanted.has(url)) {
            map.dispose();
            return;
          }
          if (!(map.image?.width > 0 && map.image?.height > 0)) {
            this.failed.add(url);
            map.dispose();
            return;
          }
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = 4;
          const ratio = map.image.width / map.image.height / (1.65 / 2.19);
          map.repeat.set(Math.min(1, 1 / ratio), Math.min(1, ratio));
          map.offset.set((1 - map.repeat.x) / 2, (1 - map.repeat.y) / 2);
          this.cache.set(url, map);
          this.bind();
        },
        undefined,
        () => {
          this.pending.delete(url);
          texture.dispose();
          if (!this.disposed) this.failed.add(url);
        },
      );
    }
    this.bind();
    for (const [url, map] of this.cache)
      if (!this.wanted.has(url) || this.cache.size > 12) {
        this.cache.delete(url);
        map.dispose();
      }
  }
  private bind() {
    for (const record of this.frames) {
      const map =
        record.url && this.wanted.has(record.url)
          ? (this.cache.get(record.url) ?? record.fallback)
          : record.fallback;
      if (record.poster.map !== map) {
        record.poster.map = map;
        record.poster.needsUpdate = true;
      }
    }
  }
  dispose() {
    this.disposed = true;
    this.atlas.dispose();
    this.wanted.clear();
    this.bind();
    this.cache.forEach((map) => map.dispose());
    this.cache.clear();
    this.frames.length = 0;
  }
}
