import * as THREE from 'three/webgpu';
import {
  BARRIER_NOSES, CROSSING_Z, CUSHION, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, HIGHWAY_WIDTH, hasBarrier, PIER_XS, RAMP_JUNCTIONS, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, girderDepth,
  type BarrierNose, type RampJunction, type Viaduct,
} from '@game/shared';

/**
 * The airport interchange's ramps (shared/world/airport-interchange.ts) as meshes: any viaduct's centreline swept into
 * its road, a trapezoid box girder, F-shape barriers where it has them (plain walls on Low), single columns down to the
 * sea bed, lamps on the outer barrier, and at each junction with the highway the auxiliary lane's road over the
 * carriageway's shoulder, the gore's paint (in the road's shader, from the attributes here) and the barrier nose with
 * its crash cushion. A section's points are (u, y): u metres right of the direction of travel, y over the road.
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

/** A ramp's junction with the highway, if it has one. */
export const junctionOf = (v: Viaduct): RampJunction | undefined => RAMP_JUNCTIONS.find((j) => j.ramp === v.id);

/**
 * The viaduct's points thinned to those a straight chord can't stand in for within `tolerance` metres (in plan and
 * height): the long straights and grades come down to a few stations, the loop keeps its curve. `keep`: distances
 * along that must be stations of their own (a junction's nose, where the road's section changes).
 */
