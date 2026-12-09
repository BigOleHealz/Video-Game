import * as THREE from 'three/webgpu';
import { abs, float, hash, instanceIndex, mix, normalViewGeometry, positionLocal, positionViewDirection, smoothstep, texture, time, uv, vec3 } from 'three/tsl';
import { bankNoise, cayClearOf, cayDrySand, cayInland, isleFieldAt, NORTH_POINT, northPointWalks, walkHalf, type IsleField } from '@game/shared';
import type { AssetLibrary } from './assets';
import { massNormal } from './mangrove-key-view';
import type { QualityTier } from './quality';

/**
 * Sea oats on North Point's dunes (the model: tools/assets/src/make-sea-oats.ts): dense on the fore-dune and the back
 * dune, in clumps with bare sand blowing between them, thinning out over the back of the beach and gone by the park's
 * lawns and the wet sand. Planted where the camera is, in CELL-metre cells (each seeded by the cell, so the same clumps
 * stand there every time), drawn as instanced clumps in two rings: the full clump with its seed heads close, a light one
 * further out. Nothing collides: walkers wade through them.
 */

export const SEA_OATS_MODEL = 'cays/sea-oats';

/** Cell size (m) and the grid's spacing inside it (m). */
const CELL = 24;
const SPACING = 1.15;
/** Past this (m) the light ring draws every other clump. */
const THIN_PAST = 28;
/** Cells planted per frame (nearest first). */
const CELLS_PER_FRAME = 4;
/** Where sea oats can grow: North Point's box, and the Strip's beach south of it (the same isle's dunes). */
const BOX = { west: 4590, east: 5085, north: -3010, south: -1035 } as const;

/** Ring reaches (m): the full clump, then the light one; Low draws only the light one, nearer. */
const RINGS: Record<QualityTier, { tuft: number; lite: number }> = {
  low: { tuft: 0, lite: 36 },
  medium: { tuft: 18, lite: 60 },
  high: { tuft: 30, lite: 90 },
};

