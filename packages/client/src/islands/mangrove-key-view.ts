import * as THREE from 'three/webgpu';
import { sampleCoast, type TropicalIslandPlan } from '@game/shared';
import { MANGROVE_KEY_WADE } from '../../../shared/src/world/mangrove-key';

export type MangroveTier = 'low' | 'medium' | 'high';

export interface MangroveTree {
  x: number;
  y: number;
  z: number;
  height: number;
  crown: number;
  red: boolean;
  yaw: number;
}

const density = {
  low: { fringe: 13, inland: 25 },
  medium: { fringe: 9, inland: 45 },
  high: { fringe: 7, inland: 70 },
} as const;

function rng(seed: number): () => number {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function routeDistance(x: number, z: number, route: readonly { x: number; z: number }[]): number {
  let distance = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!, b = route[i]!;
    distance = Math.min(distance, segmentDistance(x, z, a.x, a.z, b.x, b.z));
  }
  return distance;
}

/** Deterministic red mangrove fringe and sparser black/white mangrove or buttonwood interior. */
export function planMangroveTrees(plan: TropicalIslandPlan, tier: MangroveTier): MangroveTree[] {
  const coast = plan.land.coast;
  const heightAt = plan.land.terrainHeight;
  if (!coast || !heightAt) return [];
  const random = rng(0x4d414e47);
  const trees: MangroveTree[] = [];
  const offsetX = plan.land.west - 13, offsetZ = plan.land.north - 47;
  const wade = MANGROVE_KEY_WADE.map((p) => ({ x: p.x + offsetX, z: p.z + offsetZ }));
  const clear = (x: number, z: number): boolean =>
    routeDistance(x, z, plan.walkRoute) >= 7 &&
    routeDistance(x, z, wade) >= 3 &&
    routeDistance(x, z, plan.landing.approach) >= 17 &&
    Math.hypot(x - plan.landing.turn.x, z - plan.landing.turn.z) >= 25 &&
    Math.hypot(x - plan.landing.exit.x, z - plan.landing.exit.z) >= 12;
  const add = (x: number, z: number, red: boolean): void => {
    const inland = -sampleCoast(coast, x, z).distance;
    if (inland < (red ? 0.8 : 7) || !clear(x, z)) return;
    trees.push({
      x, y: heightAt(x, z), z, red,
      height: red ? 2.8 + 1.8 * random() : 3.1 + 1.5 * random(),
      crown: red ? 1.5 + 1.1 * random() : 1.25 + 0.8 * random(),
      yaw: random() * Math.PI * 2,
    });
  };
  for (let i = 0; i < coast.vertices.length; i++) {
    const a = coast.vertices[i]!, b = coast.vertices[(i + 1) % coast.vertices.length]!;
    if (a.edge !== 'mangrove') continue;
    const dx = b.x - a.x, dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    const count = Math.ceil(length / density[tier].fringe);
    const inwardX = -dz / length, inwardZ = dx / length;
    for (let j = 0; j < count; j++) {
      const t = (j + 0.18 + random() * 0.64) / count;
      const inset = 1.4 + random() * 2.1;
      add(a.x + dx * t + inwardX * inset, a.z + dz * t + inwardZ * inset, true);
    }
  }
  const inlandMax = density[tier].inland;
  let inlandCount = 0;
  for (let z = plan.land.north + 9; z < plan.land.south - 9 && inlandCount < inlandMax; z += 14) {
    for (let x = plan.land.west + 9; x < plan.land.east - 9 && inlandCount < inlandMax; x += 14) {
      if (random() > 0.48) continue;
      const px = x + (random() - 0.5) * 8;
      const pz = z + (random() - 0.5) * 8;
      const before = trees.length;
      add(px, pz, false);
      inlandCount += trees.length - before;
    }
  }
  return trees;
}

function put(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number,
  sx: number, sy: number, sz: number, yaw = 0): void {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(sx, sy, sz),
  );
  mesh.setMatrixAt(index, matrix);
}

