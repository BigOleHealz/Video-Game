import * as THREE from 'three/webgpu';
import { sampleCoast, seabedY, type TropicalIslandPlan } from '@game/shared';
import type { QualityTier } from '../quality';
import type { CellContent } from '../streaming';

export interface TurtlePoolVisual {
  x: number;
  z: number;
  rx: number;
  rz: number;
  depth: number;
}

/** Pools and reef coordinates remain local, while `plan` has the lead's eventual world placement. */
export interface TurtleRocksViewData {
  plan: TropicalIslandPlan;
  origin: { x: number; z: number };
  pools: readonly TurtlePoolVisual[];
  snorkel: { center: { x: number; z: number }; radius: number };
}

const palette = [0x9d9b8d, 0xb9b3a0, 0x777d77, 0xc4bba4, 0x8a8980];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const hash = (a: number, b: number): number => {
  let h = Math.imul(a + 103, 0x9e3779b1) ^ Math.imul(b + 37, 0x85ebca77);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/** Flattened, chipped coral limestone. The two meshes have different detail but the same silhouette. */
function limestoneGeometry(detail: 0 | 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const chip = 1 + 0.08 * Math.sin(x * 13 + z * 7) + 0.045 * Math.cos(y * 17 - x * 11);
    p.setXYZ(i, x * chip, y * 0.57 * chip, z * chip);
  }
  g.computeVertexNormals();
  return g;
}

function grassGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.14, 0, 0, 0.14, 0, 0, 0.03, 0.72, 0,
    0, 0, -0.12, 0, 0, 0.12, 0, 0.64, 0.02,
  ], 3));
  g.setIndex([0, 1, 2, 3, 4, 5]);
  g.computeVertexNormals();
  return g;
}

