import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function canvasMap(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function grain(kind: "wall" | "stone" | "wool" | "boards") {
  const map = canvasMap(512, 512, (ctx) => {
    const data = ctx.createImageData(512, 512);
    for (let row = 0; row < 512; row++)
      for (let col = 0; col < 512; col++) {
        const angle = (col * Math.PI) / 256,
          level = (row * Math.PI) / 256;
        const cloud = Math.sin(angle * 5 + Math.sin(level * 7)) * Math.cos(level * 4 + Math.sin(angle * 3));
        const vein = Math.sin(level * 29 + Math.sin(angle * 2) * 1.4 + cloud * 0.6);
        const seam = row % 64 < 2 || (col + Math.floor(row / 64) * 97) % 256 < 2;
        const pore = Math.random();
        const tone =
          {
            wall: 180 + cloud * 32 + vein * 6,
            stone: 201 + vein * 15 + cloud * 8 - (pore < 0.018 ? 80 : 0),
            wool: 155 + ((row + col) % 4) * 20,
            boards: seam ? 48 : 178 + 24 * Math.sin(Math.floor(row / 64) * 3),
          }[kind] +
          pore * 22;
        const offset = (row * 512 + col) * 4;
        data.data[offset] = data.data[offset + 1] = data.data[offset + 2] = tone;
        data.data[offset + 3] = 255;
      }
    ctx.putImageData(data, 0, 0);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.NoColorSpace;
  return map;
}
function plaster(kind: "wall" | "stone" | "wool", color: number) {
  const map = grain(kind);
  return new THREE.MeshStandardMaterial({
    color,
    map,
    bumpMap: map,
    roughnessMap: map,
    bumpScale: kind === "stone" ? 0.018 : 0.027,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });
}
export function plaque(title: string, subtitle = "", ratio = 5) {
  const width = ratio < 1 ? 512 : 1024,
    height = Math.round(width / ratio);
  const map = canvasMap(width, height, (ctx) => {
    ctx.fillStyle = "#10272b";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#c49d59";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, width - 16, height - 16);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f9d996";
    ctx.font = `600 ${Math.min(115, height * (subtitle ? 0.39 : 0.55))}px "Museum Serif", "Songti SC", "SimSun", serif`;
    ctx.fillText(title, width / 2, height * (subtitle ? 0.38 : 0.51), width * 0.9);
    if (subtitle) {
      ctx.font = `${Math.min(62, height * 0.19)}px "Museum Sans", "Museum Serif", serif`;
      ctx.fillStyle = "#ddd0aa";
      ctx.fillText(subtitle, width / 2, height * 0.76, width * 0.89);
    }
  });
  return new THREE.MeshBasicMaterial({ map, color: 0xeaeaea });
}
function compass() {
  const map = canvasMap(1536, 1536, (ctx) => {
    ctx.translate(768, 768);
    ctx.strokeStyle = "#d9ac63";
    ctx.lineWidth = 3;
    for (const radius of [343, 360, 615, 638, 720, 733]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let mark = 0; mark < 144; mark++) {
      ctx.rotate(Math.PI / 72);
      ctx.fillStyle = "#e6bf77";
      ctx.fillRect(-2, -717, 4, mark % 6 ? 18 : 44);
      if (mark % 9 === 8) {
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(0, -236);
          ctx.lineTo(side * 44, -365);
          ctx.lineTo(0, mark % 36 === 35 ? -603 : mark % 18 === 17 ? -528 : -439);
          ctx.fillStyle = side === 1 ? "#e7bf75" : "#976534";
          ctx.fill();
        }
      }
    }
    ctx.font = "bold 50px serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffdf92";
    for (const letter of "NESW") {
      ctx.fillText(letter, 0, -646);
      ctx.rotate(Math.PI / 2);
    }
  });
  return new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    metalness: 0.56,
    roughness: 0.34,
    depthWrite: false,
    emissiveMap: map,
    emissive: 0x634117,
  });
}
export class MuseumMaterials {
  private loader = new THREE.TextureLoader().setPath(
    import.meta.env.BASE_URL + "gallery/flagship/materials/",
  );
  private local(name: string, repeat: number, linear = false) {
    const texture = this.loader.load(name);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.setScalar(repeat);
    texture.anisotropy = 4;
    if (!linear) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  wall = plaster("wall", 0x145057);
  stone = plaster("stone", 0xe6cba2);
  carpet = plaster("wool", 0x103253);
  wood = new THREE.MeshStandardMaterial({
    map: this.local("walnut-color.jpg", 2),
    normalMap: this.local("walnut-normal.png", 2, true),
    roughness: 0.48,
  });
  floor = new THREE.MeshStandardMaterial({
    map: this.local("walnut-color.jpg", 5),
    normalMap: this.local("walnut-normal.png", 5, true),
    roughness: 0.86,
    roughnessMap: grain("boards"),
    bumpScale: 0.04,
  });
  brass = new THREE.MeshStandardMaterial({
    map: this.local("brass-color.jpg", 2),
    color: 0xffce83,
    metalness: 0.7,
    roughness: 0.36,
  });
  rock = new THREE.MeshStandardMaterial({ color: 0x192328, roughness: 0.47, metalness: 0.17 });
  light = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 1.86, 0.52) });
  glass = new THREE.MeshPhysicalMaterial({
    color: 0xbceeff,
    transparent: true,
    opacity: 0.072,
    roughness: 0.1,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  compass = compass();
  constructor() {
    this.floor.bumpMap = this.floor.roughnessMap;
    this.floor.bumpMap!.repeat.setScalar(6);
  }
}
export function mesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const part = new THREE.Mesh(geo, mat);
  part.position.set(x, y, z);
  part.receiveShadow = true;
  parent.add(part);
  return part;
}
export function box(
  parent: THREE.Object3D,
  mat: THREE.Material,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
) {
  return mesh(parent, new THREE.BoxGeometry(width, height, depth), mat, x, y, z);
}
export function tube(parent: THREE.Object3D, mat: THREE.Material, radius: number, points: THREE.Vector3[]) {
  return mesh(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, radius, 10), mat);
}
export function batch(group: THREE.Group) {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const geo: THREE.BufferGeometry = part.geometry.index
      ? part.geometry.toNonIndexed()
      : part.geometry.clone();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, part.matrixWorld));
    for (const key of Object.keys(geo.attributes))
      if (!["position", "normal", "uv"].includes(key)) geo.deleteAttribute(key);
    if (!buckets.has(part.material)) buckets.set(part.material, []);
    buckets.get(part.material)!.push(geo);
    part.geometry.dispose();
  });
  group.clear();
  for (const [material, geometries] of buckets) {
    mesh(group, mergeGeometries(geometries)!, material);
    geometries.forEach((geo) => geo.dispose());
  }
  return group;
}
export class Resources {
  geometries = new Set<THREE.BufferGeometry>();
  materials = new Set<THREE.Material>();
  textures = new Set<THREE.Texture>();
  track(root: THREE.Object3D) {
    root.traverse((part) => {
      if (!(part instanceof THREE.Mesh || part instanceof THREE.Points || part instanceof THREE.Line))
        return;
      this.geometries.add(part.geometry);
      for (const material of [part.material].flat()) {
        this.materials.add(material);
        for (const value of Object.values(material))
          if (value instanceof THREE.Texture) this.textures.add(value);
      }
    });
    return this;
  }
  dispose() {
    this.geometries.forEach((geo) => geo.dispose());
    this.geometries.clear();
    this.materials.forEach((mat) => mat.dispose());
    this.materials.clear();
    this.textures.forEach((texture) => {
      texture.dispose();
      if (texture.image instanceof ImageBitmap) texture.image.close();
    });
    this.textures.clear();
  }
}
