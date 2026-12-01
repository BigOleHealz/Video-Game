import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, texture } from 'three/tsl';
import { createRng } from '@game/shared';
import type { QualityTier } from './quality';

/**
 * Client-only gore: blood splats where bullets hit people (on the ground, and on a wall just behind them), and pools
 * that spread under bodies lying still. Nothing here is synced or touches the server: everything comes from the
 * snapshot's shots and the ragdolls already on screen. Two instanced draws, recycled oldest first.
 */

export type GoreSetting = 'full' | 'reduced' | 'off';

export interface GoreProfile {
  /** Splats on the ground and walls alive at once. */
  decals: number;
  /** Pools under bodies alive at once. */
  pools: number;
  /** Scales the spray's droplet count. */
  spray: number;
  /** Whether a shot also marks the wall behind its target. */
  wallDecals: boolean;
  /** Seconds a splat or pool lasts before it has faded away. */
  fade: number;
}

export const GORE: Record<QualityTier, GoreProfile> = {
  low: { decals: 24, pools: 2, spray: 0.5, wallDecals: false, fade: 20 },
  medium: { decals: 96, pools: 8, spray: 1, wallDecals: true, fade: 60 },
  high: { decals: 256, pools: 24, spray: 1.4, wallDecals: true, fade: 60 },
};

/** The tier's gore, cut down for 'reduced' (fewer, shorter-lived marks, no wall splats) or null for 'off'. */
export function goreProfile(tier: QualityTier, setting: GoreSetting): GoreProfile | null {
  if (setting === 'off') return null;
  const p = GORE[tier];
  return setting === 'reduced' ? { decals: Math.max(8, Math.round(p.decals / 4)), pools: 1, spray: p.spray * 0.4, wallDecals: false, fade: Math.min(p.fade, 15) } : p;
}

/** `?gore=off|reduced` (for players who want less) wins over the saved setting; full by default. */
export function loadGoreSetting(search: string): GoreSetting {
  const flag = new URLSearchParams(search).get('gore');
  if (flag === 'off' || flag === 'reduced' || flag === 'full') return flag;
  try {
    const saved = localStorage.getItem('gore');
    if (saved === 'off' || saved === 'reduced' || saved === 'full') return saved;
  } catch {
    // Storage can be blocked: full.
  }
  return 'full';
}

/** Opacity of a mark `age` seconds old that lasts `fade` seconds: full, then gone over the last quarter. */
export function markAlpha(age: number, fade: number): number {
  const tail = fade * 0.25;
  if (age >= fade) return 0;
  return age <= fade - tail ? 1 : (fade - age) / tail;
}

/** Radius of a pool `age` seconds after the body settled (m): it spreads quickly, then slows to its full size. */
export function poolRadius(age: number, full = 0.9): number {
  return full * (1 - Math.exp(-Math.max(0, age) / 6)) + 0.08;
}

/** The oldest-first slot ring both layers use: the next slot to write, wrapping once full. */
/** Below this opacity a mark's pixel is discarded (see MarkLayer). */
export const ALPHA_CUT = 0.01;

/** How far a mark on the ground is raised: over road paint (0.03 m, over the ground the physics casts against). */
export const GROUND_LIFT = 0.025;

export class Ring {
  private next = 0;
  count = 0;
  constructor(readonly capacity: number) {}
  take(): number {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.count = Math.min(this.capacity, this.count + 1);
    return i;
  }
}

interface Mark {
  x: number; y: number; z: number;
  /** Plane normal: up for the ground, the wall's for a wall splat. */
  nx: number; ny: number; nz: number;
  spin: number;
  size: number;
  age: number;
  /** Pools: grow to this radius; splats leave it 0. */
  pool: number;
  /** The body a pool lies under, while it is still there. */
  key: string | null;
}