/** Seeded random 0..1 for a cell. */
function cellRng(i: number, j: number): () => number {
  let a = (Math.imul(i + 7919, 73856093) ^ Math.imul(j + 104729, 19349663)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How thickly sea oats grow at (x, z) on ground `h` (0 none to 1 full), before the clumping. */
export function seaOatsDensity(x: number, z: number, h: number): number {
  const c = NORTH_POINT;
  const inland = cayInland(c, x, z);
  // Off the wet sand and the berm's face (the beach's first dozen metres inland).
  if (inland < 12) return 0;
  const dry = cayDrySand(c, x, z);
  // On the dunes (over the berm's 1.1 m) they crowd; across the back of the beach a few pioneers.
  const dune = smoothstep01(1.15, 1.5, h);
  // The dune field behind a wide beach (cays.ts cayDrySand): out past the dry sand's band over the back dune, where the
  // scrub takes over; behind a narrow beach (the bay side's) hardly any.
  const field = (1 - smoothstep01(dry * 1.1, dry * 1.35, inland)) * smoothstep01(30, 70, dry);
  return field * (0.06 + 0.94 * dune) * smoothstep01(12, 20, inland);
}

/**
 * The sea oats' cover at (x, z) on ground `h` (0 to 1): their density clumped into thick stands with bare blowouts
 * between them a few metres across. The planting draws clumps by it, and the ground under them (cays-view.ts) takes a
 * dusting of green litter by it, so a dune reads as grown over from further off than the clumps are drawn.
 */
export function seaOatsCover(x: number, z: number, h: number): number {
  const d = seaOatsDensity(x, z, h);
  if (d <= 0) return 0;
  const patch = bankNoise(x / 7, z / 7, 0x5ea0) * 0.65 + bankNoise(x / 2.6, z / 2.6, 0x5ea1) * 0.35;
  return d * smoothstep01(-0.45, 0.05, patch);
}

function smoothstep01(a: number, b: number, t: number): number {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** Off the walkovers and the pier's walk (with a margin), and the trails. */
function clearOfWorks(x: number, z: number): boolean {
  for (const w of northPointWalks()) if (Math.abs(z - w.z) < walkHalf(w) + 0.7 && x > w.west - 1 && x < w.east + 1) return false;
  return cayClearOf(NORTH_POINT, x, z, 1.8);
}

/** The material: the scan's blades toned to sea oats' pale grey-green and ripe gold, swaying in the sea breeze. */
function oatsMaterial(map: THREE.Texture | null): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  if (map) {
    const tex = texture(map, uv());
    const green = uv().x.lessThan(0.5);
    m.colorNode = tex.rgb.mul(mix(vec3(1.05, 0.93, 0.7), vec3(0.88, 0.97, 0.72), green.select(float(1), float(0))));
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    m.opacityNode = tex.a.mul(smoothstep(0.02, 0.15, facing).mul(0.4).add(0.6));
  }
  m.normalNode = massNormal();
  // The onshore breeze: the heads nod more than the leaves (the higher, the further), out of step clump to clump.
  const phase = hash(instanceIndex).mul(6.28);
  const bend = positionLocal.y.mul(positionLocal.y).mul(0.03);
  m.positionNode = positionLocal.add(vec3(time.mul(1.6).add(phase).sin().mul(bend).add(bend.mul(0.6)), 0, time.mul(1.2).add(phase.mul(1.7)).cos().mul(bend.mul(0.5))));
  m.name = 'sea-oats';
  return m;
}

interface Ring {
  reach: number;
  parts: { mesh: THREE.InstancedMesh; src: THREE.Matrix4 }[];
  list: number[];
}

export class SeaOats {
  readonly group = new THREE.Group();
  /** Planted cells: x, y, z, yaw, scale per clump. */
  private readonly cells = new Map<number, Float32Array | null>();
  private readonly rings: Ring[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private loading = false;
  private ready = false;
  private disposed = false;
  private dirty = false;
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly look = new THREE.Vector3();
  private readonly lastLook = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly reach: { tuft: number; lite: number };
  /** Clumps drawn per ring (tests, the perf report). */
  drawn: number[] = [];

  constructor(
    private readonly assets: AssetLibrary | null,
    tier: QualityTier,
    /** North Point's heightfield, once the island is in the view. */
    private readonly field: () => IsleField | null,
  ) {
    this.group.name = 'sea-oats';
    this.reach = RINGS[tier];
  }

  private get last(): number {
    return Math.max(this.reach.tuft, this.reach.lite);
  }

  private async load(): Promise<void> {
    this.loading = true;
    const a = this.assets;
    if (!a || !a.has(SEA_OATS_MODEL)) return;
    const gltf = await a.gltf(SEA_OATS_MODEL, 0).catch(() => null);
    if (!gltf || this.disposed) return;
    let map: THREE.Texture | null = null;
    const meshes = new Map<string, THREE.Mesh>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshes.set(mesh.name.replace(/_\d+$/, ''), mesh);
      map ??= (mesh.material as THREE.MeshStandardMaterial).map ?? null;
    });
    const mat = this.own(oatsMaterial(map));
    const find = (name: string): THREE.Mesh | undefined => [...meshes.entries()].find(([k]) => k.startsWith(name))?.[1];
    const tuft = find('sea-oats-tuft');
    const lite = find('sea-oats-lite') ?? tuft;
    for (const [mesh, reach] of [[tuft, this.reach.tuft], [lite, this.reach.lite]] as const) {
      if (!mesh || reach <= 0) continue;
      const inst = new THREE.InstancedMesh(mesh.geometry, mat, 256);
      inst.name = `sea-oats-${mesh === tuft ? 'tuft' : 'lite'}`;
      inst.count = 0;
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = true;
      this.group.add(inst);
      this.rings.push({ reach, parts: [{ mesh: inst, src: mesh.matrixWorld.clone() }], list: [] });
    }
    this.rings.sort((p, q) => p.reach - q.reach);
    this.ready = true;
    this.dirty = true;
  }

  /** The clumps of a cell. */
  private plant(i: number, j: number, f: IsleField): Float32Array | null {
    const r = cellRng(i, j);
    const x0 = BOX.west + i * CELL;
    const z0 = BOX.north + j * CELL;
    const n = Math.floor(CELL / SPACING);
    const list: number[] = [];
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const x = x0 + (a + 0.1 + 0.8 * r()) * SPACING;
        const z = z0 + (b + 0.1 + 0.8 * r()) * SPACING;
        const roll = r();
        const yaw = r() * Math.PI * 2;
        const sc = 0.85 + 0.75 * r();
        const h = isleFieldAt(f, x, z);
        if (h === undefined) continue;
        const d = seaOatsCover(x, z, h);
        if (roll > d) continue;
        if (!clearOfWorks(x, z)) continue;
        list.push(x, h - 0.04, z, yaw, sc * (0.75 + 0.35 * d));
      }
    }
    return list.length ? new Float32Array(list) : null;
  }

  /** Every cell within reach of (x, z) now (tests and screenshots). */
  plantNow(x: number, z: number): void {
    const f = this.field();
    if (!f) return;
    const span = Math.ceil(this.last / CELL) + 1;
    const [ci, cj] = [Math.floor((x - BOX.west) / CELL), Math.floor((z - BOX.north) / CELL)];
    const [nx, nz] = [Math.ceil((BOX.east - BOX.west) / CELL), Math.ceil((BOX.south - BOX.north) / CELL)];
    for (let j = Math.max(0, cj - span); j <= Math.min(nz - 1, cj + span); j++) {
      for (let i = Math.max(0, ci - span); i <= Math.min(nx - 1, ci + span); i++) if (!this.cells.has(j * nx + i)) this.cells.set(j * nx + i, this.plant(i, j, f));
    }
    this.dirty = true;
  }

  /** Once a frame. */
  update(camera: THREE.Camera): void {
    const eye = camera.position;
    const last = this.last;
    const near = eye.x > BOX.west - last && eye.x < BOX.east + last && eye.z > BOX.north - last && eye.z < BOX.south + last && eye.y < last + 40;
    this.group.visible = near && this.ready;
    if (!near) return;
    const f = this.field();
    if (!f) return;
    if (!this.loading) void this.load();
    if (!this.ready) return;
    const [nx, nz] = [Math.ceil((BOX.east - BOX.west) / CELL), Math.ceil((BOX.south - BOX.north) / CELL)];
    const [ci, cj] = [Math.floor((eye.x - BOX.west) / CELL), Math.floor((eye.z - BOX.north) / CELL)];
    const span = Math.ceil(last / CELL) + 1;
    let budget = CELLS_PER_FRAME;
    for (let ring = 0; ring <= span && budget > 0; ring++) {
      for (let j = cj - ring; j <= cj + ring && budget > 0; j++) {
        for (let i = ci - ring; i <= ci + ring && budget > 0; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring || i < 0 || j < 0 || i >= nx || j >= nz) continue;
          const key = j * nx + i;
          if (this.cells.has(key)) continue;
          this.cells.set(key, this.plant(i, j, f));
          budget--;
          this.dirty = true;
        }
      }
    }
    camera.getWorldDirection(this.look);
    if (!this.dirty && this.lastEye.distanceToSquared(eye) < 2.25 && this.look.dot(this.lastLook) > 0.995) return;
    this.dirty = false;
    this.lastEye.copy(eye);
    this.lastLook.copy(this.look);
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);
    for (const key of this.cells.keys()) {
      const [i, j] = [key % nx, Math.floor(key / nx)];
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) > span + 2) this.cells.delete(key);
    }
    for (const rd of this.rings) rd.list.length = 0;
    for (let j = cj - span; j <= cj + span; j++) {
      for (let i = ci - span; i <= ci + span; i++) {
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const planted = this.cells.get(j * nx + i);
        if (!planted) continue;
        for (let p = 0; p < planted.length; p += 5) {
          const d = Math.hypot(planted[p]! - eye.x, planted[p + 1]! - eye.y, planted[p + 2]! - eye.z);
          let r = 0;
          while (r < this.rings.length && d > this.rings[r]!.reach) r++;
          if (r >= this.rings.length) continue;
          // Only the clumps in view (they're re-listed whenever the camera moves or turns).
          this.sphere.center.set(planted[p]!, planted[p + 1]! + 0.6 * planted[p + 4]!, planted[p + 2]!);
          this.sphere.radius = 1.1 * planted[p + 4]!;
          if (!this.frustum.intersectsSphere(this.sphere)) continue;
          // Past THIN_PAST every other clump is left out: the ground's green dusting under them carries the stand on.
          if (d > THIN_PAST && (p / 5) % 2 === 1) continue;
          this.rings[r]!.list.push(p, j * nx + i);
        }
      }
    }
    this.drawn = [];
    for (const rd of this.rings) {
      const n = rd.list.length / 2;
      this.drawn.push(n);
      for (const part of rd.parts) {
        this.ensure(part, n);
        for (let e = 0; e < n; e++) {
          const planted = this.cells.get(rd.list[e * 2 + 1]!)!;
          const p = rd.list[e * 2]!;
          const sc = planted[p + 4]!;
          this.m.compose(this.v.set(planted[p]!, planted[p + 1]!, planted[p + 2]!), this.q.setFromAxisAngle(this.up, planted[p + 3]!), this.s.set(sc, sc, sc));
          part.mesh.setMatrixAt(e, this.m.multiply(part.src));
        }
        part.mesh.count = n;
        part.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** Grows an instanced mesh to hold `n` (doubling, so it rarely happens). */
  private ensure(part: { mesh: THREE.InstancedMesh }, n: number): void {
    const cap = part.mesh.instanceMatrix.count;
    if (n <= cap) return;
    let size = cap;
    while (size < n) size *= 2;
    const old = part.mesh;
    const grown = new THREE.InstancedMesh(old.geometry, old.material, size);
    grown.name = old.name;
    grown.count = 0;
    grown.frustumCulled = false;
    grown.castShadow = false;
    grown.receiveShadow = true;
    old.removeFromParent();
    old.dispose();
    this.group.add(grown);
    part.mesh = grown;
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  dispose(): void {
    this.disposed = true;
    for (const rd of this.rings) for (const p of rd.parts) p.mesh.dispose();
    this.cells.clear();
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
