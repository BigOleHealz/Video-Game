import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, texture } from 'three/tsl';
import { createRng } from '@game/shared';
import type { QualityTier } from './quality';

/**
 * Client-only gore: blood splats where bullets hit people (on the ground, and on a wall just behind them, running down
 * it), drops that fall from wounds and mark the ground, and pools that spread under bodies lying still. Blood obeys
 * gravity: every mark is cast onto the fixed world (never a car, never mid-air) and shrunk so it doesn't hang past a
 * kerb or a ledge. Nothing here is synced or touches the server: everything comes from the snapshot's shots and the
 * ragdolls already on screen. Four instanced draws, recycled oldest first.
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
  low: { decals: 24, pools: 4, spray: 0.5, wallDecals: false, fade: 20 },
  medium: { decals: 96, pools: 16, spray: 1, wallDecals: true, fade: 60 },
  high: { decals: 256, pools: 40, spray: 1.4, wallDecals: true, fade: 60 },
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
  /** Height over width (a run down a wall is tall); 1 for the rest. */
  sy?: number;
  /** The widest the quad may be drawn (m): where the surface under it runs out (a kerb, a ledge). */
  reach?: number;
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
      const size = Math.min(mark.pool > 0 ? poolRadius(mark.pool) * 2 * mark.size : mark.size, mark.reach ?? Infinity);
      this.n.set(mark.nx, mark.ny, mark.nz);
      this.q.setFromUnitVectors(this.up, this.n).multiply(this.spin.setFromAxisAngle(this.up, mark.spin));
      this.m.compose(this.p.set(mark.x, mark.y, mark.z), this.q, this.s.set(size, size * (mark.sy ?? 1), 1));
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
/**
 * Blood running down a wall from a splat: a few streaks of different lengths hanging from the top edge, thinning as
 * they go, each ending in a bead. Row 0 is the bottom (the quad's -y), so the runs hang from the top rows.
 */
export function runPixels(seed: number, w = 64, h = 128): Uint8Array {
  const rng = createRng(seed);
  const data = new Uint8Array(w * h * 4);
  const streaks = Array.from({ length: 6 }, () => ({ x: (rng.next() - 0.5) * 0.7, len: 0.25 + rng.next() * 0.7, wide: 0.025 + rng.next() * 0.035, wave: rng.next() * 6 }));
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w - 0.5;
      // 0 at the top edge, 1 at the bottom.
      const down = 1 - (j + 0.5) / h;
      let a = 0;
      // The splat's own lower edge along the top, ragged.
      const top = 0.06 + 0.03 * Math.sin(u * 23 + seed);
      if (down < top && Math.abs(u) < 0.42) a = 1 - down / top * 0.4;
      for (const s of streaks) {
        if (down > s.len + 0.04) continue;
        const along = Math.min(1, down / s.len);
        const x = s.x + Math.sin(down * 7 + s.wave) * 0.01;
        const width = s.wide * (1 - along * 0.55);
        let d = Math.abs(u - x) / width;
        // The bead at the end of the run.
        const bead = Math.hypot((u - x) / (s.wide * 0.9), (down - s.len) / (s.wide * 0.45));
        if (down > s.len) d = bead;
        else d = Math.min(d, bead);
        a = Math.max(a, Math.min(1, (1 - d) * 4));
      }
      const k = (j * w + i) * 4;
      const grain = rng.next();
      data[k] = Math.round(60 + 30 * (1 - a) + 14 * grain);
      data[k + 1] = 3;
      data[k + 2] = 4;
      data[k + 3] = Math.round(Math.max(0, a) * 235);
    }
  }
  return data;
}

