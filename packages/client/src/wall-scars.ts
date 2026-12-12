import * as THREE from 'three/webgpu';
import { color, float, instancedBufferAttribute, texture } from 'three/tsl';
import type { DestructibleBuilding, Destruction } from '@game/shared';
import { pockTexture, scorchTexture } from './fx-textures';

/** Scars kept at once, by tier: the oldest go first. */
export const SCAR_BUDGET = { low: { pocks: 160, scorch: 24 }, medium: { pocks: 480, scorch: 48 }, high: { pocks: 1000, scorch: 80 } } as const;
/** A pock's size (m) across its crater and dusting. */
const POCK_SIZE = 0.22;
/** How far (m) a scar stands off the wall. */
const LIFT = 0.012;
/**
 * How far (m) a scar may lie off a polygon wall piece's turned box and still be on it, and off the building's outline
 * and still be on the building: a scar marks the massing's prism, whose outline is up to 0.1 m off the fracture's.
 */
const POLY_SNAP = 0.12;

interface Scar {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  size: number;
  roll: number;
  /** The destructible chunk it's on (-1: a wall that never falls). */
  chunk: number;
  alive: boolean;
}

/** One kind of mark on walls: an instanced quad layer, a ring of the newest. */
class ScarLayer {
  readonly mesh: THREE.InstancedMesh;
  private readonly scars: Scar[] = [];
  private next = 0;
  private dirty = false;
  private readonly fade: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private r = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private n = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);

  constructor(
    name: string,
    private readonly map: THREE.Texture,
    readonly capacity: number,
    colour: number,
  ) {
    map.generateMipmaps = true;
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    const fade = instancedBufferAttribute(this.fade, 'float' as const) as unknown as ReturnType<typeof float>;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    material.colorNode = texture(map).rgb.mul(color(colour));
    material.opacityNode = texture(map).a.mul(fade);
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, capacity);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  add(s: Scar): void {
    if (this.scars.length < this.capacity) this.scars.push(s);
    else {
      this.scars[this.next] = s;
      this.next = (this.next + 1) % this.capacity;
    }
    this.dirty = true;
  }

  /** Binds the chunk-less scars `on` says lie on a chunk (`on` gives its id), and drops those it says lie on no piece (null). */
  rebind(on: (x: number, y: number, z: number) => number | null | undefined): void {
    for (const s of this.scars) {
      if (!s.alive || s.chunk >= 0) continue;
      const c = on(s.x, s.y, s.z);
      if (c === undefined) continue;
      if (c === null) {
        s.alive = false;
        this.dirty = true;
      } else s.chunk = c;
    }
  }

  /** Takes the scars off chunks that fell. */
  drop(fallen: ReadonlySet<number>): void {
    for (const s of this.scars) {
      if (s.alive && s.chunk >= 0 && fallen.has(s.chunk)) {
        s.alive = false;
        this.dirty = true;
      }
    }
  }

  get count(): number {
    let n = 0;
    for (const s of this.scars) if (s.alive) n++;
    return n;
  }

  /** Lays the instances again if anything changed. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    let i = 0;
    for (const s of this.scars) {
      if (!s.alive) continue;
      this.n.set(s.nx, s.ny, s.nz);
      this.q.setFromUnitVectors(this.z, this.n);
      this.r.setFromAxisAngle(this.z, s.roll);
      this.q.multiply(this.r);
      this.m.compose(this.p.set(s.x + s.nx * LIFT, s.y + s.ny * LIFT, s.z + s.nz * LIFT), this.q, this.s.set(s.size, s.size, 1));
      this.mesh.setMatrixAt(i, this.m);
      this.fade.setX(i, 1);
      i++;
    }
    this.mesh.count = i;
    this.mesh.visible = i > 0;
    if (!i) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
  }

  clear(): void {
    this.scars.length = 0;
    this.next = 0;
    this.dirty = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.map.dispose();
  }
}

/** What the scars need of the world: a ray that gives the surface's normal, and which chunk (if any) it met. */
export interface ScarWorld {
  surface(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { t: number; nx: number; ny: number; nz: number } | null;
  /** The ray's hit: the chunk it met, whether it was a vehicle (no scar on cars). */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { t: number; chunk?: number; vehicle?: number; prop?: number; wall?: number } | null;
  /** Whether a point is in a window pane (the glass draws its own holes). */
  inPane(x: number, y: number, z: number): boolean;
  /**
   * A point the ray met on no chunk: whether it lies on a cut polygon building all the same (the ray met its prism,
   * which stays solid until the building's hand-over ends): the standing wall piece it lies on, null for a cut building
   * but no standing wall piece (it would float over a hole), undefined for none (polyScarChunk).
   */
  polyChunk?(x: number, y: number, z: number): number | null | undefined;
}

/**
 * Where a scar at (x, y, z) lies on cut polygon building `b`: undefined if it is not on it (farther than POLY_SNAP from
 * its outline in plan, or over its roof), else the id of the wall piece it lies on (the nearest whose turned box comes
 * within POLY_SNAP of it, standing or not), or null if it lies on none (a roof's edge, a slab).
 */
export function polyScarChunk(d: Destruction, b: DestructibleBuilding, x: number, y: number, z: number): number | null | undefined {
  const source = d.polys;
  if (!b.poly || !source || y > source.base[b.poly.b]! + source.top[b.poly.b]! + POLY_SNAP || source.distance(b.poly.b, x, z) > POLY_SNAP) return undefined;
  let best: number | null = null;
  let bestGap = POLY_SNAP;
  for (const c of d.chunksOf(b)) {
    if (c.kind !== 'wall') continue;
    const cos = Math.cos(c.yaw ?? 0);
    const sin = Math.sin(c.yaw ?? 0);
    const lx = (x - c.x) * cos - (z - c.z) * sin;
    const lz = (x - c.x) * sin + (z - c.z) * cos;
    const gap = Math.hypot(Math.max(0, Math.abs(lx) - c.hx), Math.max(0, Math.abs(y - c.y) - c.hy), Math.max(0, Math.abs(lz) - c.hz));
    if (gap <= bestGap) {
      bestGap = gap;
      best = c.id;
    }
  }
  return best;
}

/**
 * Scars on walls (docs/DESTRUCTION.md, level 1 "Scarred"): bullet pocks where rounds strike a wall, and blast soot on
 * the walls round an explosion. Every building, the protected ones too. Client-only and not synced: each client marks
 * the rounds and blasts it sees. A scar on a destructible chunk goes when the chunk falls. Two instanced draws, only
 * while there are scars; the oldest are reused past the tier's budget.
 */
export class WallScars {
  readonly group = new THREE.Group();
  private readonly pocks: ScarLayer;
  private readonly scorch: ScarLayer;
  private seed = 1;