class MarkLayer {
  readonly mesh: THREE.InstancedMesh;
  private marks: (Mark | null)[];
  private ring: Ring;
  private fadeAttr: THREE.InstancedBufferAttribute;
  private material: THREE.MeshStandardNodeMaterial;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private spin = new THREE.Quaternion();
  private n = new THREE.Vector3();
  private up = new THREE.Vector3(0, 0, 1);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(geometry: THREE.PlaneGeometry, map: THREE.Texture, capacity: number, private fade: number) {
    this.marks = new Array<Mark | null>(capacity).fill(null);
    this.ring = new Ring(capacity);
    this.fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    this.material = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.material.colorNode = texture(map).rgb;
    this.material.opacityNode = texture(map).a.mul(instancedDynamicBufferAttribute(this.fadeAttr));
    // Throw away the clear part of the quad. Blending keeps it out of the colour, but not out of the normal buffer the
    // ambient occlusion reads (that target isn't blended): where a splat's quad hung past a ledge it stamped its own
    // facing over the wall behind, and the occlusion drew a dark square there.
    this.material.alphaTest = ALPHA_CUT;
    this.mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Marks still showing. */
  get active(): number {
    return this.marks.reduce((n, m) => n + (m && m.age < this.fade ? 1 : 0), 0);
  }

  add(mark: Mark): void {
    // On the ground, ride over the road paint (3 cm up, block-view.ts) so crosswalks and lines don't hide it.
    if (mark.ny > 0.7) mark.y += GROUND_LIFT;
    this.marks[this.ring.take()] = mark;
  }

  pool(key: string): Mark | undefined {
    return this.marks.find((m) => m?.key === key) ?? undefined;
  }

  update(dt: number, bleeding: (key: string) => boolean): void {
    let n = 0;
    for (const mark of this.marks) {
      if (!mark) continue;
      if (mark.key !== null && !bleeding(mark.key)) mark.key = null;
      // A pool keeps spreading while the body lies in it, and only starts to fade once it's gone.
      if (mark.key === null) mark.age += dt;
      else mark.pool += dt;
      const alpha = markAlpha(mark.age, this.fade);
      if (alpha <= 0) continue;
      const size = mark.pool > 0 ? poolRadius(mark.pool) * 2 * mark.size : mark.size;
      this.n.set(mark.nx, mark.ny, mark.nz);
      this.q.setFromUnitVectors(this.up, this.n).multiply(this.spin.setFromAxisAngle(this.up, mark.spin));
      this.m.compose(this.p.set(mark.x, mark.y, mark.z), this.q, this.s.set(size, size, 1));
      this.mesh.setMatrixAt(n, this.m);
      this.fadeAttr.setX(n, alpha);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    this.mesh.dispose();
  }
}

/** A blood splat: a dense middle, ragged lobes and a few flung drops, dark and wet. `pool` makes a rounder, smoother one. */
/** The splat's RGBA pixels, `size` square: lobes with ragged, noisy edges; a splat adds streaks and flung drops. */
export function splatPixels(seed: number, pool: boolean, size = 128): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(seed);
  // Smooth value noise on a 16-cell lattice, for ragged edges.
  const cells = 16;
  const lattice = Array.from({ length: (cells + 1) * (cells + 1) }, () => rng.next());
  const noise = (u: number, v: number): number => {
    const x = (u + 0.5) * cells;
    const y = (v + 0.5) * cells;
    const i = Math.min(cells - 1, Math.floor(x));
    const j = Math.min(cells - 1, Math.floor(y));
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number): number => lattice[b * (cells + 1) + a]!;
    return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy;
  };
  type Blob = { x: number; y: number; r: number; stretch: number; angle: number };
  const blobs: Blob[] = Array.from({ length: pool ? 7 : 8 }, () => {
    const a = rng.next() * Math.PI * 2;
    const d = (pool ? 0.13 : 0.12) * rng.next();
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: (pool ? 0.17 : 0.08) + rng.next() * (pool ? 0.08 : 0.08), stretch: 1, angle: 0 };
  });
  if (!pool) {
    // Streaks thrown outwards, then drops past their ends.
    for (let n = 0; n < 7; n++) {
      const a = rng.next() * Math.PI * 2;
      const d = 0.14 + rng.next() * 0.12;
      blobs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.025 + rng.next() * 0.025, stretch: 2.5 + rng.next() * 2, angle: a });
    }
    for (let n = 0; n < 16; n++) {
      const a = rng.next() * Math.PI * 2;
      const d = 0.26 + rng.next() * 0.2;
      blobs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.008 + rng.next() * 0.022, stretch: 1, angle: 0 });
    }
  }
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      const wobble = (noise(u, v) - 0.5) * (pool ? 0.35 : 0.5);
      let a = 0;
      for (const b of blobs) {
        const dx = u - b.x;
        const dy = v - b.y;
        // Distance in the blob's own frame, squashed across its streak direction.
        const c = Math.cos(b.angle);
        const sn = Math.sin(b.angle);
        const along = (dx * c + dy * sn) / b.stretch;
        const across = -dx * sn + dy * c;
        a = Math.max(a, (1 - Math.hypot(along, across) / (b.r * (1 + wobble))) * 7);
      }
      a = Math.max(0, Math.min(1, a));
      // Thick blood is near black-red; the thin edge is a little brighter.
      const k = (j * size + i) * 4;
      const thick = noise(v * 0.7, u * 0.7);
      // (Dark: the street is lit bright, and blood's albedo is low.)
      data[k] = Math.round(62 + 45 * (1 - a) + 16 * thick);
      data[k + 1] = Math.round(2 + 3 * thick);
      data[k + 2] = Math.round(3 + 3 * thick);
      data[k + 3] = Math.round(a * 255);
    }
  }
  return data;
}