function palm(): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.21, 4.6, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0x74634a, roughness: 1 }),
  );
  trunk.position.set(0.38, 2.3, 0);
  trunk.rotation.z = -0.16;
  g.add(trunk);
  const pos: number[] = [];
  const ix: number[] = [];
  for (let leaf = 0; leaf < 7; leaf++) {
    const a = (leaf * Math.PI * 2) / 7 + 0.22;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    for (let s = 0; s < 3; s++) {
      const t0 = s / 3;
      const t1 = (s + 1) / 3;
      const vertex = (t: number, side: number): void => {
        const reach = 3.1 * t;
        const width = Math.sin(Math.PI * t) * 0.43 * side;
        pos.push(0.77 + dx * reach - dz * width, 4.65 + 0.55 * Math.sin(Math.PI * t) - 1.2 * t * t, dz * reach + dx * width);
      };
      const base = pos.length / 3;
      vertex(t0, -1); vertex(t0, 1); vertex(t1, -1); vertex(t1, 1);
      ix.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setIndex(ix);
  leaves.computeVertexNormals();
  g.add(new THREE.Mesh(leaves, new THREE.MeshStandardMaterial({ color: 0x59694c, side: THREE.DoubleSide, roughness: 1 })));
  return g;
}

const routeDistance = (plan: TropicalIslandPlan, x: number, z: number): number => {
  let best = Infinity;
  for (let i = 0; i + 1 < plan.walkRoute.length; i++) {
    const a = plan.walkRoute[i]!;
    const b = plan.walkRoute[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return best;
};

/** Turtle-only detail. Generic coast ground, cliffs, water, map and streaming control belong to the lead. */
export class TurtleRocksView implements CellContent {
  readonly group = new THREE.Group();
  readonly near = new THREE.Group();
  readonly far = new THREE.Group();
  readonly nearCost: { draws: number; triangles: number };
  readonly farCost: { draws: number; triangles: number };

  constructor(data: TurtleRocksViewData, tier: QualityTier) {
    const { plan, origin, pools, snorkel } = data;
    if (!plan.land.coast || !plan.land.terrainHeight) throw new Error('Turtle detail needs placed coast and terrain');
    const coast = plan.land.coast;
    const height = plan.land.terrainHeight;
    this.group.name = 'turtle-rocks-detail';
    this.group.position.set(origin.x, 0, origin.z);
    this.near.name = 'turtle-near';
    this.far.name = 'turtle-far';
    this.group.add(this.near, this.far);

    const rockPoints: { x: number; y: number; z: number; size: number; color: number }[] = [];
    const grassPoints: { x: number; y: number; z: number; size: number }[] = [];
    for (let zi = -7; zi <= 7; zi++) for (let xi = -5; xi <= 5; xi++) {
      const x = xi * 12 + (hash(xi, zi) - 0.5) * 6;
      const z = zi * 12 + (hash(zi, xi + 31) - 0.5) * 6;
      const wx = x + origin.x;
      const wz = z + origin.z;
      if (sampleCoast(coast, wx, wz).distance > -4 || routeDistance(plan, wx, wz) < 4.5) continue;
      if (pools.some((p) => Math.hypot((x - p.x) / (p.rx + 2), (z - p.z) / (p.rz + 2)) < 1)) continue;
      const y = height(wx, wz);
      const n = hash(xi + 13, zi + 29);
      if (n < (tier === 'low' ? 0.38 : 0.6)) rockPoints.push({ x, y, z, size: 0.48 + n * 0.7, color: palette[Math.floor(n * palette.length)]! });
      if (n > 0.31 && (tier !== 'low' || n > 0.57)) grassPoints.push({ x: x + 2, y, z: z + 1, size: 0.55 + n * 0.65 });
    }

    const stone = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0 });
    const putRocks = (parent: THREE.Group, detail: 0 | 1, points: typeof rockPoints): void => {
      const mesh = new THREE.InstancedMesh(limestoneGeometry(detail), stone.clone(), points.length);
      mesh.name = detail ? 'weathered-limestone-near' : 'weathered-limestone-far';
      const m = new THREE.Matrix4();
      points.forEach((p, i) => {
        m.makeRotationY(hash(i, 41) * Math.PI * 2);
        m.setPosition(p.x, p.y + p.size * 0.16, p.z);
        m.scale(new THREE.Vector3(p.size * (1 + hash(i, 13) * 0.6), p.size * 0.64, p.size));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, new THREE.Color(p.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      mesh.castShadow = tier !== 'low';
      parent.add(mesh);
    };
    putRocks(this.near, 1, rockPoints);
    putRocks(this.far, 0, rockPoints.filter((_p, i) => i % 2 === 0));
    stone.dispose();

    if (grassPoints.length) {
      const grass = new THREE.InstancedMesh(grassGeometry(), new THREE.MeshStandardMaterial({ color: 0x78836b, roughness: 1, side: THREE.DoubleSide }), grassPoints.length);
      grass.name = 'salt-grass';
      const m = new THREE.Matrix4();
      grassPoints.forEach((p, i) => {
        m.makeRotationY(hash(i, 88) * Math.PI * 2);
        m.setPosition(p.x, p.y, p.z);
        m.scale(new THREE.Vector3(p.size, p.size, p.size));
        grass.setMatrixAt(i, m);
      });
      grass.instanceMatrix.needsUpdate = true;
      this.near.add(grass);
    }

    for (const [x, z] of [[26, 54], [-6, 59]] as const) {
      if (sampleCoast(coast, x + origin.x, z + origin.z).distance > -4) continue;
      const tree = palm();
      tree.name = 'wind-shaped-palm';
      tree.position.set(x, height(x + origin.x, z + origin.z), z);
      tree.rotation.y = x * 0.04;
      this.near.add(tree);
    }

    for (const pool of pools) {
      const basin = height(pool.x + origin.x, pool.z + origin.z);
      const surface = new THREE.Mesh(
        new THREE.CircleGeometry(1, tier === 'low' ? 16 : 28).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x668e8a, roughness: 0.22, metalness: 0, transparent: true, opacity: 0.66, depthWrite: false, side: THREE.DoubleSide }),
      );
      surface.name = 'shallow-tide-pool';
      surface.scale.set(pool.rx * 0.92, 1, pool.rz * 0.92);
      surface.position.set(pool.x, basin + pool.depth * 0.45, pool.z);
      this.near.add(surface);
    }

    const reefPoints: { x: number; y: number; z: number; size: number }[] = [];
    const count = tier === 'low' ? 12 : 24;
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963;
      const r = snorkel.radius * Math.sqrt((i + 0.5) / count);
      const x = snorkel.center.x + Math.cos(a) * r;
      const z = snorkel.center.z + Math.sin(a) * r;
      const wx = x + origin.x;
      const wz = z + origin.z;
      if (sampleCoast(coast, wx, wz).distance < 5) continue;
      reefPoints.push({ x, y: seabedY([plan.land], wx, wz), z, size: 0.35 + hash(i, 99) * 0.42 });
    }
    const reef = new THREE.InstancedMesh(limestoneGeometry(0), new THREE.MeshStandardMaterial({ color: 0x8b9885, roughness: 1 }), reefPoints.length);
    reef.name = 'lee-snorkel-reef';
    const m = new THREE.Matrix4();
    reefPoints.forEach((p, i) => {
      m.makeRotationY(hash(i, 77) * Math.PI * 2);
      m.setPosition(p.x, p.y + 0.12, p.z);
      m.scale(new THREE.Vector3(p.size, p.size * 0.5, p.size));
      reef.setMatrixAt(i, m);
      reef.setColorAt(i, new THREE.Color(i % 5 === 0 ? 0xb3a88c : 0x95a69a));
    });
    reef.instanceMatrix.needsUpdate = true;
    reef.instanceColor!.needsUpdate = true;
    this.near.add(reef);

    this.nearCost = this.cost(this.near);
    this.farCost = this.cost(this.far);
    this.update(0);
  }

  update(distance: number): void {
    this.near.visible = distance < 125;
    this.far.visible = distance >= 125 && distance < 450;
  }

  private cost(root: THREE.Group): { draws: number; triangles: number } {
    let draws = 0;
    let triangles = 0;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      draws++;
      const vertices = o.geometry.index?.count ?? o.geometry.getAttribute('position').count;
      triangles += (vertices / 3) * (o instanceof THREE.InstancedMesh ? o.count : 1);
    });
    return { draws, triangles };
  }

  dispose(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      for (const material of Array.isArray(o.material) ? o.material : [o.material]) materials.add(material);
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    this.group.clear();
  }
}
