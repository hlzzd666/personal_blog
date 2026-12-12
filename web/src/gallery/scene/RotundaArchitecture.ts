import * as THREE from "three";
import { columns } from "../layout";
import { batch, box, mesh, tube, plaque, type MuseumMaterials } from "../materials/MuseumMaterials";

export function arch(
  parent: THREE.Object3D,
  material: THREE.Material,
  span: number,
  spring: number,
  depth: number,
  thickness: number,
  rise = span,
) {
  const points = Array.from({ length: 33 }, (_, index) => {
    const angle = (index * Math.PI) / 32;
    return new THREE.Vector3(span * Math.cos(angle), spring + rise * Math.sin(angle), depth);
  });
  tube(parent, material, thickness, points);
  for (const side of [-1, 1])
    box(parent, material, thickness * 2, spring, thickness * 2, side * span, spring / 2, depth);
}
export function buildRotunda(scene: THREE.Scene, mat: MuseumMaterials) {
  const room = new THREE.Group();
  mesh(room, new THREE.CylinderGeometry(11.25, 11.4, 0.46, 96), mat.floor, 0, -0.23);
  mesh(room, new THREE.PlaneGeometry(9.8, 9.8), mat.compass, 0, 0.012).rotation.x = -Math.PI / 2;
  box(room, mat.carpet, 2.9, 0.012, 6.17, 0, 0.002, 7.8);
  for (const side of [-1, 1])
    for (const offset of [1.31, 1.39]) box(room, mat.brass, 0.023, 0.012, 6.17, offset * side, 0.006, 7.8);
  const dome = new THREE.SphereGeometry(11.24, 96, 28, 0, Math.PI * 2, 0.218, Math.PI / 2 - 0.218);
  dome.scale(1, 0.458, 1);
  mesh(room, dome, mat.wall, 0, 6.5);
  for (const [index, post] of columns.entries()) {
    const column = new THREE.Group();
    column.position.set(post.x, 0, post.z);
    column.rotation.y = post.angle;
    room.add(column);
    for (const [radius, base, height, material] of [
      [0.36, 0, 6.5, mat.wood],
      [0.52, 0, 0.35, mat.rock],
      [0.46, 0.35, 0.12, mat.brass],
      [0.43, 0.47, 0.58, mat.stone],
      [0.47, 1.05, 0.08, mat.brass],
      [0.48, 5.92, 0.12, mat.brass],
      [0.54, 6.04, 0.46, mat.wood],
    ] as const) {
      mesh(column, new THREE.CylinderGeometry(radius, radius, height, 24), material, 0, base + height / 2);
    }
    for (const side of [-1, 1]) box(column, mat.brass, 0.038, 4.76, 0.039, side * 0.18, 3.52, -0.31);
    box(column, mat.brass, 0.23, 1.58, 0.2, 0, 3.46, -0.42);
    box(column, mat.light, 0.072, 1.34, 0.08, 0, 3.46, -0.55);
    for (const [inset, radius, material] of [
      [0.14, 0.185, mat.wood],
      [0.325, 0.048, mat.brass],
      [0.36, 0.018, mat.light],
    ] as const) {
      tube(
        column,
        material,
        radius,
        Array.from({ length: 25 }, (_, step) => {
          const angle = (step / 24) * 1.347;
          return new THREE.Vector3(
            0,
            6.45 + (5.13 - inset) * Math.sin(angle),
            (10.98 - inset) * Math.cos(angle) - 10.86,
          );
        }),
      );
    }
    const bay = new THREE.Group();
    bay.rotation.y = (index * Math.PI) / 6;
    room.add(bay);
    const windowBay = index === 5 || index === 7;
    if (index === 6) {
      box(bay, mat.wall, 5.65, 6.52, 0.56, 0, 3.26, 10.37);
      box(bay, mat.wood, 5.52, 1.17, 0.16, 0, 0.585, 10.02);
      for (const height of [0.14, 1.12]) {
        box(bay, mat.wood, 5.52, 0.15, 0.24, 0, height, 10);
        box(bay, mat.brass, 5.52, 0.035, 0.04, 0, height, 9.87);
      }
      for (let panel = -2; panel <= 2; panel++) {
        const offset = panel * 0.76;
        box(bay, mat.brass, 0.66, 0.68, 0.04, offset, 0.63, 9.93);
        box(bay, mat.wood, 0.62, 0.64, 0.06, offset, 0.63, 9.9);
        box(bay, mat.brass, 0.14, 0.14, 0.04, offset, 0.63, 9.86).rotation.z = Math.PI / 4;
      }
      arch(bay, mat.wood, 2.24, 4.48, 10.02, 0.16, 1.85);
      arch(bay, mat.brass, 2.24, 4.48, 9.86, 0.032, 1.85);
      arch(bay, mat.brass, 2, 4.48, 10.03, 0.06, 1.64);
    } else if (windowBay || index === 0) {
      arch(bay, mat.wood, 2.55, 3.78, 10.52, 0.21);
      arch(bay, mat.brass, 2.32, 3.78, 10.46, 0.045);
      if (windowBay) {
        box(bay, mat.wood, 5.65, 0.42, 0.42, 0, 0.21, 10.56);
        for (const height of [0.48, 3.78, 6.41]) box(bay, mat.brass, 5.66, 0.08, 0.22, 0, height, 10.52);
        for (let spoke = -3; spoke <= 3; spoke++) {
          const angle = (spoke * Math.PI) / 8;
          box(
            bay,
            mat.brass,
            0.041,
            2.32,
            0.055,
            1.16 * Math.sin(angle),
            3.78 + 1.16 * Math.cos(angle),
            10.53,
          ).rotation.z = -angle;
        }
      } else {
        box(bay, mat.wall, 5.65, 1.25, 0.26, 0, 5.93, 10.79);
        mesh(
          bay,
          new THREE.PlaneGeometry(3.1, 0.52),
          plaque("伟 大 航 路   ·   人 物 弧 廊"),
          0,
          5.81,
          10.29,
        ).rotation.y = Math.PI;
      }
    } else {
      box(bay, mat.wall, 5.75, 6.52, 0.25, 0, 3.25, 10.72);
      box(bay, mat.wood, 5.72, 1.17, 0.27, 0, 0.58, 10.55);
      arch(bay, mat.wood, 2.19, 3.56, 10.52, 0.12);
      arch(bay, mat.brass, 2, 3.56, 10.5, 0.033);
      for (let stripe = -4; stripe <= 4; stripe++)
        box(bay, mat.wood, 0.12, 2.65, 0.2, stripe * 0.38, 2.69, 10.5);
      for (const height of [0.16, 1.17, 5.98]) box(bay, mat.brass, 5.66, 0.067, 0.24, 0, height, 10.38);
      mesh(bay, new THREE.TorusGeometry(0.93, 0.046, 8, 64), mat.brass, 0, 3.16, 10.29);
    }
  }
  for (const [radius, height, metal] of [
    [10.62, 6.46, mat.wood],
    [10.57, 6.31, mat.light],
    [2.45, 11.36, mat.brass],
    [2.32, 11.33, mat.light],
    [2.61, 11.5, mat.wood],
  ] as const) {
    mesh(
      room,
      new THREE.TorusGeometry(radius, metal === mat.light ? 0.029 : 0.155, 10, 112),
      metal,
      0,
      height,
    ).rotation.x = Math.PI / 2;
  }
  mesh(
    room,
    new THREE.PlaneGeometry(3.8, 0.43),
    plaque("浮 海 星 穹   ·   典 藏 馆", "GRAND LINE     /     MARITIME COLLECTION", 8.8),
    0,
    3.78,
    -10.02,
  );
  box(room, mat.light, 3.91, 0.047, 0.12, 0, 3.36, -10.04);
  const wash = new THREE.PointLight(0xffc271, 8, 5);
  wash.position.set(0, 5.8, -8.6);
  scene.add(wash);
  const astrolabe = new THREE.Group();
  astrolabe.position.y = 8.27;
  for (let layer = 0; layer < 5; layer++) {
    const orbit = mesh(
      astrolabe,
      new THREE.TorusGeometry(2.13 - layer * 0.28, layer === 0 ? 0.071 : 0.038, 10, 96),
      mat.brass,
    );
    orbit.rotation.set(Math.PI / 2 + layer * 0.52, layer * 0.63, 0);
  }
  for (let tick = 0; tick < 72; tick++) {
    const angle = (tick * Math.PI) / 36;
    box(
      astrolabe,
      tick % 6 ? mat.brass : mat.light,
      0.037,
      0.045,
      tick % 6 ? 0.12 : 0.33,
      2 * Math.sin(angle),
      0,
      2 * Math.cos(angle),
    ).rotation.y = angle;
  }
  mesh(astrolabe, new THREE.SphereGeometry(0.34, 32, 16), mat.light);
  mesh(room, new THREE.CylinderGeometry(0.026, 0.026, 3.19), mat.brass, 0, 9.85);
  scene.add(batch(room), batch(astrolabe));
  return astrolabe;
}
