import * as THREE from 'three/webgpu';
import { hasBarrier, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, type Viaduct } from '@game/shared';

/**
 * The airport interchange's ramps (shared/world/airport-interchange.ts) as meshes: any viaduct's centreline swept into
 * its road, a trapezoid box girder, F-shape barriers where it has them (plain walls on Low), and single columns down to the sea bed. A
 * section's points are (u, y): u metres right of the direction of travel, y over the road.
 */

type Part = THREE.BufferGeometry;

interface Station {
  x: number;
  z: number;
  h: number;
  /** Plan distance along the viaduct. */
  s: number;
  /** Unit right of travel, averaged over the segments either side so the sections meet without a crack. */
  rx: number;
  rz: number;
}

/**
 * The viaduct's points thinned to those a straight chord can't stand in for within `tolerance` metres (in plan and
 * height): the long straights and grades come down to a few stations, the loop keeps its curve.
 */
export function stationsOf(v: Viaduct, tolerance: number): Station[] {
  const p = v.points;
  const keep = [0];
  let a = 0;
  for (let b = 2; b < p.length; b++) {
    const [pa, pb] = [p[a]!, p[b]!];
    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
    // Every point between a and b within tolerance of the chord a..b?
    let ok = true;
    for (let i = a + 1; i < b && ok; i++) {
      const t = (v.s[i]! - v.s[a]!) / (v.s[b]! - v.s[a]!);
      const [cx, cz, ch] = [pa.x + (pb.x - pa.x) * t, pa.z + (pb.z - pa.z) * t, pa.h + (pb.h - pa.h) * t];
      if (Math.hypot(p[i]!.x - cx, p[i]!.z - cz) > tolerance || Math.abs(p[i]!.h - ch) > tolerance * 0.5) ok = false;
    }
    if (!ok || len > 60) {
      keep.push(b - 1);
      a = b - 1;
    }
  }
  keep.push(p.length - 1);
  return keep.map((i, k) => {
    const prev = p[keep[Math.max(0, k - 1)]!]!;
    const next = p[keep[Math.min(keep.length - 1, k + 1)]!]!;
    const [dx, dz] = [next.x - prev.x, next.z - prev.z];
    const l = Math.hypot(dx, dz) || 1;
    return { x: p[i]!.x, z: p[i]!.z, h: p[i]!.h, s: v.s[i]!, rx: -dz / l, rz: dx / l };
  });
}

/**
 * Sweeps one edge of a section (from point k to k + 1) along the stations: a quad per gap, its face looking the way
 * edge x forward points (the section is walked so that's outward). UVs in metres: along the road, and down the edge.
 */