function splatTexture(seed: number, pool: boolean): THREE.DataTexture {
  const size = 128;
  const tex = new THREE.DataTexture(splatPixels(seed, pool, size), size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** The world queries gore needs: a ray against static geometry (walls, ground), t to the hit or null. */
export type CastRay = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => number | null;

export class Gore {
  readonly group = new THREE.Group();
  private geometry = new THREE.PlaneGeometry(1, 1);
  private splatMap = splatTexture(11, false);
  private poolMap = splatTexture(23, true);
  private splats: MarkLayer;
  private pools: MarkLayer;
  private rng = createRng(4242);
  /** Hits seen, for tests. */
  hits = 0;
  /** Bodies that lost a head or a limb: their pools spread wider. */
  private heavy = new Set<string>();

  constructor(readonly profile: GoreProfile, private cast: CastRay) {
    this.splats = new MarkLayer(this.geometry, this.splatMap, profile.decals, profile.fade);
    this.pools = new MarkLayer(this.geometry, this.poolMap, profile.pools, profile.fade);
    this.group.add(this.pools.mesh, this.splats.mesh);
    this.group.name = 'gore';
  }

  get marks(): { splats: number; pools: number } {
    return { splats: this.splats.active, pools: this.pools.active };
  }

  private r(): number {
    return this.rng.next();
  }

  /** A bullet hit someone at `at`, travelling along `dir` (unit), from a body standing on `ground` (y). */
  hit(at: readonly [number, number, number], dir: readonly [number, number, number], ground: number, head: boolean): void {
    this.hits++;
    const [x, y, z] = at;
    const h = Math.hypot(dir[0], dir[2]) || 1;
    const fx = dir[0] / h;
    const fz = dir[2] / h;
    // A splat on the ground just past them, where the spatter lands.
    const fall = this.groundBelow(x + fx * (0.4 + this.r() * 0.8), ground + 1, z + fz * (0.4 + this.r() * 0.8), ground);
    this.splats.add({ x: fall.x, y: fall.y + 0.01, z: fall.z, nx: 0, ny: 1, nz: 0, spin: this.r() * Math.PI * 2, size: (head ? 1.1 : 0.7) + this.r() * 0.4, age: 0, pool: 0, key: null });
    // And on a wall right behind them, at the height it came out.
    if (this.profile.wallDecals) {
      const t = this.cast(x, y, z, fx, 0, fz, 2.5);
      if (t !== null && t > 0.05) {
        this.splats.add({ x: x + fx * (t - 0.02), y, z: z + fz * (t - 0.02), nx: -fx, ny: 0, nz: -fz, spin: this.r() * Math.PI * 2, size: (head ? 0.9 : 0.6) + this.r() * 0.3, age: 0, pool: 0, key: null });
      }
    }
  }

  /** A splat of `size` (m) at a point on a surface facing (nx, ny, nz): where a gib or a chunk landed. */
  mark(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number): void {
    this.splats.add({ x: x + nx * 0.01, y: y + ny * 0.01, z: z + nz * 0.01, nx, ny, nz, spin: this.r() * Math.PI * 2, size, age: 0, pool: 0, key: null });
  }

  /** A body that lost a head or a limb bleeds out wider. */
  bleedOut(key: string): void {
    this.heavy.add(key);
    const pool = this.pools.pool(key);
    if (pool) pool.size = Math.max(pool.size, 1.5);
  }

  private groundBelow(x: number, y: number, z: number, fallback: number): { x: number; y: number; z: number } {
    const t = this.cast(x, y, z, 0, -1, 0, 3);
    return { x, y: t === null ? fallback : y - t, z };
  }

  /**
   * Per frame: every body lying still (`key`, pelvis), and whether it still is. A pool starts under each new one and
   * spreads while it lies there.
   */
  update(dt: number, bodies: Iterable<{ key: string; x: number; y: number; z: number }>): void {
    const lying = new Set<string>();
    for (const b of bodies) {
      lying.add(b.key);
      if (this.pools.pool(b.key)) continue;
      if (b.y < -0.2) continue; // in the water: the sea-life blood cloud covers that
      const g = this.groundBelow(b.x, b.y + 0.3, b.z, b.y - 0.12);
      this.pools.add({ x: b.x, y: g.y + 0.015, z: b.z, nx: 0, ny: 1, nz: 0, spin: this.r() * Math.PI * 2, size: (this.heavy.has(b.key) ? 1.5 : 0.9) + this.r() * 0.3, age: 0, pool: 0.001, key: b.key });
    }
    for (const key of this.heavy) if (!lying.has(key) && !this.pools.pool(key)) this.heavy.delete(key);
    this.pools.update(dt, (key) => lying.has(key));
    this.splats.update(dt, () => false);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.splats.dispose();
    this.pools.dispose();
    this.geometry.dispose();
    this.splatMap.dispose();
    this.poolMap.dispose();
  }
}
