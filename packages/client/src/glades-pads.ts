import * as THREE from 'three/webgpu';
import { GladeZone, gladeZoneAt, gladesBedY, WATER_LEVEL } from '@game/shared';

/**
 * Floating leaves on Sawgrass Island's still water: spatterdock and water lily pads in drifts round the gator holes,
 * the sloughs' edges and under the cypress. Without them the open water at eye height is a bare sky mirror, which no
 * real slough is. Client-only and cosmetic: no collision, no sync.
 *
 * Planted in CELL-metre cells round the camera, each cell's pads seeded by the cell (the same every visit), as one
 * instanced mesh of a cupped, notched leaf rebuilt when the camera has moved PAD_MOVE metres.
 */

type Tier = 'low' | 'medium' | 'high';

const CELL = 16;
/** How far from the camera pads are drawn (m), by tier. Small things: a pad of 0.3 m is under a pixel past this. */
export const PAD_REACH: Record<Tier, number> = { low: 0, medium: 90, high: 130 };
const PAD_MOVE = 8;
/** Most pads drawn at once, by tier. */
const PAD_CAP: Record<Tier, number> = { low: 0, medium: 4000, high: 8000 };

export interface Pad {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  /** Leaf colour (linear RGB). */
  r: number;
  g: number;
  b: number;
}

function cellRng(i: number, j: number): () => number {
  let a = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise2(x: number, z: number): number {
  const n = (ix: number, iz: number) => {
    const v = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz];
  const [ux, uz] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)];
  const a = n(ix, iz);
  const b = n(ix + 1, iz);
  const c = n(ix, iz + 1);
  const d = n(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** How thick the pads grow at (x, z), 0..1: still, shallow, sheltered water only, in drifts. */
export function padDensity(x: number, z: number): number {
  const zone = gladeZoneAt(x, z);
  if (zone !== GladeZone.Water && zone !== GladeZone.Cypress && zone !== GladeZone.Sawgrass) return 0;
  const depth = WATER_LEVEL - gladesBedY(x, z);
  // Rooted plants: not on the marl the sawgrass stands on, not in the deep middle of a hole or a creek's channel.
  if (depth < 0.35 || depth > 2.4) return 0;
  const drift = noise2(x / 19 + 3.1, z / 19 - 7.7) * 0.7 + noise2(x / 6.5, z / 6.5) * 0.3;
  const base = zone === GladeZone.Sawgrass ? 0.3 : zone === GladeZone.Cypress ? -0.05 : -0.2;
  return Math.max(0, Math.min(1, (drift - base) / 0.35));
}

/** The pads in one cell (deterministic). */
export function padsInCell(i: number, j: number): Pad[] {
  const r = cellRng(i, j);
  const out: Pad[] = [];
  const tries = 140;
  for (let k = 0; k < tries; k++) {
    const x = (i + r()) * CELL;
    const z = (j + r()) * CELL;
    const d = padDensity(x, z);
    if (d <= 0 || r() > d) continue;
    // A leaf and the few beside it: they grow in rafts from one rhizome.
    const raft = 3 + Math.floor(r() * 7);
    const tone = r();
    for (let m = 0; m < raft; m++) {
      const px = x + (r() - 0.5) * 1.4;
      const pz = z + (r() - 0.5) * 1.4;
      // Mostly fresh green leaves, some yellowing, a few dying brown ones; older leaves are bigger.
      const age = r();
      const [gr, gg, gb] = tone < 0.6 ? [0.06, 0.12, 0.03] : [0.09, 0.13, 0.035];
      const fade = age > 0.88 ? 1 : age > 0.75 ? 0.5 : 0;
      out.push({
        x: px,
        z: pz,
        yaw: r() * Math.PI * 2,
        scale: 0.13 + 0.17 * age,
        r: gr + (0.1 - gr) * fade,
        g: gg + (0.075 - gg) * fade,
        b: gb + (0.03 - gb) * fade,
      });
    }
  }
  return out;
}

/** A leaf of radius 1: round, cupped a little at the rim, with the notch to its stem. */
export function padGeometry(): THREE.BufferGeometry {
  const seg = 12;
  const notch = 0.32;
  const pos: number[] = [0, 0.02, 0];
  const nor: number[] = [0, 1, 0];
  for (let s = 0; s <= seg; s++) {
    const a = notch / 2 + (s / seg) * (Math.PI * 2 - notch);
    pos.push(Math.cos(a), 0.05, Math.sin(a));
    nor.push(0, 1, 0);
  }
  const index: number[] = [];
  for (let s = 0; s < seg; s++) index.push(0, s + 2, s + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}

export class GladePads {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh | null = null;
  private readonly geometry: THREE.BufferGeometry | null = null;
  private readonly material: THREE.Material | null = null;
  private readonly cells = new Map<string, Pad[]>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private readonly reach: number;
  private readonly cap: number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    tier: Tier,
    /** The island's box (m): no pads are looked for while the camera is far outside it. */
    private readonly box: { west: number; east: number; north: number; south: number },
  ) {
    this.group.name = 'glade-pads';
    this.reach = PAD_REACH[tier];
    this.cap = PAD_CAP[tier];
    if (!this.cap) return;
    this.geometry = padGeometry();
    // Lambert: a waxy leaf does shine, but a PBR sheen at a walker's grazing angle turned the whole raft sky-white.
    this.material = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.cap);
    this.mesh.name = 'glade-pads';
    this.mesh.count = 0;
    // Made now, not by the first setColorAt, so the material is built once with it.
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
  }

  /** Pads drawn now. */
  get drawn(): number {
    return this.mesh?.count ?? 0;
  }

  update(camera: THREE.Camera): void {
    const mesh = this.mesh;
    if (!mesh) return;
    const { x, z } = camera.position;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < PAD_MOVE) return;
    this.lastX = x;
    this.lastZ = z;
    const b = this.box;
    const R = this.reach;
    if (x < b.west - R || x > b.east + R || z < b.north - R || z > b.south + R || camera.position.y > 80) {
      mesh.count = 0;
      return;
    }
    const i0 = Math.floor((x - R) / CELL);
    const i1 = Math.floor((x + R) / CELL);
    const j0 = Math.floor((z - R) / CELL);
    const j1 = Math.floor((z + R) / CELL);
    // Drop cells well out of reach.
    for (const key of this.cells.keys()) {
      const [ci, cj] = key.split(',').map(Number) as [number, number];
      if (ci < i0 - 2 || ci > i1 + 2 || cj < j0 - 2 || cj > j1 + 2) this.cells.delete(key);
    }
    // Nearest cells first, so when the cap is reached it's the far pads that go, not a whole side of the view.
    const near: [number, number, number][] = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
        if (d <= R + CELL) near.push([d, i, j]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    let n = 0;
    const y = WATER_LEVEL + 0.035;
    for (const [, i, j] of near) {
      if (n >= this.cap) break;
      const key = `${i},${j}`;
      let pads = this.cells.get(key);
      if (!pads) {
        pads = padsInCell(i, j);
        this.cells.set(key, pads);
      }
      for (const p of pads) {
        if (n >= this.cap) break;
        if (Math.hypot(p.x - x, p.z - z) > R) continue;
        this.q.setFromAxisAngle(this.up, p.yaw);
        this.m.compose(this.v.set(p.x, y, p.z), this.q, this.s.set(p.scale, p.scale, p.scale));
        mesh.setMatrixAt(n, this.m);
        mesh.setColorAt(n, this.c.setRGB(p.r, p.g, p.b));
        n++;
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh?.dispose();
    this.geometry?.dispose();
    this.material?.dispose();
    this.cells.clear();
  }
}
