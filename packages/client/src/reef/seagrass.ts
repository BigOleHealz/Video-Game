import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cos, mix, smoothstep, normalWorld, positionLocal, sin, time, uv, vec3 } from 'three/tsl';
import { BACKDROP_BAY, CAY_BANK_BOUNDS, grassDensity, onLandOrWall, REEF_SITES, seabedY, WATER_LEVEL, waterClarity, WRECK_REACH, wreckFloorY, type Land } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { mxNoise } from './mx-noise';
import { causticLight, throughWater } from './water-light';

/** Lattice value noise in 0..1, smooth, for where the meadows are. Deterministic, so every client grows the same. */
function hash(i: number, j: number): number {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j);
  const b = hash(i + 1, j);
  const c = hash(i, j + 1);
  const d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * How much sea grass covers the bed at (x, z), 0..1: by depth (a carpet on the shelves, thin on the deep floor), broken
 * into meadows and blowouts by noise, bare in a halo round each reef (the reef's grazers crop it).
 */
export function grassCover(lands: readonly Land[], x: number, z: number): number {
  if (onLandOrWall(lands, x, z, 1)) return 0;
  const depth = WATER_LEVEL - seabedY(lands, x, z);
  const byDepth = grassDensity(depth);
  if (byDepth <= 0) return 0;
  const n = valueNoise(x / 16, z / 16) * 0.65 + valueNoise(x / 5.5 + 31, z / 5.5 - 17) * 0.35;
  // On the shelves, meadows with sandy blowouts; out on the deep floor, only scattered patches.
  const deep = depth > 7;
  let patch = Math.min(1, Math.max(0, deep ? (n - 0.5) / 0.1 : (n - 0.4) / 0.2));
  for (const s of REEF_SITES) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < s.radius + 6) patch *= Math.min(1, Math.max(0, (d - s.radius) / 6));
  }
  // None growing up through the shipwreck's floors (its holds sit at sand level).
  if (patch > 0 && Math.hypot(x - WRECK_REACH.x, z - WRECK_REACH.z) < WRECK_REACH.radius && wreckFloorY(x, z, WATER_LEVEL, 1) > -Infinity) return 0;
  return byDepth * patch;
}

/**
 * The keys' turtle grass at (x, z) (`depth` metres down), 0..1: the same meadows the keys' seabed paints
 * (cays-view.ts, its `meadow` node: keep the two in step), so the tufts stand in the dark patches and not on the sand
 * between them. Much thinner past the flats on the bank's 9 m (the meadow there is shoal grass, paint more than blades), none round a reef (its grazers crop it).
 */
export function keysGrassCover(x: number, z: number, depth: number): number {
  const smooth = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const byDepth = smooth(0.9, 2.2, depth) * smooth(12, 7, depth) * (depth < 6 ? 0.8 : 0.12);
  if (byDepth <= 0) return 0;
  const n = mxNoise(x * 0.035 + 41, z * 0.035) * 0.7 + mxNoise(x * 0.12 - 7, z * 0.12) * 0.3;
  let patch = smooth(-0.05, 0.25, n);
  for (const s of REEF_SITES) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < s.radius + 6) patch *= Math.min(1, Math.max(0, (d - s.radius) / 6));
  }
  return byDepth * patch;
}

/** Texels per metre of the cover map the sand reads (darker, greener under meadows). */
const COVER_STEP = 2;

