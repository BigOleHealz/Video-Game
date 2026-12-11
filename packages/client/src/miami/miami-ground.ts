import * as THREE from 'three/webgpu';
import { coastGrid, coastWalls, insideLand, SEA_BOUNDS, squareIndex, squareSize, triangulate, type Land } from '@game/shared';
import { SEAWALL_THICKNESS, SEAWALL_TOP } from '../block-view';
import { coastNormals, faceUp, sandTone, sweep, tint, type Station } from '../beach-shore';

/**
 * Real Miami's ground (docs/MIAMI-ISLAND.md, MI3): each land's own polygon, flat at street level as its collider is
 * (physics.ts buildZone): paving on the town and mainland lands and the islands (bare until their research comes), sand
 * on the Atlantic beach with the slope walkers wade down along its seaward edges, and a seawall along every edge that
 * meets the water (water.ts coastWalls, the same edges the physics walls).
 */

/** The seawall's foot (m): below the bay bed's shallowest at the coast, so no gap shows under it. */
const WALL_FOOT = -6;
/** The ground's height over the land (a centimetre up, as the city's paving). */
const GROUND_Y = 0.01;

/** The ground and its seawalls are cut into squares this many Miami tiles a side (grid.ts), each its own mesh, so the camera's far plane culls them. */
const GROUND_TILES = 2;
/** A seawall's run is split into pieces no longer than this (m), each going to the square of its middle. */
const WALL_PIECE = 48;

export interface MiamiGroundParts {
  /** Paving over every land but the sand, a mesh a GROUND_TILES square (position, normal, uv in metres). */
  paving: THREE.BufferGeometry[];
  /** The beach: flat sand and its sloped shore (for the shore material: color and wet attributes). */
  sand: THREE.BufferGeometry[];
  /** The seawalls, a mesh a square (uv: metres along the wall, height). */
  seawall: THREE.BufferGeometry[];
}

/** Whether a point is in the sea and on none of the lands. */
const wet = (all: readonly Land[], x: number, z: number) => SEA_BOUNDS.some((b) => x > b.west && x < b.east && z > b.north && z < b.south) && !all.some((o) => insideLand(o, x, z));

