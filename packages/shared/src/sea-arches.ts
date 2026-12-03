import { ARCH_FLOOR, ARCH_SITE, archToWorld, roundRect, SPUR, worldToArch, WATER_LEVEL } from './water';

/*
 * The Arches: a limestone spur standing out from the reef wall on the plateau's west side, past West Ledge reef, with a
 * tunnel bored through it from the deep floor at its nose that turns and climbs as a chimney to come out on its back,
 * a blowhole up from the tunnel's roof where the light comes down, and a free-standing arch at the wall's foot beside it.
 *
 * The rock is one signed distance field (archRock: negative inside the stone). Everything else comes from it: the
 * surface mesh (archMesh, by surface nets) is what the client draws and what the physics' trimesh is, so a swimmer, a
 * shot and the camera meet the rock where it is drawn. Under the spur the seabed is let down to the deep floor
 * (archFloorDrop), so the tunnel isn't under the ground; the spur's own stone stands where the wall was.
 *
 * Positions here are in the site's frame: u metres out from the plateau's edge (west, -x), v along it (north, -z), y
 * world height. Pure and seeded: every client and the server build the same rock.
 */

/** The site's centre in the world (between the spur and the arch), for sea life and the map. */
export const ARCH_CENTRE = { x: ARCH_SITE.x - 36, z: ARCH_SITE.z - 8 } as const;

/** The box (site frame) the rock fills: nothing of it is outside. */
export const ARCH_BOUNDS = { u0: 2, u1: 64, v0: -16, v1: 40, y0: ARCH_FLOOR - 3, y1: WATER_LEVEL - 9 } as const;

/** The spur's back, depth below the surface at its root and how much deeper per metre out. */
const SPUR_TOP_DEPTH = 11.5;
const SPUR_TOP_FALL = 0.36;

/** The tunnel's centre line (site frame, y world) and its radius at each point. */
export const TUNNEL: readonly { u: number; v: number; y: number; r: number }[] = [
  { u: 50, v: -0.5, y: ARCH_FLOOR + 2.4, r: 2.6 },
  { u: 40, v: 0.8, y: ARCH_FLOOR + 2.7, r: 2.4 },
  { u: 30, v: -0.6, y: ARCH_FLOOR + 3.4, r: 2.4 },
  { u: 23, v: 0.6, y: ARCH_FLOOR + 9, r: 2.2 },
  { u: 18, v: 0, y: ARCH_FLOOR + 17, r: 2.1 },
  { u: 15, v: -0.4, y: WATER_LEVEL - SPUR_TOP_DEPTH - (15 - 8) * SPUR_TOP_FALL + 4, r: 2.2 },
];
/** The blowhole: up from the tunnel's roof to the spur's back (a diver fits). */
export const BLOWHOLE = { u: 36, v: 0.4, r: 1.2 } as const;

/** The free-standing arch at the wall's foot: centre on the floor, the way through it, its span and its thickness. */
export const ARCH = { u: 47, v: 26, yaw: 0.45, span: 10, thick: 2.8 } as const;

const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

/** Distance from p to the segment ab, and where along it (0..1). */
function segment(px: number, py: number, pz: number, a: { u: number; v: number; y: number }, b: { u: number; v: number; y: number }): { d: number; t: number } {
  const bx = b.u - a.u;
  const by = b.y - a.y;
  const bz = b.v - a.v;
  const t = Math.min(1, Math.max(0, ((px - a.u) * bx + (py - a.y) * by + (pz - a.v) * bz) / (bx * bx + by * by + bz * bz)));
  return { d: Math.hypot(px - a.u - bx * t, py - a.y - by * t, pz - a.v - bz * t), t };
}

/** Smooth seeded value noise in 3D, -1..1. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (i: number, j: number, k: number): number => {
    let n = Math.imul(ix + i, 374761393) ^ Math.imul(iy + j, 668265263) ^ Math.imul(iz + k, 1274126177) ^ Math.imul(seed, 0x27d4eb2d);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
  };
  const a = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const b = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const c = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const d = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const e = a + (b - a) * uy;
  const f = c + (d - c) * uy;
  return e + (f - e) * uz;
}

/**
 * The rock at (u, y, v) in the site's frame: signed distance (m, roughly), negative inside the stone. Weathered: lumpy
 * at two scales, banded in thin strata, the tunnel's walls knobbly.
 */