/** The cover over the whole bay as a texture: red = cover. Sampled at (x - west, z - north) / size. */
export function grassCoverTexture(lands: readonly Land[]): THREE.DataTexture {
  const { west, east, north, south } = BACKDROP_BAY;
  const w = Math.ceil((east - west) / COVER_STEP);
  const h = Math.ceil((south - north) / COVER_STEP);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const c = grassCover(lands, west + (i + 0.5) * COVER_STEP, north + (j + 0.5) * COVER_STEP);
      data[(j * w + i) * 4] = Math.round(c * 255);
      data[(j * w + i) * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** One clump: blades in a tuft about 30 cm across, each a gently curving strap. uv.y runs 0 at the root to 1 at the tip. */
function clumpGeometry(): THREE.BufferGeometry {
  const blades = 11;
  const segs = 3;
  const positions: number[] = [];
  const uvs: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.17;
    const x0 = Math.cos(a) * r;
    const z0 = Math.sin(a) * r;
    const len = 0.22 + rnd() * 0.24;
    const width = 0.012 + rnd() * 0.007;
    const face = rnd() * Math.PI;
    const lean = 0.15 + rnd() * 0.35;
    const lx = Math.cos(a) * lean;
    const lz = Math.sin(a) * lean;
    const fx = Math.cos(face) * width;
    const fz = Math.sin(face) * width;
    const tone = 0.75 + rnd() * 0.5;
    const base = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = len * t;
      const bend = t * t * len;
      const cx = x0 + lx * bend;
      const cz = z0 + lz * bend;
      const wt = 1 - t * 0.35;
      positions.push(cx - fx * wt, y, cz - fz * wt, cx + fx * wt, y, cz + fz * wt);
      uvs.push(0, t, 1, t);
      shade.push(tone, tone);
    }
    for (let s = 0; s < segs; s++) {
      const i = base + s * 2;
      index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  // Lit as if facing up: blades this thin read as a canopy, not as cards.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(positions.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

/** How the meadows are drawn on a tier: radius round the camera and clumps per square metre at full cover. */
export interface GrassQuality {
  range: number;
  density: number;
  fromAbove: boolean;
  /** Tufts round the keys too (their meadows are painted on the seabed either way); off on Low, whose triangles the keys' reefs already fill. */
  keys: boolean;
}
export function grassQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): GrassQuality {
  if (tier === 'low') return { range: 13, density: 2.2, fromAbove: false, keys: false };
  if (tier === 'medium') return { range: 21, density: 3.4, fromAbove: refraction, keys: true };
  return { range: 28, density: 4, fromAbove: refraction, keys: true };
}

/** Cells the clumps are grown in (m). */
const CELL = 8;

/**
 * Turtle grass meadows round the camera: one instanced mesh of tufts, regrown from the cover map whenever the camera
 * crosses into another cell. Tufts sway in the surge. Nothing is drawn above water (or, on tiers that see the bottom
 * through the surface, high above it).
 */
export class Seagrass {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private geometry = clumpGeometry();
  private material: THREE.MeshStandardNodeMaterial;
  private cells = new Map<string, Float32Array>();
  private cellKey = '';
  drawn = 0;

  constructor(
    private readonly lands: readonly Land[],
    private readonly quality: GrassQuality,
  ) {
    this.group.name = 'seagrass';
    this.material = grassMaterial(quality.range);
    const capacity = Math.ceil(Math.PI * (quality.range + CELL) ** 2 * quality.density);
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'seagrass-tufts';
    this.group.add(this.mesh);
    this.group.visible = false;
  }

  update(camera: THREE.Camera): void {
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const visible = under || (this.quality.fromAbove && c.y < WATER_LEVEL + 20 && waterClarity(c.x, c.z) > SEE_THROUGH);
    this.group.visible = visible;
    if (!visible) return;
    const ci = Math.floor(c.x / CELL);
    const cj = Math.floor(c.z / CELL);
    const key = `${ci},${cj}`;
    if (key === this.cellKey) return;
    this.cellKey = key;
    const r = Math.ceil(this.quality.range / CELL);
    const r2 = (this.quality.range + CELL * 0.7) ** 2;
    let n = 0;
    const capacity = this.mesh.instanceMatrix.count;
    const array = this.mesh.instanceMatrix.array as Float32Array;
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        const cx = (ci + di + 0.5) * CELL;
        const cz = (cj + dj + 0.5) * CELL;
        if ((cx - c.x) ** 2 + (cz - c.z) ** 2 > r2) continue;
        const cell = this.cell(ci + di, cj + dj);
        const count = Math.min(cell.length / 16, capacity - n);
        array.set(cell.subarray(0, count * 16), n * 16);
        n += count;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.drawn = n;
    // Keep the cache bounded: cells far behind are regrown if the camera comes back.
    if (this.cells.size > 600) this.cells.clear();
  }

  /** The tufts of one cell, as packed matrices. */
  private cell(i: number, j: number): Float32Array {
    const key = `${i},${j}`;
    const cached = this.cells.get(key);
    if (cached) return cached;
    const out: number[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    let seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0 || 1;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tries = Math.round(CELL * CELL * this.quality.density);
    const { west, east, north, south } = BACKDROP_BAY;
    for (let t = 0; t < tries; t++) {
      const x = (i + rnd()) * CELL;
      const z = (j + rnd()) * CELL;
      const keep = rnd();
      const yaw = rnd() * Math.PI * 2;
      const size = 0.7 + rnd() * 0.6;
      const bay = x >= west && x <= east && z >= north && z <= south;
      const keys = !bay && this.quality.keys && x >= CAY_BANK_BOUNDS.west && x <= CAY_BANK_BOUNDS.east && z >= CAY_BANK_BOUNDS.north && z <= CAY_BANK_BOUNDS.south;
      if (!bay && !keys) continue;
      let bed: number;
      if (bay) {
        if (keep > grassCover(this.lands, x, z)) continue;
        bed = seabedY(this.lands, x, z);
      } else {
        // Out round the keys: on their bank and flats, as their seabed's meadows lie.
        if (onLandOrWall(this.lands, x, z, 1)) continue;
        bed = seabedY(this.lands, x, z);
        if (keep > keysGrassCover(x, z, WATER_LEVEL - bed)) continue;
      }
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, bed - 0.02, z), q, s.set(size, size * (0.8 + keep * 0.4), size));
      out.push(...m.elements);
    }
    const packed = new Float32Array(out);
    this.cells.set(key, packed);
    return packed;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.cells.clear();
    this.group.clear();
  }
}

function grassMaterial(range: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  const t = uv().y;
  const shade = attribute('shade', 'float');
  // Pale yellow-green at the root, deep green along the blade, and the browned, fouled tips old blades get.
  const green = mix(vec3(0.2, 0.3, 0.08), vec3(0.12, 0.27, 0.06), t);
  const fouled = mix(green, vec3(0.22, 0.2, 0.1), t.sub(0.7).max(0).mul(2.5));
  const base = fouled.mul(shade);
  m.colorNode = throughWater(base);
  m.emissiveNode = causticLight(0.5).mul(base).mul(normalWorld.y.abs()).mul(t);
  // The surge: tips swing together over a few metres, with a quicker flutter on top.
  const phase = positionLocal.x.mul(0.25).add(positionLocal.z.mul(0.18));
  const bend = t.mul(t).mul(0.07);
  const flutter = sin(time.mul(3.1).add(positionLocal.x.mul(4.0))).mul(0.012).mul(t);
  // Toward the edge of the drawn meadow, tufts sink into the sand instead of popping out of sight.
  const edge = smoothstep(range * 0.72, range, positionLocal.xz.sub(cameraPosition.xz).length());
  const sink = t.mul(0.45).mul(edge);
  m.positionNode = positionLocal.add(vec3(sin(time.mul(0.85).add(phase)).mul(bend).add(flutter), sink.negate(), cos(time.mul(0.7).add(phase)).mul(bend).mul(0.5)));
  return m;
}