function sweep(st: readonly Station[], a: [number, number], b: [number, number]): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const edge = Math.hypot(b[0] - a[0], b[1] - a[1]);
  st.forEach((q, i) => {
    for (const [u, y] of [a, b]) pos.push(q.x + q.rx * u, q.h + y, q.z + q.rz * u);
    uv.push(q.s, 0, q.s, edge);
    if (i > 0) {
      const k = (i - 1) * 2;
      // A = this edge's start at the previous station, B its end there, C and D the same at this one.
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function sweepSection(st: readonly Station[], section: readonly [number, number][]): Part[] {
  const out: Part[] = [];
  for (let k = 0; k + 1 < section.length; k++) out.push(sweep(st, section[k]!, section[k + 1]!));
  return out;
}

/** The stations of a viaduct in x0 <= x < x1 (by each gap's middle), as runs, each with its neighbours to close it. */
function runsIn(st: readonly Station[], x0: number, x1: number, keep: (a: Station, b: Station) => boolean = () => true): Station[][] {
  const runs: Station[][] = [];
  let run: Station[] = [];
  for (let i = 0; i + 1 < st.length; i++) {
    const [a, b] = [st[i]!, st[i + 1]!];
    const mid = (a.x + b.x) / 2;
    if (mid >= x0 && mid < x1 && keep(a, b)) {
      if (!run.length) run.push(a);
      run.push(b);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

/** Column spacing under a ramp (m). */
const PIER_SPACING = 36;
/** The column and its cap (m). */
const COLUMN = 1.8;

/**
 * A ramp's meshes over x0..x1: the road (asphalt) and its structure (concrete). `under(x, z, h)` says whether another
 * road runs below this one there (no column may stand through it); `seabed` where a column stands.
 */
export function rampParts(v: Viaduct, x0: number, x1: number, seabed: (x: number, z: number) => number, under: (x: number, z: number, h: number) => boolean, fine = false): { road: Part[]; structure: Part[] } {
  const st = stationsOf(v, 0.04);
  const w = v.width / 2;
  const bw = VIADUCT_BARRIER_WIDTH;
  const d = v.depth;
  const road: Part[] = [];
  const structure: Part[] = [];
  for (const run of runsIn(st, x0, x1)) {
    // Which sides have a barrier at each station (the lines are painted only along those: see rampMarkings).
    const r = sweep(run, [-w, 0.005], [w, 0.005]);
    const edges = run.flatMap((q) => { const e = [hasBarrier(v, -1, q.s) ? 1 : 0, hasBarrier(v, 1, q.s) ? 1 : 0]; return [...e, ...e]; });
    r.setAttribute('edges', new THREE.Float32BufferAttribute(edges, 2));
    road.push(r);
    structure.push(...sweepSection(run, [[w, 0], [w, -0.3], [w - 1.2, -0.35], [w - 2, -d], [-w + 2, -d], [-w + 1.2, -0.35], [-w, -0.3], [-w, 0]]));
  }
  // Barriers where the ramp has them (not where it runs open beside a carriageway or another ramp).
  for (const side of [-1, 1] as const) {
    const has = (a: Station, b: Station) => hasBarrier(v, side, (a.s + b.s) / 2);
    // The highway's F-shape profile (highway-view.ts deckParts): toe, break, the top's road edge, its back, the back's foot.
    // On Low a plain wall (the ramps are in view from the spawn's side of the bay, and Low's triangles are tight).
    const section: [number, number][] = !fine
      ? (side < 0 ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + bw, VIADUCT_BARRIER], [-w + bw, 0]] : [[w - bw, 0], [w - bw, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]])
      : side < 0
        ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + 0.2, VIADUCT_BARRIER], [-w + bw - 0.17, 0.33], [-w + bw - 0.08, 0.08], [-w + bw, 0]]
        : [[w - bw, 0], [w - bw + 0.08, 0.08], [w - bw + 0.17, 0.33], [w - 0.2, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]];
    for (const run of runsIn(st, x0, x1, has)) structure.push(...sweepSection(run, section));
  }
  // Columns: under the girder's middle, wherever it's well clear of the water and no road runs underneath.
  const length = v.s.at(-1)!;
  for (let s = PIER_SPACING / 2; s < length; s += PIER_SPACING) {
    const i = v.s.findIndex((q) => q >= s);
    const p = v.points[Math.max(0, i)]!;
    if (p.x < x0 || p.x >= x1) continue;
    const soffit = p.h - d;
    if (soffit < WATER_LEVEL + 1.5 || under(p.x, p.z, p.h)) continue;
    const foot = Math.min(seabed(p.x, p.z), WATER_LEVEL - 1);
    const column = new THREE.BoxGeometry(COLUMN, soffit - foot, COLUMN * 1.6).translate(0, (soffit + foot) / 2, 0);
    const cap = new THREE.BoxGeometry(COLUMN + 0.6, 0.8, w * 2 - 3).translate(0, soffit - 0.4, 0);
    // Turned to the road's heading: the cap across it, the column's long side across it too.
    const next = v.points[Math.min(v.points.length - 1, Math.max(0, i) + 1)]!;
    const yaw = Math.atan2(next.x - p.x, next.z - p.z) + Math.PI / 2;
    for (const g of [column, cap]) structure.push(g.rotateY(yaw).translate(p.x, 0, p.z));
  }
  return { road, structure };
}

/** A ramp far off: its girder as a plain box along it, coarsely (for the squeezed far proxy). */
export function rampProxyParts(v: Viaduct): Part[] {
  // Only ever seen from past the near range (300 m and more): a chord 2 m off the curve is under a pixel there.
  const st = stationsOf(v, 2);
  const w = v.width / 2 - 0.2;
  // A little under the near cells' road, so where both draw the near one wins.
  return sweepSection(st, [[w, -0.1], [w, -v.depth], [-w, -v.depth], [-w, -0.1], [w, -0.1]]);
}