export function archRock(u: number, y: number, v: number): number {
  const lump = noise3(u * 0.22, y * 0.22, v * 0.22, 11) * 1.1 + noise3(u * 0.6, y * 0.6, v * 0.6, 12) * 0.4;
  const strata = Math.sin(y * 1.7 + noise3(u * 0.08, 0, v * 0.08, 13) * 3) * 0.18;
  // The spur: its footprint, flaring at the foot, under its back (which falls away out to sea and is rounded off).
  const flare = Math.max(0, 3 - (y - ARCH_FLOOR)) * 0.9;
  // Its sides bulge out a few metres (big buttresses, overhangs here and there) so it isn't a block, and cave in a
  // little (no more than a metre: the bed under the spur is let down from 1.5 m inside its footprint, water.ts).
  const bulge = Math.max(-1, noise3(u * 0.07, y * 0.1, v * 0.07, 16) * 2.6 + noise3(u * 0.16, y * 0.13, v * 0.16, 17) * 1.1);
  const foot = roundRect(u - SPUR.u, v - SPUR.v, SPUR.hu + flare, SPUR.hv + flare + Math.max(0, u - 30) * -0.08, SPUR.round) + bulge;
  const back = WATER_LEVEL - SPUR_TOP_DEPTH - Math.max(0, u - 8) * SPUR_TOP_FALL + noise3(u * 0.12, 0, v * 0.12, 14) * 1.2;
  let d = smax(foot, y - back, 3);
  // The arch: a ring stood on the floor, the way through it along `yaw`.
  const au = u - ARCH.u;
  const av = v - ARCH.v;
  const along = au * Math.cos(ARCH.yaw) + av * Math.sin(ARCH.yaw);
  const across = -au * Math.sin(ARCH.yaw) + av * Math.cos(ARCH.yaw);
  const ay = y - (ARCH_FLOOR - 1.2);
  const ring = Math.hypot(Math.hypot(across, ay) - ARCH.span, along) - ARCH.thick - Math.max(0, 2.5 - ay) * 0.35;
  d = smin(d, ring, 1.2);
  d += lump + strata;
  // The tunnel and the blowhole, cut out.
  let bore = Infinity;
  for (let i = 0; i + 1 < TUNNEL.length; i++) {
    const a = TUNNEL[i]!;
    const b = TUNNEL[i + 1]!;
    const s = segment(u, y, v, a, b);
    // A sea cave, not a pipe: the bore swells and pinches along its length, and opens out into a mouth at the sea end.
    const swell = noise3(u * 0.25, y * 0.25, v * 0.25, 18) * 0.5;
    const mouth = i === 0 ? Math.max(0, u - 42) * (0.45 + noise3(u * 0.3, y * 0.3, v * 0.3, 20) * 0.15) : 0;
    bore = Math.min(bore, s.d - (a.r + (b.r - a.r) * s.t) - swell - mouth);
  }
  const holeTop = WATER_LEVEL - SPUR_TOP_DEPTH - (BLOWHOLE.u - 8) * SPUR_TOP_FALL + 3;
  const hole = Math.max(Math.hypot(u - BLOWHOLE.u, v - BLOWHOLE.v) - BLOWHOLE.r, ARCH_FLOOR + 2 - y, y - holeTop);
  const cut = Math.min(bore, hole) + noise3(u * 0.45, y * 0.45, v * 0.45, 15) * 0.55 + noise3(u * 1.3, y * 1.3, v * 1.3, 19) * 0.2;
  return smax(d, -cut, 0.8);
}

/** The rock at a world point. */
export function archRockAt(x: number, y: number, z: number): number {
  const { u, v } = worldToArch(x, z);
  return archRock(u, y, v);
}

/** Whether (x, z) is anywhere near the site (quick rejection before asking the rock). */
export function nearArches(x: number, z: number, pad = 0): boolean {
  const { u, v } = worldToArch(x, z);
  return u > ARCH_BOUNDS.u0 - pad && u < ARCH_BOUNDS.u1 + pad && v > ARCH_BOUNDS.v0 - pad && v < ARCH_BOUNDS.v1 + pad;
}

/** Whether a ball of radius `r` at (x, y, z) touches the rock (sea life keeps out of it). */
export function archTouches(x: number, y: number, z: number, r: number): boolean {
  if (!nearArches(x, z, r) || y > ARCH_BOUNDS.y1 + r) return false;
  return archRockAt(x, y, z) < r;
}

/** A triangle mesh: positions (x, y, z world) and triangle indices. */
export interface ArchMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const meshes = new Map<number, ArchMesh>();