/** Grows one mesh's arrays. */
class Part {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Parts by GROUND_TILES square. */
class Tiles {
  private readonly parts = new Map<string, Part>();
  at(x: number, z: number): Part {
    const key = `${squareIndex(x, GROUND_TILES)},${squareIndex(z, GROUND_TILES)}`;
    return this.parts.get(key) ?? this.parts.set(key, new Part()).get(key)!;
  }
  /** Each square's mesh, one at a time. */
  *build(): Generator<THREE.BufferGeometry> {
    for (const p of this.parts.values()) if (p.idx.length) yield p.geometry();
  }

}

/** A convex polygon (x, z) clipped to a box (Sutherland-Hodgman). */
export function clipToBox(poly: [number, number][], x0: number, x1: number, z0: number, z1: number): [number, number][] {
  const planes: [(p: [number, number]) => number][] = [[(p) => p[0] - x0], [(p) => x1 - p[0]], [(p) => p[1] - z0], [(p) => z1 - p[1]]];
  let out = poly;
  for (const [side] of planes) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const [da, db] = [side(a), side(b)];
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

/** The ground of `lands` (Miami's), with `all` (the layout's lands) to judge which edges meet the water. */
export function miamiGround(lands: readonly Land[], all: readonly Land[]): MiamiGroundParts {
  return drain(miamiGroundBuild(lands, all));
}

/** Runs a build to its end at once (tests, and anything that can't wait). */
export function drain<T>(job: Generator<void, T>): T {
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/**
 * Steps a build for about `ms` milliseconds of this frame (at least one step): its result once it's done, else
 * undefined. The client's own clock (shared code never reads one): each step is a fraction of a millisecond.
 */
export function stepFor<T>(job: Generator<void, T>, ms: number): { value: T } | undefined {
  const start = performance.now();
  do {
    const r = job.next();
    if (r.done) return { value: r.value };
  } while (performance.now() - start < ms);
  return undefined;
}

/** A land's ground triangles, and the pieces they're cut into, between a build's steps (about a millisecond). */
const TRIANGLES_A_STEP = 200;

/** miamiGround a step at a time (a land's triangles a few dozen a step, its walls, each mesh): MiamiView spreads it over frames. */
export function* miamiGroundBuild(lands: readonly Land[], all: readonly Land[]): Generator<void, MiamiGroundParts> {
  // Each ring's grid and triangles first, a step each (the largest few milliseconds apiece): everything after reuses them.
  for (const l of lands) {
    if (!l.outline || l.kind === 'bridge') continue;
    coastGrid(l.outline);
    yield;
    triangulate(l.outline);
    yield;
  }
  const paving = new Tiles();
  const sand: THREE.BufferGeometry[] = [];
  const wall = new WallBuilder();
  const T = squareSize(GROUND_TILES);
  for (const l of lands) {
    const ring = l.outline;
    if (!ring || l.kind === 'bridge') continue;
    const tris = triangulate(ring);
    yield;
    if (l.kind === 'sand') {
      // An edge faces the sea where the water is a metre out from its middle (not the town behind the beach).
      const g = coastGrid(ring);
      const n = ring.length;
      // coast-grid's edge i runs from vertex i - 1 to vertex i; sandCoast's edge k from vertex k to k + 1 (its edge k + 1).
      const seaward = (k: number) => {
        const e = (k + 1) % n;
        return wet(all, (g.ax[e]! + g.bx[e]!) / 2 + g.nxs[e]!, (g.az[e]! + g.bz[e]!) / 2 + g.nzs[e]!);
      };
      sand.push(...sandCoast(ring, tris, seaward));
      yield;
      continue;
    }
    // Each triangle cut into the squares it crosses (the coast's ear clipping leaves long slivers).
    let work = 0;
    for (let t = 0; t < tris.length; t += 3) {
      if (++work >= TRIANGLES_A_STEP) {
        work = 0;
        yield;
      }
      const tri = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!].map(([x, z]) => [x, z] as [number, number]);
      const xs = tri.map((p) => p[0]);
      const zs = tri.map((p) => p[1]);
      for (let tx = squareIndex(Math.min(...xs), GROUND_TILES); tx <= squareIndex(Math.max(...xs), GROUND_TILES); tx++) {
        for (let tz = squareIndex(Math.min(...zs), GROUND_TILES); tz <= squareIndex(Math.max(...zs), GROUND_TILES); tz++) {
          const piece = clipToBox(tri, tx * T, (tx + 1) * T, tz * T, (tz + 1) * T);
          work++;
          if (piece.length < 3) continue;
          const part = paving.at((tx + 0.5) * T, (tz + 0.5) * T);
          const v0 = part.pos.length / 3;
          for (const [x, z] of piece) {
            part.pos.push(x, GROUND_Y, z);
            part.nrm.push(0, 1, 0);
            part.uv.push(x, -z);
          }
          // A fan, wound as the triangle was (up).
          for (let k = 1; k + 1 < piece.length; k++) part.idx.push(v0, v0 + k, v0 + k + 1);
        }
      }
    }
    yield;
    wall.coast(l, coastWalls(all, l));
    yield;
  }
  const out: MiamiGroundParts = { paving: [], sand, seawall: [] };
  for (const g of paving.build()) {
    out.paving.push(g);
    yield;
  }
  for (const g of wall.tiles.build()) {
    out.seawall.push(g);
    yield;
  }
  return out;
}

/** Seawall strips along runs of walled coast edges: the face to the land, the top, the face to the water, the ends. */
class WallBuilder {
  readonly tiles = new Tiles();

  coast(l: Land, walls: Uint8Array): void {
    const g = coastGrid(l.outline!);
    const n = walls.length;
    // Runs of walled edges (coast-grid numbering: edge i from vertex i - 1 to vertex i).
    const off = walls.findIndex((w) => !w);
    const runs: number[][] = [];
    if (off < 0) runs.push(Array.from({ length: n }, (_, i) => i));
    else {
      let run: number[] = [];
      for (let k = 1; k <= n; k++) {
        const e = (off + k) % n;
        if (walls[e]) run.push(e);
        else if (run.length) {
          runs.push(run);
          run = [];
        }
      }
      if (run.length) runs.push(run);
    }
    const t = SEAWALL_THICKNESS;
    for (const run of runs) {
      const closed = run.length === n;
      // The run's points: the start of its first edge, then each edge's end; the offset out at each (mitred where two
      // walled edges meet, the edge's own normal at a run's end). Long edges get points between, every WALL_PIECE.
      const pts: WallPoint[] = [];
      const first = run[0]!;
      const at = (e: number, end: 'a' | 'b') => (end === 'a' ? [g.ax[e]!, g.az[e]!] : [g.bx[e]!, g.bz[e]!]) as [number, number];
      const push = (x: number, z: number, e1: number | null, e2: number | null) => {
        const [n1x, n1z] = e1 === null ? [g.nxs[e2!]!, g.nzs[e2!]!] : [g.nxs[e1]!, g.nzs[e1]!];
        const [n2x, n2z] = e2 === null ? [n1x, n1z] : [g.nxs[e2]!, g.nzs[e2]!];
        const dot = n1x * n2x + n1z * n2z;
        let [mx, mz] = [n1x + n2x, n1z + n2z];
        const len = Math.hypot(mx, mz) || 1;
        // A mitre's reach is 1 / cos(half the turn); past a sharp turn it's capped (the corner is bevelled by the cap).
        const reach = Math.min(2.5, 1 / Math.max(0.4, Math.sqrt((1 + dot) / 2)));
        [mx, mz] = [mx / len, mz / len];
        pts.push({ x, z, ox: x + mx * t * reach, oz: z + mz * t * reach, nx: mx, nz: mz });
      };
      const [sx, sz] = at(first, 'b');
      push(sx, sz, closed ? run[n - 1]! : null, first);
      run.forEach((e, k) => {
        const next = k + 1 < run.length ? run[k + 1]! : closed ? first : null;
        const [bx, bz] = at(e, 'b');
        const [x, z] = at(e, 'a');
        const steps = Math.ceil(Math.hypot(x - bx, z - bz) / WALL_PIECE);
        for (let q = 1; q < steps; q++) push(bx + ((x - bx) * q) / steps, bz + ((z - bz) * q) / steps, e, e);
        push(x, z, e, next);
      });
      this.strip(pts, !closed);
    }
  }

  private strip(pts: WallPoint[], ends: boolean): void {
    const TOP = SEAWALL_TOP;
    const faces: { a: (p: WallPoint) => [number, number, number]; b: (p: WallPoint) => [number, number, number]; normal: (p: WallPoint) => [number, number, number]; v: [number, number] }[] = [
      { a: (p) => [p.x, 0, p.z], b: (p) => [p.x, TOP, p.z], normal: (p) => [-p.nx, 0, -p.nz], v: [0, TOP] },
      { a: (p) => [p.x, TOP, p.z], b: (p) => [p.ox, TOP, p.oz], normal: () => [0, 1, 0], v: [0, SEAWALL_THICKNESS] },
      { a: (p) => [p.ox, TOP, p.oz], b: (p) => [p.ox, WALL_FOOT, p.oz], normal: (p) => [p.nx, 0, p.nz], v: [TOP, WALL_FOOT] },
    ];
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [p, q] = [pts[i]!, pts[i + 1]!];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1e-6) continue;
      const part = this.tiles.at((p.x + q.x) / 2, (p.z + q.z) / 2);
      for (const f of faces) {
        const v0 = part.pos.length / 3;
        const [a0, b0, a1, b1] = [f.a(p), f.b(p), f.a(q), f.b(q)];
        part.pos.push(...a0, ...b0, ...a1, ...b1);
        part.nrm.push(...f.normal(p), ...f.normal(p), ...f.normal(q), ...f.normal(q));
        part.uv.push(s, f.v[0], s, f.v[1], s + len, f.v[0], s + len, f.v[1]);
        // Wound to face its normal (the coast may run either way round): (a0, a1, b0) faces (a1 - a0) x (b0 - a0).
        const [ux, uy, uz] = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
        const [wx, wy, wz] = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]];
        const nn = f.normal(p);
        const d = (uy * wz - uz * wy) * nn[0] + (uz * wx - ux * wz) * nn[1] + (ux * wy - uy * wx) * nn[2];
        if (d >= 0) part.idx.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
        else part.idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
      }
      s += len;
    }
    if (!ends) return;
    // The ends, where the wall meets a beach or a neighbouring land (both sides drawn).
    for (const [p, q] of [[pts[0]!, pts[1]!], [pts.at(-1)!, pts.at(-2)!]] as const) {
      const [dx, dz] = [p.x - q.x, p.z - q.z];
      const len = Math.hypot(dx, dz) || 1;
      const part = this.tiles.at(p.x, p.z);
      const v0 = part.pos.length / 3;
      part.pos.push(p.x, WALL_FOOT, p.z, p.ox, WALL_FOOT, p.oz, p.ox, TOP, p.oz, p.x, TOP, p.z);
      for (let k = 0; k < 4; k++) part.nrm.push(dx / len, 0, dz / len);
      part.uv.push(0, WALL_FOOT, SEAWALL_THICKNESS, WALL_FOOT, SEAWALL_THICKNESS, TOP, 0, TOP);
      part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
    }
  }
}