  constructor(
    private readonly world: ScarWorld,
    budget: { pocks: number; scorch: number },
  ) {
    this.pocks = new ScarLayer('scars:pocks', pockTexture(), budget.pocks, 0xffffff);
    this.scorch = new ScarLayer('scars:scorch', scorchTexture(), budget.scorch, 0x15120f);
    this.group.name = 'wall-scars';
    this.group.add(this.pocks.mesh, this.scorch.mesh);
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /**
   * A round that ended at `to`, fired from `from`: if it struck a wall (not a car, not glass, not open ground far below),
   * a pock there. Returns the strike point and the wall's normal, or null.
   */
  round(from: readonly number[], to: readonly number[]): { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null {
    let dx = to[0]! - from[0]!;
    let dy = to[1]! - from[1]!;
    let dz = to[2]! - from[2]!;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.5) return null;
    dx /= d;
    dy /= d;
    dz /= d;
    const ox = to[0]! - dx * 0.6;
    const oy = to[1]! - dy * 0.6;
    const oz = to[2]! - dz * 0.6;
    const s = this.world.surface(ox, oy, oz, dx, dy, dz, 1.2);
    if (!s || s.t === 0) return null;
    // Walls and the undersides of things, not the street (the street's own dust is enough there).
    if (s.ny > 0.7) return null;
    const hit = this.world.hit(ox, oy, oz, dx, dy, dz, 1.2);
    // Nothing on cars, street props (a palm's round trunk, a lamp that gets knocked down) or the breakable garden walls.
    if (hit?.vehicle !== undefined || hit?.prop !== undefined || hit?.wall !== undefined) return null;
    const x = ox + dx * s.t;
    const y = oy + dy * s.t;
    const z = oz + dz * s.t;
    if (this.world.inPane(x, y, z)) return null;
    const chunk = this.chunkAt(hit?.chunk, x, y, z);
    if (chunk === null) return null;
    this.pocks.add({ x, y, z, nx: s.nx, ny: s.ny, nz: s.nz, size: POCK_SIZE * (0.75 + 0.5 * this.rand()), roll: this.rand() * Math.PI * 2, chunk, alive: true });
    return { x, y, z, nx: s.nx, ny: s.ny, nz: s.nz };
  }

  /** A blast at (x, y, z) of `reach` m: soot on the walls round it, bigger the closer they stand. */
  blast(x: number, y: number, z: number, reach = 4): void {
    const RAYS = 10;
    const off = this.rand() * Math.PI * 2;
    for (let i = 0; i < RAYS; i++) {
      const a = off + (i / RAYS) * Math.PI * 2;
      // A little down first (the wall's foot, under the windows), then level and up it: the first bit of solid wall it meets.
      for (const lift of [-0.12, 0.15, 0.6, 1.2]) {
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const len = Math.hypot(1, lift);
        const s = this.world.surface(x, y + 0.3, z, dx / len, lift / len, dz / len, reach);
        if (!s || s.t === 0 || s.ny > 0.7) continue;
        const hit = this.world.hit(x, y + 0.3, z, dx / len, lift / len, dz / len, reach);
        if (hit?.vehicle !== undefined || hit?.prop !== undefined || hit?.wall !== undefined) continue;
        const px = x + (dx / len) * s.t;
        const py = y + 0.3 + (lift / len) * s.t;
        const pz = z + (dz / len) * s.t;
        if (this.world.inPane(px, py, pz)) continue;
        const chunk = this.chunkAt(hit?.chunk, px, py, pz);
        if (chunk === null) continue;
        const near = 1 - s.t / reach;
        this.scorch.add({ x: px, y: py, z: pz, nx: s.nx, ny: s.ny, nz: s.nz, size: 1.6 + 2.6 * near, roll: this.rand() * Math.PI * 2, chunk, alive: true });
        break;
      }
    }
  }

  /** The chunk a new scar at a point is on: the ray's, else a cut polygon building's wall piece (-1 for none, null for no scar). */
  private chunkAt(hit: number | undefined, x: number, y: number, z: number): number | null {
    if (hit !== undefined) return hit;
    const poly = this.world.polyChunk?.(x, y, z);
    return poly === undefined ? -1 : poly;
  }

  /**
   * A polygon building was cut: the scars left on its prism before (with no chunk: a blast's soot reaches the client
   * before the chunk ids that cut the building) are bound to the wall piece each lies on, so they go when it falls, and
   * dropped where none is (`on`: polyScarChunk for that building).
   */
  rebind(on: (x: number, y: number, z: number) => number | null | undefined): void {
    this.pocks.rebind(on);
    this.scorch.rebind(on);
  }

  /** Chunks fell: the scars on them go with them. */
  fell(chunks: readonly number[]): void {
    if (!chunks.length) return;
    const set = new Set(chunks);
    this.pocks.drop(set);
    this.scorch.drop(set);
  }

  /** How many scars show (pocks, scorch), for tests. */
  get counts(): { pocks: number; scorch: number } {
    return { pocks: this.pocks.count, scorch: this.scorch.count };
  }

  update(): void {
    this.pocks.flush();
    this.scorch.flush();
  }

  dispose(): void {
    this.pocks.dispose();
    this.scorch.dispose();
    this.group.removeFromParent();
  }
}