function runTexture(seed: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(runPixels(seed), 64, 128);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** A fixed surface along a unit ray (never a car or a person), with its normal; null on a miss, t 0 if it starts inside one. */
export type CastRay = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => { t: number; nx: number; ny: number; nz: number } | null;

/** How far out (as a share of its quad) a splat's and a pool's blood reaches: the rest of the quad is clear. */
const SPLAT_EXTENT = 0.46;
const POOL_EXTENT = 0.42;
/** A mark lies flat on ground no steeper than this (normal's up part); steeper takes a run instead. */
const FLAT = 0.6;
const GRAVITY = 9.8;

export class Gore {
  readonly group = new THREE.Group();
  private geometry = new THREE.PlaneGeometry(1, 1);
  private splatMap = splatTexture(11, false);
  private poolMap = splatTexture(23, true);
  private runMap = runTexture(31);
  private splats: MarkLayer;
  private pools: MarkLayer;
  private drops: MarkLayer;
  private runs: MarkLayer;
  private rng = createRng(4242);
  /** Drops on their way down: they mark the ground when they land. */
  private falling: { x: number; y: number; z: number; nx: number; ny: number; nz: number; size: number; at: number }[] = [];
  private clock = 0;
  /** Hits seen, for tests. */
  hits = 0;
  /** Bodies that lost a head or a limb: their pools spread wider. */
  private heavy = new Set<string>();

  constructor(readonly profile: GoreProfile, private cast: CastRay) {
    this.splats = new MarkLayer(this.geometry, this.splatMap, profile.decals, profile.fade);
    this.pools = new MarkLayer(this.geometry, this.poolMap, profile.pools, profile.fade);
    this.drops = new MarkLayer(this.geometry, this.poolMap, Math.max(16, Math.round(profile.decals / 2)), profile.fade);
    this.runs = new MarkLayer(this.geometry, this.runMap, Math.max(8, Math.round(profile.decals / 4)), profile.fade);
    this.group.add(this.pools.mesh, this.drops.mesh, this.runs.mesh, this.splats.mesh);
    this.group.name = 'gore';
  }

  get marks(): { splats: number; pools: number; drops: number; runs: number } {
    return { splats: this.splats.active, pools: this.pools.active, drops: this.drops.active, runs: this.runs.active };
  }

  private r(): number {
    return this.rng.next();
  }

  /**
   * The ground straight below (x, y, z) within `max`: where it is and which way it faces. Null if there's nothing
   * fixed there (open water, or the ray starts inside a wall).
   */
  ground(x: number, y: number, z: number, max = 4): { y: number; nx: number; ny: number; nz: number } | null {
    const hit = this.cast(x, y, z, 0, -1, 0, max);
    if (!hit || hit.t <= 0) return null;
    const s = hit.ny < 0 ? -1 : 1;
    return { y: y - hit.t, nx: hit.nx * s, ny: hit.ny * s, nz: hit.nz * s };
  }

  /**
   * How far (m) the ground round (x, gy, z) carries on in the plane facing `n`, up to `radius`, checked along `dirs`
   * spokes in `steps`: blood mustn't hang out over a kerb, a ledge or a hole.
   */
  reach(x: number, gy: number, z: number, n: { nx: number; ny: number; nz: number }, radius: number, dirs = 8, steps = 4): number {
    let out = radius;
    for (let d = 0; d < dirs; d++) {
      const a = (d / dirs) * Math.PI * 2 + 0.3;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      for (let k = 1; k <= steps; k++) {
        const r = (radius * k) / steps;
        if (r > out) break;
        const px = x + cx * r;
        const pz = z + cz * r;
        const want = gy - (n.nx * (px - x) + n.nz * (pz - z)) / n.ny;
        const hit = this.cast(px, want + 0.3, pz, 0, -1, 0, 0.6);
        // Something solid there (a kerb, a wall's foot) hides the edge of the mark under it: fine. A drop isn't.
        if (hit && hit.t <= 0) continue;
        if (!hit || hit.t - 0.3 > 0.06) {
          out = Math.min(out, (radius * (k - 1)) / steps);
          break;
        }
      }
    }
    return out;
  }

  /** A splat flat on the ground below (x, y, z), shrunk to fit what's there. */
  private onGround(layer: MarkLayer, x: number, y: number, z: number, size: number, extent: number, mark: Partial<Mark> = {}): Mark | null {
    const g = this.ground(x, y, z);
    if (!g || g.ny < FLAT) return null;
    const room = this.reach(x, g.y, z, g, size * extent, layer === this.pools ? 8 : 6, layer === this.pools ? 5 : 3);
    if (room < 0.05) return null;
    const m: Mark = { x, y: g.y + 0.01, z, nx: g.nx, ny: g.ny, nz: g.nz, spin: this.r() * Math.PI * 2, size, age: 0, pool: 0, key: null, reach: room / extent, ...mark };
    layer.add(m);
    return m;
  }

  /**
   * A splat on the wall that faces (nx, 0, nz) at (x, y, z), if a fixed wall is really there, with blood running down
   * it from the splat towards the floor. Off a car or into the air, it falls to the ground instead.
   */
  private onWall(x: number, y: number, z: number, nx: number, nz: number, size: number): void {
    const h = Math.hypot(nx, nz) || 1;
    const wx = nx / h;
    const wz = nz / h;
    const hit = this.cast(x + wx * 0.25, y, z + wz * 0.25, -wx, 0, -wz, 0.5);
    if (!hit || hit.t <= 0 || Math.abs(hit.ny) > 0.5) {
      this.drop(x + wx * 0.15, y, z + wz * 0.15, size * 0.5);
      return;
    }
    const hx = x + wx * (0.25 - hit.t);
    const hz = z + wz * (0.25 - hit.t);
    const fh = Math.hypot(hit.nx, hit.nz) || 1;
    const fx = hit.nx / fh;
    const fz = hit.nz / fh;
    this.splats.add({ x: hx + fx * 0.01, y, z: hz + fz * 0.01, nx: fx, ny: 0, nz: fz, spin: this.r() * Math.PI * 2, size, age: 0, pool: 0, key: null });
    // The run: down from the splat's middle as far as the wall goes (not past the floor or the wall's bottom edge).
    const floor = this.ground(hx + fx * 0.05, y, hz + fz * 0.05, 4);
    let len = Math.min(0.3 + this.r() * 1.1, floor ? y - floor.y - 0.02 : 1.4);
    for (const k of [0.33, 0.66, 1]) {
      const back = this.cast(hx + fx * 0.15, y - len * k, hz + fz * 0.15, -fx, 0, -fz, 0.3);
      if (!back || back.t <= 0) {
        len *= k - 0.33;
        break;
      }
    }
    if (len < 0.1) return;
    const width = size * 0.55;
    const tall = len / 0.95;
    this.runs.add({ x: hx + fx * 0.012, y: y - tall / 2 + size * 0.05, z: hz + fz * 0.012, nx: fx, ny: 0, nz: fz, spin: 0, size: width, age: 0, pool: 0, key: null, sy: tall / width });
  }

  /** A bullet hit someone at `at`, travelling along `dir` (unit). */
  hit(at: readonly [number, number, number], dir: readonly [number, number, number], head: boolean): void {
    this.hits++;
    const [x, y, z] = at;
    const h = Math.hypot(dir[0], dir[2]) || 1;
    const fx = dir[0] / h;
    const fz = dir[2] / h;
    // The spatter flies on past them and falls: to the ground beyond, or the foot of a wall if one's in the way.
    let d = 0.4 + this.r() * 0.8;
    const wall = this.cast(x, y, z, fx, 0, fz, d + 0.1);
    if (wall) d = Math.max(0, wall.t - 0.25);
    this.onGround(this.splats, x + fx * d, y, z + fz * d, (head ? 1.1 : 0.7) + this.r() * 0.4, SPLAT_EXTENT);
    // And on a wall right behind them, at the height it came out.
    if (this.profile.wallDecals) {
      const t = this.cast(x, y, z, fx, 0, fz, 2.5);
      if (t && t.t > 0.05 && Math.abs(t.ny) < 0.5) this.onWall(x + fx * t.t, y, z + fz * t.t, t.nx, t.nz, (head ? 0.9 : 0.6) + this.r() * 0.3);
    }
  }

  /**
   * A splat of `size` (m) where a gib or a chunk landed, on a surface facing (nx, ny, nz). It goes where gravity
   * takes it: flat on the fixed ground below, or on a real wall; never on a car or in mid-air.
   */
  mark(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number): void {
    if (ny > 0.5) this.onGround(this.splats, x, y + 0.5, z, size, SPLAT_EXTENT);
    else this.onWall(x, y, z, nx, nz, size);
  }

  /**
   * A drop of blood let go at (x, y, z): it falls and marks the ground below when it lands. Returns the height of
   * that ground (for the particle's floor), or null if there's none.
   */
  drop(x: number, y: number, z: number, size = 0.12): number | null {
    const g = this.ground(x, y, z, 5);
    if (!g || g.ny < FLAT) return g ? g.y : null;
    if (this.falling.length < 64) this.falling.push({ x, y: g.y, z, nx: g.nx, ny: g.ny, nz: g.nz, size, at: this.clock + Math.sqrt((2 * Math.max(0, y - g.y)) / GRAVITY) });
    return g.y;
  }

  /** A body that lost a head or a limb bleeds out wider. */
  bleedOut(key: string): void {
    this.heavy.add(key);
    const pool = this.pools.pool(key);
    if (pool) pool.size = Math.max(pool.size, 1.5);
  }

  /**
   * Per frame: every body (or wound) bleeding onto the ground while it lies still (`key`, where it is). A pool starts
   * on the ground under each new one and spreads while it lies there, but no further than the ground goes.
   */
  update(dt: number, bodies: Iterable<{ key: string; x: number; y: number; z: number }>): void {
    this.clock += dt;
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i]!;
      if (f.at > this.clock) continue;
      this.falling.splice(i, 1);
      this.drops.add({ x: f.x, y: f.y + 0.012, z: f.z, nx: f.nx, ny: f.ny, nz: f.nz, spin: this.r() * Math.PI * 2, size: f.size * (0.8 + this.r() * 0.5), age: 0, pool: 0, key: null });
    }
    const lying = new Set<string>();
    for (const b of bodies) {
      lying.add(b.key);
      if (this.pools.pool(b.key)) continue;
      if (b.y < -0.2) continue; // in the water: the sea-life blood cloud covers that
      const g = this.ground(b.x, b.y + 0.3, b.z, 2);
      // Not on the fixed ground (lying across a car's roof): no pool until it's down.
      if (!g || b.y - g.y > 0.6) continue;
      // A wound's own pool (`key~n`) or a stump's (`key^part`) is smaller than the one under the body.
      const base = /[~^]/.test(b.key) ? 0.6 : this.heavy.has(b.key) ? 1.5 : 0.9;
      const size = base + this.r() * 0.3;
      this.onGround(this.pools, b.x, b.y + 0.3, b.z, poolRadius(1e9) * 2 * size, POOL_EXTENT, { size, pool: 0.001, key: b.key });
    }
    for (const key of this.heavy) if (!lying.has(key) && !this.pools.pool(key)) this.heavy.delete(key);
    this.pools.update(dt, (key) => lying.has(key));
    this.splats.update(dt, () => false);
    this.drops.update(dt, () => false);
    this.runs.update(dt, () => false);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.splats.dispose();
    this.pools.dispose();
    this.drops.dispose();
    this.runs.dispose();
    this.geometry.dispose();
    this.splatMap.dispose();
    this.poolMap.dispose();
    this.runMap.dispose();
  }
}