interface WallPoint {
  x: number;
  z: number;
  ox: number;
  oz: number;
  nx: number;
  nz: number;
}

export function sandCoast(ring: readonly (readonly [number, number])[], tris: ArrayLike<number>, seaward: (edge: number) => boolean): THREE.BufferGeometry[] {
  const n = ring.length;
  const normals = coastNormals(ring);
  const parts: THREE.BufferGeometry[] = [];
  // Each run of seaward edges: its stations are the run's vertices, the last edge's end included.
  const runs: number[][] = [];
  const off = Array.from({ length: n }, (_, i) => i).find((i) => !seaward(i));
  if (off === undefined) runs.push(Array.from({ length: n }, (_, i) => i));
  else {
    let run: number[] = [];
    for (let k = 1; k <= n; k++) {
      const e = (off + k) % n;
      if (seaward(e)) run.push(e);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
  }
  for (const run of runs) {
    const stations: Station[] = [];
    let s = 0;
    for (const v of [...run, (run.at(-1)! + 1) % n]) {
      const [x, z] = ring[v]!;
      const last = stations.at(-1);
      if (last) s += Math.hypot(x - last.x, z - last.z);
      stations.push({ x, z, nx: normals[v]![0], nz: normals[v]![1], s });
    }
    parts.push(sweep(stations));
  }
  // The flat sand inside.
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  ring.forEach(([x, z], i) => {
    pos.set([x, 0.01, z], i * 3);
    uv.set([x, -z], i * 2);
    col.set(tint(0, sandTone(x, z)), i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setIndex(Array.from(tris));
  faceUp(g);
  g.computeVertexNormals();
  parts.push(g);
  return parts;
}