/**
 * The rock's surface as a triangle mesh at `cell` metres (naive surface nets: one vertex per cell the surface passes
 * through, at the average of its edge crossings; a quad across each crossed edge). Built once per cell size and kept
 * (a pure lookup table). Faces wind outward, out of the stone.
 */
export function archMesh(cell: number): ArchMesh {
  const cached = meshes.get(cell);
  if (cached) return cached;
  const build = archMeshSteps(cell);
  for (;;) {
    const step = build.next();
    if (step.done) return step.value;
  }
}

/** Whether the mesh at `cell` is built already (archMesh won't stall). */
export function archMeshReady(cell: number): boolean {
  return meshes.has(cell);
}

/**
 * archMesh a little at a time: each step is one row of the grid (well under a millisecond), so a client can spread
 * the build over frames and never hitch. The finished mesh is kept, as archMesh keeps it.
 */
export function* archMeshSteps(cell: number): Generator<void, ArchMesh> {
  const cached = meshes.get(cell);
  if (cached) return cached;
  const b = ARCH_BOUNDS;
  const nu = Math.ceil((b.u1 - b.u0) / cell) + 1;
  const ny = Math.ceil((b.y1 - b.y0) / cell) + 1;
  const nv = Math.ceil((b.v1 - b.v0) / cell) + 1;
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nu + i;
  const field = new Float32Array(nu * ny * nv);
  for (let k = 0; k < nv; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nu; i++) field[at(i, j, k)] = archRock(b.u0 + i * cell, b.y0 + j * cell, b.v0 + k * cell);
      yield;
    }
  }
  // One vertex per crossed cell.
  const vertexOf = new Int32Array((nu - 1) * (ny - 1) * (nv - 1)).fill(-1);
  const cellAt = (i: number, j: number, k: number): number => (k * (ny - 1) + j) * (nu - 1) + i;
  const pos: number[] = [];
  const corner = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ] as const;
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ] as const;
  const f = new Float64Array(8);
  for (let k = 0; k < nv - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nu - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const [di, dj, dk] = corner[c]!;
          f[c] = field[at(i + di, j + dj, k + dk)]!;
          if (f[c]! < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, c] of edges) {
          const fa = f[a]!;
          const fc = f[c]!;
          if (fa < 0 === fc < 0) continue;
          const t = fa / (fa - fc);
          const [ai, aj, ak] = corner[a]!;
          const [ci, cj, ck] = corner[c]!;
          sx += ai + (ci - ai) * t;
          sy += aj + (cj - aj) * t;
          sz += ak + (ck - ak) * t;
          n++;
        }
        vertexOf[cellAt(i, j, k)] = pos.length / 3;
        const u = b.u0 + (i + sx / n) * cell;
        const v = b.v0 + (k + sz / n) * cell;
        const w = archToWorld(u, v);
        pos.push(w.x, b.y0 + (j + sy / n) * cell, w.z);
      }
    }
    yield;
  }
  // A quad across each crossed grid edge, between the four cells round it.
  const idx: number[] = [];
  const quad = (a: number, b2: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b2 < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, b2, c, a, c, d);
    else idx.push(a, c, b2, a, d, c);
  };
  for (let k = 1; k < nv - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nu - 1; i++) {
        const here = field[at(i, j, k)]! < 0;
        // Edge along u (i -> i+1).
        if (i < nu - 1 && here !== field[at(i + 1, j, k)]! < 0) quad(vertexOf[cellAt(i, j - 1, k - 1)]!, vertexOf[cellAt(i, j, k - 1)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j - 1, k)]!, here);
        // Edge along y.
        if (j < ny - 1 && here !== field[at(i, j + 1, k)]! < 0) quad(vertexOf[cellAt(i - 1, j, k - 1)]!, vertexOf[cellAt(i - 1, j, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j, k - 1)]!, here);
        // Edge along v.
        if (k < nv - 1 && here !== field[at(i, j, k + 1)]! < 0) quad(vertexOf[cellAt(i - 1, j - 1, k)]!, vertexOf[cellAt(i, j - 1, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i - 1, j, k)]!, here);
      }
    }
    yield;
  }
  const done = meshes.get(cell);
  if (done) return done;
  const mesh = { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
  meshes.set(cell, mesh);
  return mesh;
}

/** The cell size (m) of the mesh the physics uses (and Low draws). */
export const ARCH_COLLISION_CELL = 0.8;
