import * as THREE from 'three/webgpu';
import { coastGrid, coastWalls, insideLand, SEA_BOUNDS, triangulate, type Land } from '@game/shared';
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

export interface MiamiGroundParts {
  /** Paving over every land but the sand (position, normal, uv in metres). */
  paving: THREE.BufferGeometry;
  /** The beach: flat sand and its sloped shore (for the shore material: color and wet attributes). */
  sand: THREE.BufferGeometry[];
  /** The seawalls (uv: metres along the wall, height). */
  seawall: THREE.BufferGeometry;
}

/** Whether a point is in the sea and on none of the lands. */
const wet = (all: readonly Land[], x: number, z: number) => SEA_BOUNDS.some((b) => x > b.west && x < b.east && z > b.north && z < b.south) && !all.some((o) => insideLand(o, x, z));

/** The ground of `lands` (Miami's), with `all` (the layout's lands) to judge which edges meet the water. */
export function miamiGround(lands: readonly Land[], all: readonly Land[]): MiamiGroundParts {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sand: THREE.BufferGeometry[] = [];
  const wall = new WallBuilder();
  for (const l of lands) {
    const ring = l.outline;
    if (!ring || l.kind === 'bridge') continue;
    const tris = triangulate(ring);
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
      continue;
    }
    const v0 = pos.length / 3;
    for (const [x, z] of ring) {
      pos.push(x, GROUND_Y, z);
      uv.push(x, -z);
    }
    for (let t = 0; t < tris.length; t++) idx.push(v0 + tris[t]!);
    wall.coast(l, coastWalls(all, l));
  }
  const paving = new THREE.BufferGeometry();
  paving.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  paving.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  paving.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  paving.setIndex(idx);
  return { paving, sand, seawall: wall.geometry() };
}

/** Seawall strips along runs of walled coast edges: the face to the land, the top, the face to the water, the ends. */
class WallBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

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
      // walled edges meet, the edge's own normal at a run's end).
      const pts: { x: number; z: number; ox: number; oz: number; nx: number; nz: number }[] = [];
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
        const [x, z] = at(e, 'a');
        push(x, z, e, next);
      });
      this.strip(pts, !closed);
    }
  }

  private strip(pts: { x: number; z: number; ox: number; oz: number; nx: number; nz: number }[], ends: boolean): void {
    const s: number[] = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
    const TOP = SEAWALL_TOP;
    // Four faces, each a row of two vertices a point: inner (land side, ground to top), top, outer (top to the foot).
    const face = (a: (p: (typeof pts)[0]) => [number, number, number], b: (p: (typeof pts)[0]) => [number, number, number], normal: (p: (typeof pts)[0]) => [number, number, number], v: [number, number]) => {
      const v0 = this.pos.length / 3;
      pts.forEach((p, i) => {
        this.pos.push(...a(p), ...b(p));
        const nn = normal(p);
        this.nrm.push(...nn, ...nn);
        this.uv.push(s[i]!, v[0], s[i]!, v[1]);
      });
      // Wound to face its normal: the coast may run either way round.
      const P = this.pos;
      const corner = (k: number) => [P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!] as const;
      let flip = false;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a0, a1, b0] = [corner(v0 + i * 2), corner(v0 + i * 2 + 1), corner(v0 + i * 2 + 2)];
        const [ux, uy, uz] = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]];
        const [wx, wy, wz] = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
        const [cx, cy, cz] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
        const nn = normal(pts[i]!);
        const d = cx * nn[0] + cy * nn[1] + cz * nn[2];
        if (Math.abs(d) > 1e-6) {
          flip = d < 0;
          break;
        }
      }
      for (let i = 0; i + 1 < pts.length; i++) {
        const [p0, p1, q0, q1] = [v0 + i * 2, v0 + i * 2 + 1, v0 + i * 2 + 2, v0 + i * 2 + 3];
        if (flip) this.idx.push(p0, p1, q0, p1, q1, q0);
        else this.idx.push(p0, q0, p1, p1, q0, q1);
      }
    };
    face((p) => [p.x, 0, p.z], (p) => [p.x, TOP, p.z], (p) => [-p.nx, 0, -p.nz], [0, TOP]);
    face((p) => [p.x, TOP, p.z], (p) => [p.ox, TOP, p.oz], () => [0, 1, 0], [0, SEAWALL_THICKNESS]);
    face((p) => [p.ox, TOP, p.oz], (p) => [p.ox, WALL_FOOT, p.oz], (p) => [p.nx, 0, p.nz], [TOP, WALL_FOOT]);
    if (!ends) return;
    // The ends, where the wall meets a beach or a neighbouring land.
    for (const [p, q] of [[pts[0]!, pts[1]!], [pts.at(-1)!, pts.at(-2)!]] as const) {
      const [dx, dz] = [p.x - q.x, p.z - q.z];
      const len = Math.hypot(dx, dz) || 1;
      const v0 = this.pos.length / 3;
      this.pos.push(p.x, WALL_FOOT, p.z, p.ox, WALL_FOOT, p.oz, p.ox, TOP, p.oz, p.x, TOP, p.z);
      for (let k = 0; k < 4; k++) this.nrm.push(dx / len, 0, dz / len);
      this.uv.push(0, WALL_FOOT, SEAWALL_THICKNESS, WALL_FOOT, SEAWALL_THICKNESS, TOP, 0, TOP);
      this.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/**
 * A sandy land with an outline (real Miami's Atlantic beach): its sand, flat at street level over the polygon (`tris`,
 * index triples into `ring`), and the sloped shore swept along each run of edges that faces the water (`seaward(i)`
 * for the edge from vertex i to i + 1), not along the edges it shares with the town behind it. Parts for
 * `shoreMaterial`.
 */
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