const triangles = (geometry: THREE.BufferGeometry): number =>
  (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;

/** Mangrove-specific scenery. Shared coast terrain and water are built by the island integrator. */
export class MangroveKeyView {
  readonly group = new THREE.Group();
  readonly trees: readonly MangroveTree[];
  readonly near = new THREE.Group();
  readonly far = new THREE.Group();
  readonly nearTriangleEstimate: number;
  readonly farTriangleEstimate: number;
  private readonly owned: { dispose(): void }[] = [];
  private readonly instances: THREE.InstancedMesh[] = [];
  private readonly bounds: { west: number; east: number; north: number; south: number };
  private readonly birds: THREE.InstancedMesh;
  private readonly fish: THREE.InstancedMesh;
  private readonly overlook: { x: number; z: number };
  private readonly northNotch: { x: number; z: number };
  private readonly southNotch: { x: number; z: number };
  private disposed = false;

  constructor(plan: TropicalIslandPlan, tier: MangroveTier) {
    this.group.name = 'Mangrove Key scenery';
    this.bounds = plan.land;
    this.trees = planMangroveTrees(plan, tier);
    const offsetX = plan.land.west - 13;
    const offsetZ = plan.land.north - 47;
    this.overlook = { x: offsetX + 108, z: offsetZ + 105 };
    this.northNotch = { x: offsetX + 170, z: offsetZ + 105 };
    this.southNotch = { x: offsetX + 188, z: offsetZ + 202 };
    this.near.name = 'Mangrove Key roots and foliage';
    this.far.name = 'Mangrove Key distant canopy';
    this.group.add(this.near, this.far);

    const trunkGeometry = new THREE.CylinderGeometry(0.12, 0.19, 1, 5);
    const rootGeometry = new THREE.CylinderGeometry(0.045, 0.075, 1, 4);
    const crownGeometry = new THREE.IcosahedronGeometry(1, tier === 'high' ? 1 : 0);
    const farGeometry = new THREE.IcosahedronGeometry(1, 0);
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x514b3c, roughness: 1 });
    const leaf = new THREE.MeshStandardNodeMaterial({ color: 0x688055, roughness: 0.9, metalness: 0 });
    const farLeaf = new THREE.MeshStandardNodeMaterial({ color: 0x425946, roughness: 1 });
    this.owned.push(trunkGeometry, rootGeometry, crownGeometry, farGeometry, wood, leaf, farLeaf);

    const silhouettes = new THREE.InstancedMesh(farGeometry, farLeaf, this.trees.length);
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const start = new THREE.Vector3(), end = new THREE.Vector3();
    let rootCount = 0;
    const sector = (trees: readonly MangroveTree[], name: string): THREE.Group => {
      const group = new THREE.Group();
      group.name = name;
      const trunks = new THREE.InstancedMesh(trunkGeometry, wood, trees.length);
      const roots = new THREE.InstancedMesh(rootGeometry, wood, trees.filter((tree) => tree.red).length * 4);
      const crowns = new THREE.InstancedMesh(crownGeometry, leaf, trees.length);
      let rootIndex = 0;
      for (let i = 0; i < trees.length; i++) {
        const tree = trees[i]!;
        put(trunks, i, tree.x, tree.y + tree.height * 0.5, tree.z, 1, tree.height, 1, tree.yaw);
        put(crowns, i, tree.x, tree.y + tree.height * 0.83, tree.z, tree.crown, tree.crown * 0.62, tree.crown, tree.yaw);
        crowns.setColorAt(i, new THREE.Color(tree.red ? 0x426f4c : i % 3 ? 0x70895e : 0x698066));
        if (!tree.red) continue;
        for (let k = 0; k < 4; k++) {
          const angle = tree.yaw + k * Math.PI / 2 + (i % 3) * 0.13;
          start.set(tree.x, tree.y + 0.85, tree.z);
          end.set(tree.x + Math.cos(angle) * 1.35, tree.y - 0.12, tree.z + Math.sin(angle) * 1.35);
          const delta = end.clone().sub(start);
          q.setFromUnitVectors(up, delta.clone().normalize());
          roots.setMatrixAt(rootIndex++, new THREE.Matrix4().compose(
            start.clone().add(end).multiplyScalar(0.5), q, new THREE.Vector3(1, delta.length(), 1),
          ));
        }
      }
      rootCount += rootIndex;
      for (const mesh of [trunks, roots, crowns]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.instances.push(mesh);
      }
      crowns.instanceColor!.needsUpdate = true;
      group.add(trunks, roots, crowns);
      return group;
    };
    const midX = (plan.land.west + plan.land.east) / 2;
    this.near.add(
      sector(this.trees.filter((tree) => tree.x < midX), 'west mangrove grove'),
      sector(this.trees.filter((tree) => tree.x >= midX), 'east mangrove grove'),
    );
    for (let i = 0; i < this.trees.length; i++) {
      const tree = this.trees[i]!;
      put(silhouettes, i, tree.x, tree.y + tree.height * 0.75, tree.z, tree.crown * 1.06, tree.crown * 0.65, tree.crown * 1.06, tree.yaw);
    }
    silhouettes.instanceMatrix.needsUpdate = true;
    silhouettes.computeBoundingSphere();
    this.instances.push(silhouettes);
    this.far.add(silhouettes);
    const birdGeometry = new THREE.BufferGeometry();
    birdGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.9, 0, 0, -0.05, 0.15, 0.12, -0.05, 0, -0.25,
      0.05, 0, -0.25, 0.05, 0.15, 0.12, 0.9, 0, 0,
    ], 3));
    const fishGeometry = new THREE.SphereGeometry(0.12, 5, 4);
    const wildlifeMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x343b39, roughness: 1, side: THREE.DoubleSide });
    const fishMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x6f897b, roughness: 0.8 });
    this.owned.push(birdGeometry, fishGeometry, wildlifeMaterial, fishMaterial);
    this.birds = new THREE.InstancedMesh(birdGeometry, wildlifeMaterial, tier === 'low' ? 2 : 4);
    this.fish = new THREE.InstancedMesh(fishGeometry, fishMaterial, tier === 'low' ? 3 : 6);
    // Their instance matrices move each frame; these conservative bounds cover the whole flight/swim loops.
    this.birds.boundingSphere = new THREE.Sphere(new THREE.Vector3(this.overlook.x, 8, this.overlook.z), 28);
    this.fish.boundingSphere = new THREE.Sphere(new THREE.Vector3(
      (this.northNotch.x + this.southNotch.x) / 2, -1.15,
      (this.northNotch.z + this.southNotch.z) / 2,
    ), 56);
    this.instances.push(this.birds, this.fish);
    this.near.add(this.birds, this.fish);
    this.nearTriangleEstimate = this.trees.length * (triangles(trunkGeometry) + triangles(crownGeometry))
      + rootCount * triangles(rootGeometry) + this.birds.count * triangles(birdGeometry) + this.fish.count * triangles(fishGeometry);
    this.farTriangleEstimate = this.trees.length * triangles(farGeometry);
    this.update(new THREE.Vector3(Infinity, 0, Infinity), 0);
  }

  /** A near-only mix signal for optional cosmetic birds, fish and insect audio; no server entities. */
  ambience(camera: THREE.Vector3): number {
    const distance = this.distance(camera);
    return Math.max(0, Math.min(1, (180 - distance) / 90));
  }

  update(camera: THREE.Vector3, timeSeconds = 0): void {
    const distance = this.distance(camera);
    this.near.visible = distance < 220;
    this.far.visible = distance >= 220 && distance < 1100;
    if (!this.near.visible) return;
    for (let i = 0; i < this.birds.count; i++) {
      const angle = timeSeconds * (0.28 + i * 0.03) + i * 1.8;
      const radius = 10 + i * 3;
      put(this.birds, i,
        this.overlook.x + Math.cos(angle) * radius, 6.5 + i * 0.6 + Math.sin(angle * 2) * 0.3,
        this.overlook.z + Math.sin(angle) * radius,
        0.8, 0.8, 0.8, -angle);
    }
    for (let i = 0; i < this.fish.count; i++) {
      const notch = i % 2 ? this.northNotch : this.southNotch;
      const angle = timeSeconds * (0.55 + i * 0.03) + i * 2.4;
      put(this.fish, i,
        notch.x + Math.cos(angle) * (2 + i * 0.5), -1.15 + Math.sin(angle * 2) * 0.08,
        notch.z + Math.sin(angle) * (2 + i * 0.5),
        0.75, 0.5, 1.8, angle + Math.PI / 2);
    }
    this.birds.instanceMatrix.needsUpdate = true;
    this.fish.instanceMatrix.needsUpdate = true;
  }

  private distance(camera: THREE.Vector3): number {
    const x = Math.max(this.bounds.west - camera.x, 0, camera.x - this.bounds.east);
    const z = Math.max(this.bounds.north - camera.z, 0, camera.z - this.bounds.south);
    return Math.hypot(x, z);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const mesh of this.instances) mesh.dispose();
    for (const resource of this.owned) resource.dispose();
    this.group.clear();
  }
}