export function stationsOf(v: Viaduct, tolerance: number, keep: readonly number[] = []): Station[] {
  const p = v.points;
  const idx = [0];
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
      idx.push(b - 1);
      a = b - 1;
    }
  }
  idx.push(p.length - 1);
  // Kept points, then the extra distances, each between its neighbours on the full centreline.
  const pts: { x: number; z: number; h: number; s: number; right?: [number, number] }[] = idx.map((i) => ({ ...p[i]!, s: v.s[i]! }));
  for (const s of keep) {
    if (s <= 0 || s >= v.s.at(-1)! || pts.some((q) => Math.abs(q.s - s) < 0.05)) continue;
    let i = 0;
    while (i < p.length - 2 && v.s[i + 1]! < s) i++;
    const t = (s - v.s[i]!) / (v.s[i + 1]! - v.s[i]! || 1);
    const [pa, pb] = [p[i]!, p[i + 1]!];
    const l = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
    // Its section square to the centreline's own segment there (as the shared junction measures it), not a chord.
    pts.push({ x: pa.x + (pb.x - pa.x) * t, z: pa.z + (pb.z - pa.z) * t, h: pa.h + (pb.h - pa.h) * t, s, right: [-(pb.z - pa.z) / l, (pb.x - pa.x) / l] });
  }
  pts.sort((m, n) => m.s - n.s);
  return pts.map((q, k) => {
    if (q.right) return { x: q.x, z: q.z, h: q.h, s: q.s, rx: q.right[0], rz: q.right[1] };
    const prev = pts[Math.max(0, k - 1)]!;
    const next = pts[Math.min(pts.length - 1, k + 1)]!;
    const [dx, dz] = [next.x - prev.x, next.z - prev.z];
    const l = Math.hypot(dx, dz) || 1;
    return { x: q.x, z: q.z, h: q.h, s: q.s, rx: -dz / l, rz: dx / l };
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

/**
 * A closed section's end face at a station, a fan over its points (convex sections), facing `forward` (+1 the way
 * the stations run, -1 back). UVs in metres across and up.
 */
function cap(q: Station, section: readonly [number, number][], forward: 1 | -1): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [u, y] of section) {
    pos.push(q.x + q.rx * u, q.h + y, q.z + q.rz * u);
    uv.push(u, y);
  }
  const index: number[] = [];
  for (let k = 1; k + 1 < section.length; k++) index.push(0, k, k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // The way along the stations is right x up: (rz, 0, -rx) for a right of (rx, rz).
  const n = g.getAttribute('normal');
  if ((n.getX(0) * q.rz - n.getZ(0) * q.rx) * forward < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2]!, index[k + 1]!];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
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

/** Whether a station is on the stretch where a ramp's deck overlaps the carriageway (its tip to its nose). */
const overlaps = (j: RampJunction | undefined, s: number): boolean => !!j && (j.kind === 'exit' ? s <= j.noseS + 1e-6 : s >= j.noseS - 1e-6);

/**
 * A ramp's road over a run of stations: across its deck, or, where its deck overlaps the carriageway, from the through
 * lane's edge line out (the carriageway's road stops there: highway-view roadParts), so the auxiliary lane, its lines
 * and the gore's chevrons are all on this one strip. Attributes for the road's shader (highway-view rampMarkings):
 * `edges` (barrier left, right), `clipTip` (where the strip starts, in metres from the deck's left edge; the tip's
 * distance along), `junction` (+1 exit, -1 entry, 0 none; the taper's end, the gore and the nose along the ramp).
 */
function roadStrip(run: readonly Station[], v: Viaduct, j: RampJunction | undefined): Part {
  const w = v.width / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  const edges: number[] = [];
  const clipTip: number[] = [];
  const junction: number[] = [];
  const index: number[] = [];
  const over = run.every((q) => overlaps(j, q.s));
  run.forEach((q, i) => {
    // Where the station's section crosses the through lane's edge line.
    let left = -w;
    if (over && j && Math.abs(q.rz) > 0.3) left = Math.max(-w - 12, Math.min(w - 0.5, (j.throughZ - q.z) / q.rz));
    // At the tip and the nose exactly where the carriageway's shoulder stops and starts again (highway-view roadParts).
    const x = over && j ? (Math.abs(q.s - j.tipS) < 0.05 ? j.tipX : Math.abs(q.s - j.noseS) < 0.05 ? j.noseThroughX : undefined) : undefined;
    pos.push(x ?? q.x + q.rx * left, q.h + 0.005, x !== undefined && j ? j.throughZ : q.z + q.rz * left);
    pos.push(q.x + q.rx * w, q.h + 0.005, q.z + q.rz * w);
    uv.push(q.s, left + w, q.s, 2 * w);
    const e = [hasBarrier(v, -1, q.s) ? 1 : 0, hasBarrier(v, 1, q.s) ? 1 : 0];
    edges.push(...e, ...e);
    const c = [over ? left + w : 0, j ? j.tipS : 0];
    clipTip.push(...c, ...c);
    const k = j ? [j.kind === 'exit' ? 1 : -1, j.taperS, j.goreS, j.noseS] : [0, 0, 0, 0];
    junction.push(...k, ...k);
    if (i > 0) {
      const a = (i - 1) * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('edges', new THREE.Float32BufferAttribute(edges, 2));
  g.setAttribute('clipTip', new THREE.Float32BufferAttribute(clipTip, 2));
  g.setAttribute('junction', new THREE.Float32BufferAttribute(junction, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Splits a run at a station distance (both halves keep that station). */
function splitAt(run: readonly Station[], s: number | undefined): Station[][] {
  if (s === undefined) return [[...run]];
  const i = run.findIndex((q) => Math.abs(q.s - s) < 0.05);
  if (i <= 0 || i >= run.length - 1) return [[...run]];
  return [run.slice(0, i + 1), run.slice(i)];
}

/** Column spacing under a ramp (m). */
const PIER_SPACING = 36;
/** The column and its cap (m). */
const COLUMN = 1.8;
/** How close a ramp's column may stand to the highway's centre line (m): clear of its girder and cantilevers. */
const COLUMN_CLEAR = HIGHWAY_WIDTH / 2 + 4.5;

/** Vertex colours for a part (the structure's concrete texture is multiplied by them): galvanising, paint, sheeting. */
export function tint(g: Part, hex: number): Part {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const GALVANISED = 0xa4a9ad;
const LAMP_HEAD = 0x3c3f43;
const CUSHION_YELLOW = 0xf2c418;
const CUSHION_BLACK = 0x1c1c1c;
const CUSHION_STEEL = 0x55595d;

/**
 * A ramp's meshes over x0..x1: the road (asphalt) and its structure (concrete). `under(x, z, h)` says whether another
 * road runs below this one there (no column may stand through it); `seabed` where a column stands.
 */
export function rampParts(v: Viaduct, x0: number, x1: number, seabed: (x: number, z: number) => number, under: (x: number, z: number, h: number) => boolean, fine = false): { road: Part[]; structure: Part[] } {
  const j = junctionOf(v);
  const st = stationsOf(v, 0.04, j ? [j.noseS] : []);
  const w = v.width / 2;
  const bw = VIADUCT_BARRIER_WIDTH;
  const d = v.depth;
  const length = v.s.at(-1)!;
  const road: Part[] = [];
  const structure: Part[] = [];
  const girder: [number, number][] = [[w, 0], [w, -0.3], [w - 1.2, -0.35], [w - 2, -d], [-w + 2, -d], [-w + 1.2, -0.35], [-w, -0.3], [-w, 0]];
  for (const run of runsIn(st, x0, x1)) {
    for (const piece of splitAt(run, j?.noseS)) road.push(roadStrip(piece, v, j));
    structure.push(...sweepSection(run, girder));
    // The girder's ends: a diaphragm across the box where the ramp starts or stops (in the carriageway's shadow at a
    // tip, or into the landing's ground), so nobody looks into a hollow girder.
    if (run[0]!.s === 0) structure.push(cap(run[0]!, girder, -1));
    if (run.at(-1)!.s >= length - 1e-6) structure.push(cap(run.at(-1)!, girder, 1));
  }
  // Barriers where the ramp has them (not where it runs open beside a carriageway or another ramp), their open ends
  // capped (a nose block covers those at a nose).
  for (const side of [-1, 1] as const) {
    const has = (a: Station, b: Station) => hasBarrier(v, side, (a.s + b.s) / 2);
    // The highway's F-shape profile (highway-view.ts deckParts): toe, break, the top's road edge, its back, the back's foot.
    // On Low a plain wall (the ramps are in view from the spawn's side of the bay, and Low's triangles are tight).
    const section: [number, number][] = !fine
      ? (side < 0 ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + bw, VIADUCT_BARRIER], [-w + bw, 0]] : [[w - bw, 0], [w - bw, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]])
      : side < 0
        ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + 0.2, VIADUCT_BARRIER], [-w + bw - 0.17, 0.33], [-w + bw - 0.08, 0.08], [-w + bw, 0]]
        : [[w - bw, 0], [w - bw + 0.08, 0.08], [w - bw + 0.17, 0.33], [w - 0.2, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]];
    for (const run of runsIn(st, x0, x1, has)) {
      structure.push(...sweepSection(run, section));
      // Ends: the barrier's section closed with its foot (it stands on the deck, so close along u at y 0).
      const [first, last] = [run[0]!, run.at(-1)!];
      const prevHas = first.s > 0 && hasBarrier(v, side, first.s - 0.5);
      const nextHas = last.s < length && hasBarrier(v, side, last.s + 0.5);
      // At a tip the carriageway's barrier carries straight on: no cap there.
      const atTip = (q: Station) => j && Math.abs(q.s - j.tipS) < 0.5;
      if (!prevHas && !atTip(first)) structure.push(cap(first, section, -1));
      if (!nextHas && !atTip(last)) structure.push(cap(last, section, 1));
    }
  }
  // Columns: under the girder's middle, wherever it's well clear of the water, the highway and any road underneath.
  // Where the ramp's deck overlaps the carriageway it rides on the highway's piers (pierCapParts).
  for (let s = PIER_SPACING / 2; s < length; s += PIER_SPACING) {
    const i = v.s.findIndex((q) => q >= s);
    const p = v.points[Math.max(0, i)]!;
    if (p.x < x0 || p.x >= x1) continue;
    const soffit = p.h - d;
    if (soffit < WATER_LEVEL + 1.5 || under(p.x, p.z, p.h) || overlaps(j, s)) continue;
    if (p.x > HIGHWAY_WEST && p.x < HIGHWAY_EAST && Math.abs(p.z - CROSSING_Z) < COLUMN_CLEAR) continue;
    const foot = Math.min(seabed(p.x, p.z), WATER_LEVEL - 1);
    const column = new THREE.BoxGeometry(COLUMN, soffit - foot, COLUMN * 1.6).translate(0, (soffit + foot) / 2, 0);
    const capBox = new THREE.BoxGeometry(COLUMN + 0.6, 0.8, w * 2 - 3).translate(0, soffit - 0.4, 0);
    // Turned to the road's heading: the cap across it, the column's long side across it too.
    const next = v.points[Math.min(v.points.length - 1, Math.max(0, i) + 1)]!;
    const yaw = Math.atan2(next.x - p.x, next.z - p.z) + Math.PI / 2;
    for (const g of [column, capBox]) structure.push(g.rotateY(yaw).translate(p.x, 0, p.z));
  }
  if (j) structure.push(...pierCapParts(v, j, x0, x1));
  structure.push(...lampParts(v, x0, x1, fine));
  for (const n of BARRIER_NOSES) if (n.x >= x0 && n.x < x1 && n.owner === v.id) structure.push(...noseParts(n, fine));
  return { road, structure };
}

/**
 * Where the ramp's deck overlaps the carriageway it rides on the highway's piers: each hammerhead cap there reaches
 * out under the ramp's girder, with a plinth up to its soffit.
 */
function pierCapParts(v: Viaduct, j: RampJunction, x0: number, x1: number): Part[] {
  const parts: Part[] = [];
  const [a, b] = [Math.min(j.tipX, j.noseX), Math.max(j.tipX, j.noseX)];
  for (const x of PIER_XS) {
    if (x < a + 2 || x > b - 2 || x < x0 || x >= x1) continue;
    const h = HIGHWAY_PROFILE(x);
    const top = h - girderDepth(x);
    if (top - 2 < WATER_LEVEL + 0.5) continue;
    // The ramp's centre over the pier.
    let best = v.points[0]!;
    for (const p of v.points) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    const capEnd = CROSSING_Z + j.out * (HIGHWAY_WIDTH / 2 - 1);
    const reach = best.z + j.out * 1.6;
    const [z0, z1] = [Math.min(capEnd, reach), Math.max(capEnd, reach)];
    parts.push(boxAt(x, top - 1, (z0 + z1) / 2, 3.5, 2, z1 - z0));
    // The plinth from the cap's top to the ramp's soffit.
    const soffit = best.h - v.depth;
    if (soffit - top > 0.1) parts.push(boxAt(x, (soffit + top) / 2, best.z, 2.4, soffit - top, 2.6));
  }
  return parts;
}

/** An axis-aligned box from its centre and size, its UVs in world metres. */
function boxAt(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Part {
  const g = new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}

/** Ramp lamps: every LAMP_EVERY metres on the outer (right) barrier, its arm out over the lane. */
const LAMP_EVERY = 46;
export const RAMP_LAMP_HEIGHT = 10;

/** A ramp lamp: its pole's foot (on the barrier), its head, and the road under the head with the road's heading. */
export interface RampLamp {
  x: number;
  z: number;
  base: number;
  head: THREE.Vector3;
  road: THREE.Vector3;
  dx: number;
  dz: number;
  grade: number;
}

/** Where a ramp's lamps stand: along its barriered side (right where it has one, else left). */
export function rampLamps(v: Viaduct): RampLamp[] {
  const out: RampLamp[] = [];
  const st = stationsOf(v, 0.04);
  const length = v.s.at(-1)!;
  const w = v.width / 2;
  for (let s = LAMP_EVERY / 2; s < length - 10; s += LAMP_EVERY) {
    const side = hasBarrier(v, 1, s) ? 1 : hasBarrier(v, -1, s) ? -1 : 0;
    if (!side) continue;
    let i = 0;
    while (i < st.length - 2 && st[i + 1]!.s < s) i++;
    const [a, b] = [st[i]!, st[i + 1]!];
    const t = (s - a.s) / (b.s - a.s || 1);
    const [x, z, h] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.h + (b.h - a.h) * t];
    const [rx, rz] = [a.rx + (b.rx - a.rx) * t, a.rz + (b.rz - a.rz) * t];
    const u = side * (w - VIADUCT_BARRIER_WIDTH / 2);
    const reach = side * 2.6;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out.push({
      x: x + rx * u,
      z: z + rz * u,
      base: h + VIADUCT_BARRIER,
      head: new THREE.Vector3(x + rx * (u - reach), h + RAMP_LAMP_HEIGHT, z + rz * (u - reach)),
      road: new THREE.Vector3(x + rx * (u - reach), h, z + rz * (u - reach)),
      dx: (b.x - a.x) / len,
      dz: (b.z - a.z) / len,
      grade: (b.h - a.h) / len,
    });
  }
  return out;
}

/** The lamps' poles, arms and heads over x0..x1 (galvanised, with a dark head), standing on the barrier. */
function lampParts(v: Viaduct, x0: number, x1: number, fine: boolean): Part[] {
  const parts: Part[] = [];
  for (const l of rampLamps(v)) {
    if (l.x < x0 || l.x >= x1) continue;
    const top = l.head.y - 0.1;
    if (fine) parts.push(tint(boxAt(l.x, l.base + 0.03, l.z, 0.45, 0.06, 0.45), GALVANISED));
    parts.push(tint(boxAt(l.x, (l.base + top) / 2, l.z, fine ? 0.2 : 0.22, top - l.base, fine ? 0.2 : 0.22), GALVANISED));
    // The davit arm, rising a little to the head out over the lane.
    const a = new THREE.Vector3(l.x, top, l.z);
    const dir = l.head.clone().sub(a);
    const arm = new THREE.BoxGeometry(0.1, dir.length(), 0.1);
    arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
    arm.translate((a.x + l.head.x) / 2, (a.y + l.head.y) / 2 + 0.15, (a.z + l.head.z) / 2);
    parts.push(tint(arm, GALVANISED));
    const head = new THREE.BoxGeometry(0.8, 0.14, 0.4).rotateY(Math.atan2(-l.dz, l.dx) + Math.PI / 2).translate(l.head.x, l.head.y + 0.2, l.head.z);
    parts.push(tint(head, LAMP_HEAD));
  }
  return parts;
}

/**
 * A barrier nose: the two barriers' ends rounded off as one concrete bullnose, and in front of an exit's a crash
 * cushion (a redirective attenuator: telescoping galvanised side panels over steel diaphragms on a base track, its
 * nose a yellow-and-black chevron panel), lying along the nose's facing and tilted to the road's grade.
 */
export function noseParts(n: BarrierNose, fine = false): Part[] {
  const parts: Part[] = [];
  const r = VIADUCT_BARRIER_WIDTH;
  const m = new THREE.Matrix4()
    .makeTranslation(n.x, n.h, n.z)
    .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(-n.dz, n.dx)))
    .multiply(new THREE.Matrix4().makeRotationZ(Math.atan(n.grade)));
  // The bullnose: a half octagon (local +x forward, +z across), from the barriers' ends forward by r.
  const segs = fine ? 8 : 4;
  const ring: [number, number][] = [];
  for (let k = 0; k <= segs; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / segs;
    ring.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const pos: number[] = [];
  const uv: number[] = [];
  for (let k = 0; k < segs; k++) {
    const [p, q] = [ring[k]!, ring[k + 1]!];
    pos.push(p[0], 0, p[1], q[0], 0, q[1], q[0], VIADUCT_BARRIER, q[1], p[0], 0, p[1], q[0], VIADUCT_BARRIER, q[1], p[0], VIADUCT_BARRIER, p[1]);
    uv.push(0, 0, 0.35, 0, 0.35, 1.1, 0, 0, 0.35, 1.1, 0, 1.1);
    pos.push(0, VIADUCT_BARRIER, 0, p[0], VIADUCT_BARRIER, p[1], q[0], VIADUCT_BARRIER, q[1]);
    uv.push(0, 0, p[0], p[1], q[0], q[1]);
  }
  const bull = new THREE.BufferGeometry();
  bull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bull.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  bull.computeVertexNormals();
  fixWinding(bull);
  parts.push(indexed(bull).applyMatrix4(m));
  if (!n.cushion) return parts;
  // The cushion: its back against the bullnose, `CUSHION.length` forward of it.
  const [L, W, H] = [CUSHION.length, CUSHION.width, CUSHION.height];
  const local = (g: Part, hex: number) => parts.push(tint(g, hex).applyMatrix4(m));
  const lbox = (a0: number, a1: number, b0: number, b1: number, y0: number, y1: number) =>
    new THREE.BoxGeometry(a1 - a0, y1 - y0, b1 - b0).translate((a0 + a1) / 2, (y0 + y1) / 2, (b0 + b1) / 2);
  const a0 = r;
  const noseLen = 0.45;
  const bays = 8;
  const bay = (L - noseLen) / bays;
  // The base track down the middle.
  local(lbox(a0, a0 + L - 0.2, -0.16, 0.16, 0, 0.08), CUSHION_STEEL);
  for (let k = 0; k < bays; k++) {
    const s0 = a0 + k * bay;
    // Telescoping: each bay's panels a little inside the one behind it.
    const half = W / 2 - k * 0.012;
    // The diaphragm at the bay's back, on its legs.
    local(lbox(s0, s0 + 0.06, -half + 0.04, half - 0.04, 0.08, H - 0.05), CUSHION_STEEL);
    for (const side of [-1, 1]) {
      const b = side * half;
      const [bi, bo] = side < 0 ? [b, b + 0.05] : [b - 0.05, b];
      if (fine) {
        // A thrie-beam panel: three ridges with two valleys set back between them.
        for (const [y0, y1, inset] of [[0.24, 0.4, 0], [0.4, 0.46, 0.03], [0.46, 0.62, 0], [0.62, 0.68, 0.03], [0.68, 0.84, 0]] as const) {
          const o = side * inset;
          local(lbox(s0, s0 + bay + 0.08, bi - o, bo - o, y0, y1), GALVANISED);
        }
      } else {
        local(lbox(s0, s0 + bay + 0.08, bi, bo, 0.24, H), GALVANISED);
      }
    }
  }
  // The nose: a yellow box, its front a chevron panel (alternating yellow and black bands, the V pointing up).
  const nf = a0 + L - noseLen;
  local(lbox(nf, a0 + L, -W / 2 + 0.06, W / 2 - 0.06, 0.15, H), CUSHION_YELLOW);
  parts.push(indexed(chevronPanel(a0 + L + 0.004, W - 0.12, 0.15, H)).applyMatrix4(m));
  return parts;
}

/** A triangle soup given a plain index (the cells merge indexed geometry only). */
function indexed(g: Part): Part {
  g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  return g;
}

/** Flips any triangle whose face normal points into the solid (towards the local y axis' foot at the origin). */
function fixWinding(g: Part): void {
  const p = g.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const centre = a.clone().add(b).add(c).divideScalar(3);
    // Out of the solid: away from its axis (side faces) or up (the top).
    const out = Math.abs(n.y) > 1e-6 && Math.abs(n.x) + Math.abs(n.z) < 1e-6 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(centre.x, 0, centre.z);
    if (n.dot(out) < 0) {
      p.setXYZ(i + 1, c.x, c.y, c.z);
      p.setXYZ(i + 2, b.x, b.y, b.z);
    }
  }
  g.computeVertexNormals();
}

/**
 * The cushion's nose panel at local x = `at`, facing +x: `width` across, from y0 to y1, in bands 0.11 m wide along
 * y - |z| (a chevron pointing up), each band a convex polygon clipped to the panel and coloured yellow or black.
 */
function chevronPanel(at: number, width: number, y0: number, y1: number): Part {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const band = 0.11;
  const [yl, bl] = [new THREE.Color(CUSHION_YELLOW), new THREE.Color(CUSHION_BLACK)];
  for (const side of [-1, 1]) {
    // This half: z from 0 to side * width / 2; t = y - |z| runs from y0 - width / 2 to y1.
    const z1 = width / 2;
    for (let k = 0, t = y0 - z1; t < y1; k++, t += band) {
      // The half's rectangle (|z| in 0..z1, y in y0..y1) clipped to t <= y - |z| <= t + band.
      let poly: [number, number][] = [[0, y0], [z1, y0], [z1, y1], [0, y1]];
      poly = clip(poly, (q) => q[1] - q[0] - t);
      poly = clip(poly, (q) => t + band - (q[1] - q[0]));
      if (poly.length < 3) continue;
      const c = k % 2 ? bl : yl;
      for (let i = 1; i + 1 < poly.length; i++) {
        for (const q of [poly[0]!, poly[i]!, poly[i + 1]!]) {
          pos.push(at, q[1], side * q[0]);
          col.push(c.r, c.g, c.b);
          uv.push(q[0], q[1]);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // Every face looking +x.
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i += 3) {
    if (n.getX(i) < 0) {
      const [bx, by, bz] = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, bx, by, bz);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** A convex polygon clipped to f(q) >= 0. */
function clip(poly: [number, number][], f: (q: [number, number]) => number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i]!, poly[(i + 1) % poly.length]!];
    const [fp, fq] = [f(p), f(q)];
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** A ramp far off: its girder as a plain box along it, coarsely (for the squeezed far proxy). */
export function rampProxyParts(v: Viaduct): Part[] {
  // Only ever seen from past the near range (300 m and more): a chord 2 m off the curve is under a pixel there.
  const st = stationsOf(v, 2);
  const w = v.width / 2 - 0.2;
  // A little under the near cells' road, so where both draw the near one wins.
  return sweepSection(st, [[w, -0.1], [w, -v.depth], [-w, -v.depth], [-w, -0.1], [w, -0.1]]);
}
