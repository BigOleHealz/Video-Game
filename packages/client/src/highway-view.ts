import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type MarineGrowth, stampSeabed } from './water/marine-growth';
import { attribute, cameraPosition, color, exp, float, floor, fract, fwidth, hash, materialColor, mix, normalWorld, positionGeometry, positionWorld, select, smoothstep, step, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from './skyline';
import {
  ANCHOR_PIERS, CARRIAGEWAY, CHANNEL, CROSSING_Z, EB_Z, girderDepth, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, HIGHWAY_WIDTH, INNER_SHOULDER,
  LANE_WIDTH, MEDIAN, PARAPET_END, PIER_XS, pierBoxes, PYLON_TOP, PYLONS, pylonFrame, type StructureBox, type StructureLeg, RAMP_JUNCTIONS, SLIP_WIDTH, THROUGH_EDGE, INTERCHANGE_RAMP_VIADUCTS, AUX_OFFSET, CUSHION_HEIGHT, CUSHION_LENGTH, MEDIAN_BARRIER_HALF, MEDIAN_ENDS, PARAPET_TAPER, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, WB_Z, HIGHWAY_EB, HIGHWAY_WB, hasBarrier, type Viaduct,
} from '@game/shared';
import { rampLamps, rampParts, rampProxyParts, type RampLamp } from './ramp-geometry';
import { squeezePastFar } from './far-layers';
import { litPoolMaterial } from './lit-pool';

/**
 * The Isla Larga highway's structure (docs/PLAN.md, "Isla Larga fixed highway"): two carriageways on a concrete box
 * girder over hammerhead piers, F-shape parapets with a rail, median lamps, the cable-stayed main span (inverted-Y pylons
 * 185 m tall, a single plane of stays) and the signs. All code-built from the shared profile, no downloads.
 *
 * Near the camera it's drawn in 600 m cells, each one mesh for the road and one for the concrete and steel, shown within
 * the tier's near range. Past that a low-detail proxy of the whole crossing (about 2k triangles) takes over, squeezed in
 * past the far plane like the far shore (skyline.ts), so the bridge stands on the horizon from the city and never pops.
 */

const CELL = 600;
/** Frames every cell is drawn after the view is built (see HighwayView.warm). */
const WARM_FRAMES = 3;
/** The interchange's ramps' cells along x (m). */
const RAMP_CELL = 300;
/** Stations along the deck (m): the profile's vertical curves are 8.2 km, so a 12 m chord is a millimetre off. */
const STEP = 12;
/** The girder's cross-section: deck slab, cantilevers and the box under them (from each carriageway's edges in). */
const SLAB = 0.3;
const CANTILEVER = 2.5;
const BOX_INSET = 3.2;
/** The lamps down the median, every 48 m. */
const LAMP_SPACING = 48;
const LAMP_HEIGHT = 12;
/** Stays each side of a pylon. */
const STAYS_PER_SIDE = 22;

type Part = THREE.BufferGeometry;

/** Each carriageway's centre line and which way is outward (its outer edge's side, in z). */
const CARRIAGEWAYS = [
  { z: EB_Z, outer: 1 as const, viaduct: HIGHWAY_EB },
  { z: WB_Z, outer: -1 as const, viaduct: HIGHWAY_WB },
];

/** The stations split into runs where the carriageway has a barrier on `side`, each run's ends on the gap edges. */
function barrierRuns(xs: readonly number[], v: Viaduct, side: -1 | 1): number[][] {
  const cuts = v.gaps.filter((g) => g.side === side).flatMap((g) => [g.s0 + HIGHWAY_WEST, g.s1 + HIGHWAY_WEST]);
  const all = [...new Set([...xs, ...cuts.filter((x) => x > xs[0]! && x < xs.at(-1)!)])].sort((a, b) => a - b);
  const runs: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i + 1 < all.length; i++) {
    const [a, b] = [all[i]!, all[i + 1]!];
    if (hasBarrier(v, side, (a + b) / 2 - HIGHWAY_WEST)) {
      if (!run.length) run.push(a);
      run.push(b);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

/**
 * Sweeps a strip (two cross-section points per station) along x at the carriageway's height: its own vertices, crisp
 * edges. `out` is the way its face looks in the section (u across, y up): the side it's seen from.
 */
function strip(xs: readonly number[], at: (x: number) => [[number, number], [number, number]], baseZ: number, out: [number, number]): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  xs.forEach((x, i) => {
    const h = HIGHWAY_PROFILE(x);
    const [[u0, y0], [u1, y1]] = at(x);
    pos.push(x, h + y0, baseZ + u0, x, h + y1, baseZ + u1);
    const across = Math.hypot(u1 - u0, y1 - y0);
    uv.push(x - HIGHWAY_WEST, 0, x - HIGHWAY_WEST, across);
    if (i > 0) {
      const a = (i - 1) * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  orientOut(g, at(xs[0]!), out);
  g.computeVertexNormals();
  return g;
}

/** Winds a strip's faces to look the way `out` points in the section (u, y). */
export function orientOut(g: Part, section: [[number, number], [number, number]], out: [number, number]): void {
  const [[u0, y0], [u1, y1]] = section;
  // With indices (a, a+2, a+1): edge1 = +x, edge2 = (0, dy, du) in (x, y, z): normal = edge1 x edge2 = (0, -du, dy),
  // so its section direction (u, y) is (dy, -du).
  const [du, dy] = [u1 - u0, y1 - y0];
  if (dy * out[0] + -du * out[1] >= 0) return;
  const arr = g.getIndex()!.array as Uint16Array | Uint32Array;
  for (let k = 0; k < arr.length; k += 3) [arr[k + 1], arr[k + 2]] = [arr[k + 2]!, arr[k + 1]!];
}

/** Twice the signed area of a section polygon (u, y): positive when its points run anticlockwise. */
function area2(poly: readonly [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i]!, poly[(i + 1) % poly.length]!];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

/**
 * Sweeps a closed section (girder, parapet, rail) along the stations, every face looking out of the solid: edge k
 * runs from point k to k + 1; `edges` how many to sweep (a section closed by the road or the deck leaves its last one).
 */
function ring(xs: readonly number[], section: (x: number) => [number, number][], baseZ: number, edges?: number): Part[] {
  const first = section(xs[0]!);
  const ccw = area2(first) > 0;
  const n = edges ?? first.length;
  const parts: Part[] = [];
  for (let k = 0; k < n; k++) {
    const [a, b] = [first[k]!, first[(k + 1) % first.length]!];
    const [du, dy] = [b[0] - a[0], b[1] - a[1]];
    // Anticlockwise, outward is the edge turned clockwise: (dy, -du).
    const out: [number, number] = ccw ? [dy, -du] : [-dy, du];
    parts.push(strip(xs, (x) => { const s = section(x); return [s[k]!, s[(k + 1) % s.length]!]; }, baseZ, out));
  }
  return parts;
}

/** Colours a part (multiplies the shared concrete's texture): steel, paint, sheathing. */
function paint(g: Part, hex: number): Part {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** The structure's tints: weathered concrete, galvanised steel (rails, poles, gantries), dark lamp heads, white stay sheaths. */
export const TINT = { concrete: 0xc4c0b8, soffit: 0x8f8b84, steel: 0x8e9499, galvanised: 0xa4a9ad, lampHead: 0x3c3f43, stay: 0xe4e4e0, anchor: 0x6d7175 } as const;

/** An axis-aligned box from its centre and size. */
const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Part => metres(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz));

/** A box of section w x d from point a to point b (pylon legs, stays, lamp arms). */
function strut(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): Part {
  const dir = b.clone().sub(a);
  const g = new THREE.BoxGeometry(w, dir.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return metres(g);
}

/** UVs in world metres on each face's two largest axes, so the concrete's texture keeps one scale on every box. */
function metres(g: Part): Part {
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

/** How far a chord between stations may sag off the true profile (m): under the tyres' own give, and unseen. */
const SAG = 0.03;

/**
 * Stations from x0 to x1, ending exactly on both: every STEP where the profile bends, fewer along its straight grades
 * (a chord kept within SAG of the profile), and always at the girder's change of depth and the parapets' end.
 */
function stations(x0: number, x1: number, step = STEP, sag = SAG): number[] {
  const n = Math.max(1, Math.ceil((x1 - x0) / step));
  const fine: number[] = [];
  for (let i = 0; i <= n; i++) fine.push(x0 + ((x1 - x0) * i) / n);
  const breaks = [...ANCHOR_PIERS, PARAPET_END].filter((b) => b > x0 && b < x1).sort((a, b) => a - b);
  // Split at the breaks, and simplify each run on its own (Douglas-Peucker on the deck's height).
  const runs: number[][] = [[]];
  for (const x of fine) {
    while (breaks.length && x > breaks[0]!) {
      const b = breaks.shift()!;
      // The girder deepens over the main span: a step at its anchor piers, not a taper along the run before.
      runs[runs.length - 1]!.push((ANCHOR_PIERS as readonly number[]).includes(b) ? b - 0.05 : b);
      runs.push([b]);
    }
    runs[runs.length - 1]!.push(x);
  }
  const out: number[] = [];
  const keep = (xs: number[], a: number, b: number, into: Set<number>): void => {
    const [xa, xb] = [xs[a]!, xs[b]!];
    const [ha, hb] = [HIGHWAY_PROFILE(xa), HIGHWAY_PROFILE(xb)];
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (xs[i]! - xa) / (xb - xa);
      const off = Math.abs(HIGHWAY_PROFILE(xs[i]!) - (ha + (hb - ha) * t));
      if (off > worst) [worst, at] = [off, i];
    }
    if (worst > sag) {
      into.add(at);
      keep(xs, a, at, into);
      keep(xs, at, b, into);
    }
  };
  for (const run of runs) {
    const xs = [...new Set(run)];
    if (xs.length < 2) continue;
    const kept = new Set([0, xs.length - 1]);
    keep(xs, 0, xs.length - 1, kept);
    for (const i of [...kept].sort((a, b) => a - b)) if (out[out.length - 1] !== xs[i]) out.push(xs[i]!);
  }
  return out;
}

/**
 * The road surface of both carriageways over x0..x1, inside the parapets: the lanes from the median out to the outer
 * through lane's edge the whole way, and the outer shoulder past it except where a ramp's road lies over it (from a
 * taper's tip to the nose: the ramp's strip carries the auxiliary lane, the lines and the gore there, ramp-geometry.ts).
 * At a nose the shoulder starts again along the ramp's section there, so the two roads meet without a seam.
 */
export function roadParts(x0: number, x1: number): Part[] {
  const xs = stations(x0, x1);
  const half = CARRIAGEWAY / 2;
  const inset = (x: number) => (x < PARAPET_END ? VIADUCT_BARRIER_WIDTH : 0);
  const parts: Part[] = [];
  for (const { z, outer, viaduct } of CARRIAGEWAYS) {
    // u across from the carriageway's centre line, outward positive: the median side's edge to the through edge.
    parts.push(strip(xs, (x) => {
      const a: [number, number] = [-outer * (half - inset(x)), 0];
      const b: [number, number] = [outer * THROUGH_EDGE, 0];
      return outer > 0 ? [a, b] : [b, a];
    }, z, [0, 1]));
    // The shoulder's pieces between the junctions, each end at (through-edge x, outer-edge x).
    const cuts = RAMP_JUNCTIONS.filter((j) => j.carriageway === viaduct.id)
      .map((j) => {
        const tip = { t: j.tipX, e: j.tipX };
        const nose = { t: j.noseThroughX, e: j.noseX };
        return j.kind === 'exit' ? { start: tip, end: nose } : { start: nose, end: tip };
      })
      .sort((a, b) => a.start.e - b.start.e);
    let from = { t: x0, e: x0 };
    for (const c of [...cuts, { start: { t: x1, e: x1 }, end: { t: x1, e: x1 } }]) {
      const to = { t: Math.min(x1, c.start.t), e: Math.min(x1, c.start.e) };
      if (to.e - from.e > 0.5 && to.t - from.t > 0.5) parts.push(shoulder(from, to, z, outer, inset));
      from = { t: Math.max(x0, c.end.t), e: Math.max(x0, c.end.e) };
      if (from.e >= x1) break;
    }
  }
  return parts;
}

/** A carriageway's outer shoulder from one end to another, each end's two corners at their own x (through edge, outer edge). */
function shoulder(from: { t: number; e: number }, to: { t: number; e: number }, z: number, outer: -1 | 1, inset: (x: number) => number): Part {
  const inner = stations(Math.min(from.t, from.e), Math.max(to.t, to.e)).filter((x) => x > Math.max(from.t, from.e) + 0.3 && x < Math.min(to.t, to.e) - 0.3);
  const rows: [number, number][] = [[from.t, from.e], ...inner.map((x): [number, number] => [x, x]), [to.t, to.e]];
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  rows.forEach(([xt, xe], i) => {
    const [ut, ue] = [outer * THROUGH_EDGE, outer * (CARRIAGEWAY / 2 - inset(xe))];
    pos.push(xt, HIGHWAY_PROFILE(xt), z + ut, xe, HIGHWAY_PROFILE(xe), z + ue);
    uv.push(xt - HIGHWAY_WEST, 0, xe - HIGHWAY_WEST, Math.abs(ue - ut));
    if (i > 0) {
      const a = (i - 1) * 2;
      // Facing up: with x along and the second point at +z of the first, (a, a+1, a+2) looks up.
      if (outer > 0) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A flat end on a swept section at x: the section's polygon (u across from baseZ, y over the road), facing `facing`
 * along x. Closes a parapet's or the median's open end so nobody sees into it.
 */
export function endCap(x: number, poly: readonly [number, number][], baseZ: number, facing: -1 | 1): Part {
  const h = HIGHWAY_PROFILE(x);
  const pos: number[] = [];
  const uvs: number[] = [];
  for (const [u, y] of poly) {
    pos.push(x, h + y, baseZ + u);
    uvs.push(baseZ + u, h + y);
  }
  // Fan from the first point; the polygon is convex. Wound so the face looks along +x when facing is 1.
  const index: number[] = [];
  const ccw = area2(poly) > 0;
  // In (z, y) seen from +x, z runs to the left: an anticlockwise (u, y) polygon looks along -x.
  const flip = (ccw ? -1 : 1) !== facing;
  for (let i = 1; i + 1 < poly.length; i++) index.push(...(flip ? [0, i + 1, i] : [0, i, i + 1]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Clips a convex polygon (u, y) to the box u0..u1, y0..y1 (Sutherland-Hodgman). */
function clipBox(poly: [number, number][], u0: number, u1: number, y0: number, y1: number): [number, number][] {
  const planes: [(p: [number, number]) => number][] = [[(p) => p[0] - u0], [(p) => u1 - p[0]], [(p) => p[1] - y0], [(p) => y1 - p[1]]];
  let out = poly;
  for (const [d] of planes) {
    const next: [number, number][] = [];
    for (let i = 0; i < out.length; i++) {
      const [a, b] = [out[i]!, out[(i + 1) % out.length]!];
      const [da, db] = [d(a), d(b)];
      if (da >= 0) next.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    out = next;
    if (out.length < 3) return [];
  }
  return out;
}

/** The crash cushion's tints: hi-vis yellow nose, black chevrons, the dark energy cartridges under the panels. */
const CUSHION_TINT = { yellow: 0xf2c218, black: 0x1d1d1f, cartridge: 0x3a3d40 } as const;

/**
 * A crash cushion in front of the median barrier's end at x, pointing `dir` along x: the barrier's full width,
 * CUSHION_HEIGHT tall. Galvanised fender panels down both sides, each bay's a touch wider than the next so they
 * telescope back on impact (the fish-scale look of the real thing), dark cartridges between them, and a yellow nose
 * with black diagonal stripes. The same box as its collider (highwayTerminalHulls).
 */
export function cushionParts(x: number, dir: -1 | 1): Part[] {
  const parts: Part[] = [];
  const half = MEDIAN_BARRIER_HALF;
  const nose = 0.55;
  const bays = 4;
  const bay = (CUSHION_LENGTH - nose) / bays;
  const at = (d: number) => x + dir * d;
  const road = (d: number) => HIGHWAY_PROFILE(at(d));
  // The cartridges: the body inside the panels, nose to barrier.
  const mid = (CUSHION_LENGTH - nose) / 2;
  parts.push(paint(box(at(mid), road(mid) + (CUSHION_HEIGHT - 0.02) / 2, CROSSING_Z, CUSHION_LENGTH - nose, CUSHION_HEIGHT - 0.02, 2 * half - 0.12), CUSHION_TINT.cartridge));
  for (let i = 0; i < bays; i++) {
    // Bay 0 is at the barrier (widest); each one nearer the nose steps in a little and overlaps the one behind it.
    const c = (i + 0.5) * bay;
    const z = half - 0.03 - i * 0.012;
    for (const side of [-1, 1]) {
      // A thrie-beam panel: three corrugations, drawn as a flat panel with a raised middle rib.
      parts.push(paint(box(at(c), road(c) + 0.48, CROSSING_Z + side * z, bay + 0.08, 0.62, 0.05), TINT.galvanised));
      parts.push(paint(box(at(c), road(c) + 0.48, CROSSING_Z + side * (z + 0.03), bay + 0.08, 0.14, 0.03), TINT.steel));
    }
    // The diaphragm between bays, a steel frame across the top.
    parts.push(paint(box(at(i * bay + 0.04), road(i * bay) + CUSHION_HEIGHT - 0.04, CROSSING_Z, 0.08, 0.08, 2 * half - 0.04), TINT.steel));
  }
  // The nose: a yellow plastic box, and the chevron sheet on its face (a hair proud of it).
  const n = CUSHION_LENGTH - nose / 2;
  parts.push(paint(box(at(n), road(n) + CUSHION_HEIGHT / 2, CROSSING_Z, nose, CUSHION_HEIGHT, 2 * half), CUSHION_TINT.yellow));
  const face = at(CUSHION_LENGTH + 0.008);
  const [y0, y1] = [0.08, CUSHION_HEIGHT - 0.06];
  const u0 = -half + 0.05;
  const u1 = half - 0.05;
  const width = 0.13;
  // Stripes slant down toward the side traffic passes on: both ways from the middle (a chevron), as the real noses are.
  for (const side of [-1, 1] as const) {
    for (let k = 0; k < 6; k++) {
      const o = 0.04 + k * 0.26;
      const a = side * o;
      const stripe: [number, number][] = [[a, y1], [a + side * width, y1], [a + side * (width + y1 - y0), y0], [a + side * (y1 - y0), y0]];
      const poly = clipBox(side > 0 ? stripe : stripe.reverse(), side > 0 ? 0 : u0, side > 0 ? u1 : 0, y0, y1);
      if (poly.length >= 3) parts.push(paint(endCap(face, poly, CROSSING_Z, dir), CUSHION_TINT.black));
    }
  }
  return parts;
}

/** The outer parapet's F-shape at the carriageway's edge e (u from its centre line), facing side. */
function parapetSection(e: number, side: -1 | 1): [number, number][] {
  const w = VIADUCT_BARRIER_WIDTH;
  return [[e - side * w, 0], [e - side * (w - 0.08), 0.08], [e - side * (w - 0.17), 0.33], [e - side * 0.2, VIADUCT_BARRIER], [e, VIADUCT_BARRIER], [e, 0]];
}

/** The median barrier's whole section from the crossing's centre line: both F-shaped faces and the cap between. */
function medianSection(): [number, number][] {
  const m = MEDIAN_BARRIER_HALF;
  const w = VIADUCT_BARRIER_WIDTH;
  return [[-m, 0], [-m + 0.08, 0.08], [-m + 0.17, 0.33], [-m + w - 0.2, VIADUCT_BARRIER], [m - w + 0.2, VIADUCT_BARRIER], [m - 0.17, 0.33], [m - 0.08, 0.08], [m, 0]];
}

/**
 * The outer parapets' ends on Isla Larga: each F-shape turns down to the road over PARAPET_TAPER (a sloped end, as on
 * real roads where a barrier ends facing traffic), the same wedge as its collider (highwayTerminalHulls).
 */
function taperParts(): Part[] {
  const parts: Part[] = [];
  const half = CARRIAGEWAY / 2;
  const xs = [PARAPET_END, PARAPET_END + PARAPET_TAPER / 2, PARAPET_END + PARAPET_TAPER];
  for (const { z, outer } of CARRIAGEWAYS) {
    const f = parapetSection(outer * half, outer);
    const section = (x: number): [number, number][] => {
      const k = Math.max(0.03 / VIADUCT_BARRIER, 1 - (x - PARAPET_END) / PARAPET_TAPER);
      return f.map(([u, y]) => [u, y * k]);
    };
    for (const g of ring(xs, section, z, f.length - 1)) parts.push(paint(g, TINT.concrete));
    parts.push(paint(endCap(xs[2]!, section(xs[2]!), z, 1), TINT.concrete));
  }
  return parts;
}

/** Where the abutment off the mainland's seawall ends: the first pier. */
const ABUTMENT_END = 100;
/** The median between the carriageways (m from the centre line), closed over by one double-faced barrier. */
const MEDIAN_HALF = HIGHWAY_WIDTH / 2 - CARRIAGEWAY;

/**
 * The girder, parapets and rails of both carriageways over x0..x1, and the median barrier between them. The parapets
 * are F-shape concrete; the outer ones carry a steel rail on posts. The median is one barrier: the two decks' inner
 * parapets, capped and closed under across the gap, so it reads as a solid wall with no sea showing through.
 */
export function deckParts(x0: number, x1: number, fine = false): Part[] {
  const parts: Part[] = [];
  const half = CARRIAGEWAY / 2;
  const xs = stations(x0, x1);
  for (const { z, outer, viaduct } of CARRIAGEWAYS) {
    // Off the seawall the deck is barely over the water: an abutment, solid walls down into the sea, as far as the
    // first pier, so it reads as the bridge's landing rather than a slab skimming the waves.
    const ax1 = Math.min(x1, ABUTMENT_END);
    if (ax1 - x0 > 0.5) {
      const axs = stations(x0, ax1, 6);
      const foot = (x: number) => WATER_LEVEL - 3 - HIGHWAY_PROFILE(x);
      parts.push(paint(strip(axs, (x) => [[outer * half, -SLAB], [outer * half, foot(x)]], z, [outer, 0]), TINT.concrete));
      parts.push(paint(strip(axs, (x) => [[-outer * half, -SLAB], [-outer * half, foot(x)]], z, [-outer, 0]), TINT.concrete));
      if (x1 > ABUTMENT_END) {
        const y = HIGHWAY_PROFILE(ABUTMENT_END);
        parts.push(paint(box(ABUTMENT_END - 0.6, (y - SLAB + WATER_LEVEL - 3) / 2, z, 1.2, y - SLAB - (WATER_LEVEL - 3), CARRIAGEWAY), TINT.concrete));
      }
    }
    // The girder: slab edges, cantilever soffits, the box's webs and floor (closed by the road on top, not swept).
    const section = (x: number): [number, number][] => {
      const d = girderDepth(x);
      return [[-half, 0], [-half, -SLAB], [-half + CANTILEVER, -SLAB - 0.05], [-half + BOX_INSET, -d], [half - BOX_INSET, -d], [half - CANTILEVER, -SLAB - 0.05], [half, -SLAB], [half, 0]];
    };
    for (const g of ring(xs, section, z, 7)) parts.push(paint(g, TINT.soffit));
    // Parapets (F-shape, 1.1 m) both sides while the road is up on structure, and a steel rail on the outer one.
    const px1 = Math.min(x1, PARAPET_END);
    if (px1 - x0 > 1) {
      const pxs = stations(x0, px1);
      for (const side of [-1, 1] as const) {
        const e = side * half;
        // Toe, the F-shape's break, the top's road edge, its back edge, the back's foot (closed along the deck).
        const f = parapetSection(e, side);
        // Open where a ramp runs alongside (the carriageway's barrier gaps; its points run west to east, so side is z's sign).
        for (const run of barrierRuns(pxs, viaduct, side)) {
          // The median parapet's back faces its twin across the gap, hidden by the closure: not swept.
          const n = side === outer ? f.length - 1 : f.length - 2;
          for (const g of ring(run, () => f, z, n)) parts.push(paint(g, TINT.concrete));
          if (side === outer) parts.push(...railParts(run, z, e, side, fine));
          // The outer parapet's own ends at the crossing's two ends, closed (the median's are, in medianParts; the
          // ends at the ramps' gaps belong to the interchange's gores).
          if (side === outer && run[0] === HIGHWAY_WEST) parts.push(paint(endCap(HIGHWAY_WEST, f, z, -1), TINT.concrete));
          if (side === outer && run.at(-1) === PARAPET_END) parts.push(paint(endCap(PARAPET_END, f, z, 1), TINT.concrete));
        }
      }
    }
  }
  parts.push(...medianParts(x0, x1));
  if (x0 <= PARAPET_END && x1 > PARAPET_END) parts.push(...taperParts());
  return parts;
}

/**
 * The outer parapet's rail: a steel tube 40 cm over the parapet's top, on posts every 2.5 m (`fine`, Medium and High).
 * On Low a continuous 2 cm upstand stands in for the posts: there the first cell is in view of the spawn, and every
 * triangle counts.
 */
function railParts(run: readonly number[], z: number, e: number, side: -1 | 1, fine: boolean): Part[] {
  const r = e - side * 0.12;
  const top = VIADUCT_BARRIER + 0.42;
  const tube: [number, number][] = [[r - 0.065, top - 0.11], [r + 0.065, top - 0.11], [r + 0.065, top], [r - 0.065, top]];
  if (!fine) {
    const rail: [number, number][] = [[r - 0.065, top - 0.11], [r - 0.01, top - 0.11], [r - 0.01, VIADUCT_BARRIER], [r + 0.01, VIADUCT_BARRIER], [r + 0.01, top - 0.11], [r + 0.065, top - 0.11], [r + 0.065, top], [r - 0.065, top]];
    return ring(run, () => rail, z, 2).concat(ring(run, () => rail, z).slice(3)).map((g) => paint(g, TINT.steel));
  }
  const parts = ring(run, () => tube, z).map((g) => paint(g, TINT.steel));
  for (let x = Math.ceil(run[0]! / 2.5) * 2.5 + 0.5; x < run.at(-1)! - 0.3; x += 2.5) {
    parts.push(paint(box(x, HIGHWAY_PROFILE(x) + VIADUCT_BARRIER + 0.16, z + r, 0.1, 0.32, 0.08), TINT.steel));
  }
  return parts;
}

/**
 * The median over x0..x1: on structure, a cap across the gap at the parapets' height and a closure under it at the
 * slab's soffit; on Isla Larga, where the parapets end, a raised kerb on the boulevard.
 */
export function medianParts(x0: number, x1: number): Part[] {
  const parts: Part[] = [];
  const m = MEDIAN_HALF;
  const px1 = Math.min(x1, PARAPET_END);
  if (px1 - x0 > 1) {
    const xs = stations(x0, px1);
    parts.push(paint(strip(xs, () => [[-m, VIADUCT_BARRIER], [m, VIADUCT_BARRIER]], CROSSING_Z, [0, 1]), TINT.concrete));
    parts.push(paint(strip(xs, () => [[-m, -SLAB], [m, -SLAB]], CROSSING_Z, [0, -1]), TINT.soffit));
  }
  // Its ends: closed across the whole barrier and the slab's gap under it, with a crash cushion in front.
  for (const { x, dir } of MEDIAN_ENDS) {
    if (x < x0 || x >= x1 || (x === x0 && dir === 1)) continue;
    parts.push(paint(endCap(x, medianSection(), CROSSING_Z, dir), TINT.concrete));
    parts.push(paint(endCap(x, [[-m, 0], [m, 0], [m, -SLAB], [-m, -SLAB]], CROSSING_Z, dir), TINT.soffit));
    parts.push(...cushionParts(x, dir));
  }
  const kx0 = Math.max(x0, PARAPET_END);
  if (x1 - kx0 > 1) {
    // Sides and top; the foot along the road isn't swept.
    const kerb: [number, number][] = [[m, 0], [m - 0.05, 0.18], [-m + 0.05, 0.18], [-m, 0]];
    for (const g of ring(stations(kx0, x1), () => kerb, CROSSING_Z, 3)) parts.push(paint(g, TINT.concrete));
  }
  return parts;
}

/** Piers standing in x0..x1: a column under the median and a hammerhead cap under both girders. */
export function pierParts(x0: number, x1: number, seabed: (x: number, z: number) => number): Part[] {
  const parts: Part[] = [];
  for (const x of [...PIER_XS, ...ANCHOR_PIERS]) {
    if (x < x0 || x >= x1) continue;
    for (const b of pierBoxes(x, Math.min(seabed(x, CROSSING_Z), WATER_LEVEL - 1))) parts.push(boxOf(b));
  }
  return parts;
}

const boxOf = (b: StructureBox): Part => box(b.x, b.y, b.z, b.sx, b.sy, b.sz);
const legOf = (l: StructureLeg): Part => strut(new THREE.Vector3(l.x, l.y0, l.z0), new THREE.Vector3(l.x, l.y1, l.z1), l.w, l.t);

/**
 * A pylon at x (shared pylonFrame, the same shapes as its colliders): pile cap, two legs standing outside the deck and
 * leaning in to meet over it, the column, a cross beam under the deck between the legs.
 */
export function pylonParts(x: number, detail: boolean): Part[] {
  const f = pylonFrame(x, !detail);
  const parts: Part[] = [boxOf(f.cap), ...f.legs.map(legOf), ...f.joints.map(boxOf), boxOf(f.column), boxOf(f.beam)];
  // The stays: a single plane in the median, a semi-fan each way from the column's top 55 m down to deck anchors.
  const n = detail ? STAYS_PER_SIDE : 6;
  for (const side of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const ax = x + side * (24 + t * 172);
      // Anchored on the median barrier's cap, in a steel anchor box; into the column's top in a fan.
      const deck = new THREE.Vector3(ax, HIGHWAY_PROFILE(ax) + VIADUCT_BARRIER + 0.25, CROSSING_Z);
      const tower = new THREE.Vector3(x + side * 1.2, PYLON_TOP - 55 + t * 50, CROSSING_Z);
      parts.push(paint(strut(deck, tower, detail ? 0.2 : 0.5, detail ? 0.2 : 0.5), TINT.stay));
      if (detail) parts.push(paint(box(ax, HIGHWAY_PROFILE(ax) + VIADUCT_BARRIER + 0.2, CROSSING_Z, 0.9, 0.4, 0.5), TINT.anchor));
    }
  }
  return parts;
}

/** Where the median lamps stand (x), every LAMP_SPACING, but not across the cable-stayed span (the stays are there). */
export function lampXs(): number[] {
  const xs: number[] = [];
  for (let x = HIGHWAY_WEST + 20; x < PARAPET_END; x += LAMP_SPACING) if (!(x > ANCHOR_PIERS[0] - 10 && x < ANCHOR_PIERS[1] + 10)) xs.push(x);
  return xs;
}

/**
 * Lamps across the cable-stayed span, where the stays fill the median: a pole on each outer parapet with its arm
 * reaching in over the outer lanes, every LAMP_SPACING, clear of the pylons. Without them the main span was the one
 * unlit stretch of the crossing at night.
 */
export function spanLampXs(): number[] {
  const xs: number[] = [];
  for (let x = ANCHOR_PIERS[0] + 14; x < ANCHOR_PIERS[1] - 10; x += LAMP_SPACING) if (PYLONS.every((p) => Math.abs(x - p) > 14)) xs.push(x);
  return xs;
}

/** The outer parapet's line on `side` (+1 east-bound edge), where the span lamps stand. */
const spanEdge = (side: -1 | 1): number => CROSSING_Z + side * (HIGHWAY_WIDTH / 2 - 0.3);

/** Every lamp head (median and span) and the pool of light it throws: head centre, pool centre. */
export function lampSpots(): { x: number; head: number; pool: number }[] {
  const out: { x: number; head: number; pool: number }[] = [];
  for (const x of lampXs()) for (const side of [-1, 1]) out.push({ x, head: CROSSING_Z + side * 3.5, pool: CROSSING_Z + side * POOL_OUT });
  for (const x of spanLampXs()) for (const side of [-1, 1] as const) out.push({ x, head: spanEdge(side) - side * 3.5, pool: spanEdge(side) - side * POOL_OUT });
  return out;
}

/** Median lamps in x0..x1: a galvanised pole standing on the median barrier, an arm and a head out over each carriageway. */
export function lampParts(x0: number, x1: number, fine = false): Part[] {
  const parts: Part[] = [];
  for (const x of lampXs()) {
    if (x < x0 || x >= x1) continue;
    const h = HIGHWAY_PROFILE(x);
    const base = h + VIADUCT_BARRIER;
    if (fine) {
      // A base plate on the barrier's cap, and the pole (a taper is too fine to see: a slimmer upper section instead).
      parts.push(paint(box(x, base + 0.03, CROSSING_Z, 0.5, 0.06, 0.5), TINT.steel));
      parts.push(paint(box(x, base + 3, CROSSING_Z, 0.26, 6, 0.26), TINT.galvanised));
      parts.push(paint(box(x, (base + 6 + h + LAMP_HEIGHT) / 2, CROSSING_Z, 0.2, h + LAMP_HEIGHT - base - 6, 0.2), TINT.galvanised));
    } else {
      parts.push(paint(box(x, (base + h + LAMP_HEIGHT) / 2, CROSSING_Z, 0.24, h + LAMP_HEIGHT - base, 0.24), TINT.galvanised));
    }
    for (const side of [-1, 1]) {
      const top = new THREE.Vector3(x, h + LAMP_HEIGHT - 0.1, CROSSING_Z);
      const end = new THREE.Vector3(x, h + LAMP_HEIGHT + 0.25, CROSSING_Z + side * 3.1);
      parts.push(paint(strut(top, end, 0.1, 0.1), TINT.galvanised));
      parts.push(paint(box(x, h + LAMP_HEIGHT + 0.2, CROSSING_Z + side * 3.5, 0.42, 0.14, 0.9), TINT.lampHead));
    }
  }
  for (const x of spanLampXs()) {
    if (x < x0 || x >= x1) continue;
    const h = HIGHWAY_PROFILE(x);
    const base = h + VIADUCT_BARRIER;
    for (const side of [-1, 1] as const) {
      const z = spanEdge(side);
      if (fine) parts.push(paint(box(x, base + 0.03, z, 0.5, 0.06, 0.5), TINT.steel));
      parts.push(paint(box(x, (base + h + LAMP_HEIGHT) / 2, z, 0.22, h + LAMP_HEIGHT - base, 0.22), TINT.galvanised));
      const top = new THREE.Vector3(x, h + LAMP_HEIGHT - 0.1, z);
      const end = new THREE.Vector3(x, h + LAMP_HEIGHT + 0.25, z - side * 3.1);
      parts.push(paint(strut(top, end, 0.1, 0.1), TINT.galvanised));
      parts.push(paint(box(x, h + LAMP_HEIGHT + 0.2, z - side * 3.5, 0.42, 0.14, 0.9), TINT.lampHead));
    }
  }
  return parts;
}

/** A sign's place and which picture on the sheet it shows. */
interface SignSpot {
  x: number;
  z: number;
  /** Faces traffic coming this way along x (+1 eastbound: the face looks west). */
  facing: 1 | -1;
  kind: 'limit' | 'isla' | 'mainland' | 'airport' | 'exitOnly' | 'gore' | 'advisory';
  /** Overhead on a gantry over the carriageway, or on a post on the shoulder. */
  overhead: boolean;
  /** Off the highway (a ramp's advisory): the travel heading it faces, and the road's height there. */
  heading?: readonly [number, number];
  base?: number;
  /** A gantry's posts (z), if not at the carriageway's edges; false for a second sign on a gantry already standing. */
  posts?: readonly [number, number] | false;
}

/** The ramps with a junction, and how far the auxiliary lane's road reaches past the through edge (its right edge). */
const HIGHWAY_RAMPS = INTERCHANGE_RAMP_VIADUCTS;
const AUX_REACH = AUX_OFFSET + SLIP_WIDTH / 2;

/** Ramp advisory speed: what the exits' first curves are signed for (mph), 40 m past each nose. */
const ADVISORY_PAST_NOSE = 40;

/**
 * The signs: 65 mph limits after each end and at mid-span; for each exit, an advance guide sign, a gantry where the
 * auxiliary lane is full width (the through destination over the through lanes, "Airport, EXIT ONLY" with a down arrow
 * over the auxiliary lane), the gore sign standing on the nose, and an exit advisory speed sign on the ramp.
 */
export const SIGNS: readonly SignSpot[] = (() => {
  const out: SignSpot[] = [
    { x: 130, z: EB_Z + CARRIAGEWAY / 2 - 1.2, facing: 1, kind: 'limit', overhead: false },
    { x: 3300, z: EB_Z + CARRIAGEWAY / 2 - 1.2, facing: 1, kind: 'limit', overhead: false },
    { x: 4540, z: WB_Z - CARRIAGEWAY / 2 + 1.2, facing: -1, kind: 'limit', overhead: false },
    { x: 1600, z: WB_Z - CARRIAGEWAY / 2 + 1.2, facing: -1, kind: 'limit', overhead: false },
    // The advance signs for Exit 1 (Cayo Pilar and the airport), and Mainland straight on near the island end.
    { x: 105, z: EB_Z, facing: 1, kind: 'airport', overhead: true },
    { x: 1300, z: WB_Z, facing: -1, kind: 'airport', overhead: true },
    { x: 4420, z: WB_Z, facing: -1, kind: 'mainland', overhead: true },
  ];
  for (const j of RAMP_JUNCTIONS) {
    if (j.kind !== 'exit') continue;
    const eb = j.carriageway === HIGHWAY_EB.id;
    const facing = eb ? 1 : -1;
    const centre = eb ? EB_Z : WB_Z;
    // Where the auxiliary lane is full width, a little past the taper.
    const ramp = HIGHWAY_RAMPS.find((v) => v.id === j.ramp)!;
    const at = rampPose(ramp, j.taperS + 12);
    const posts: [number, number] = [centre - j.out * (CARRIAGEWAY / 2 - 0.3), j.throughZ + j.out * (AUX_REACH - 0.3)];
    out.push({ x: at.x, z: j.throughZ + j.out * 2.5, facing, kind: 'exitOnly', overhead: true, posts });
    out.push({ x: at.x, z: j.throughZ - j.out * 4.75, facing, kind: eb ? 'isla' : 'mainland', overhead: true, posts: false });
    // The gore sign on the nose's barriers, a few metres back from the bullnose.
    out.push({ x: j.noseX + facing * 4, z: j.edgeZ, facing, kind: 'gore', overhead: false });
    const adv = rampPose(ramp, j.noseS + ADVISORY_PAST_NOSE);
    out.push({ x: adv.x - adv.dz * (SLIP_WIDTH / 2 - 0.9), z: adv.z + adv.dx * (SLIP_WIDTH / 2 - 0.9), facing, kind: 'advisory', overhead: false, heading: [adv.dx, adv.dz], base: adv.h });
  }
  return out;
})();

/** A point on a ramp's centreline at s, its heading and road height. */
function rampPose(v: Viaduct, s: number): { x: number; z: number; h: number; dx: number; dz: number } {
  let i = 0;
  while (i < v.points.length - 2 && v.s[i + 1]! < s) i++;
  const [a, b] = [v.points[i]!, v.points[i + 1]!];
  const len = v.s[i + 1]! - v.s[i]! || 1;
  const t = Math.max(0, Math.min(1, (s - v.s[i]!) / len));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

/** The sheet's size (px). */
const SHEET_W = 1024;
const SHEET_H = 1280;
/** Where each picture sits on the sheet (u0, v0, u1, v1) and its size in the world (m). */
const SHEET: Record<SignSpot['kind'], { uv: [number, number, number, number]; w: number; h: number }> = {
  limit: { uv: [0, 0, 0.25, 320 / SHEET_H], w: 1.2, h: 1.5 },
  isla: { uv: [0.25, 0, 1, 256 / SHEET_H], w: 9, h: 3 },
  mainland: { uv: [0.25, 256 / SHEET_H, 1, 512 / SHEET_H], w: 9, h: 3 },
  airport: { uv: [0.25, 512 / SHEET_H, 1, 768 / SHEET_H], w: 9, h: 3 },
  exitOnly: { uv: [0.25, 768 / SHEET_H, 1, 1088 / SHEET_H], w: 6.6, h: 2.75 },
  gore: { uv: [0, 768 / SHEET_H, 0.25, 960 / SHEET_H], w: 1.8, h: 1.35 },
  advisory: { uv: [0, 960 / SHEET_H, 0.25, 1216 / SHEET_H], w: 1.05, h: 1.05 },
};

/** The sign faces, drawn once on a canvas: US-style (MUTCD) speed limit, and green guide signs with arrows. */
function signSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SHEET_W;
  c.height = SHEET_H;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  const WHITE = '#f4f4ef';
  const GREEN = '#0b6b3a';
  const font = (px: number, weight = 600) => `${weight} ${px}px "Arial Narrow", Arial, sans-serif`;
  // Speed limit: white, black border and text, 256 x 320.
  g.fillStyle = WHITE;
  g.fillRect(0, 0, 256, 320);
  g.strokeStyle = '#111';
  g.lineWidth = 10;
  g.strokeRect(12, 12, 232, 296);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.font = font(46, 700);
  g.fillText('SPEED', 128, 80);
  g.fillText('LIMIT', 128, 132);
  g.font = font(132, 700);
  g.fillText('65', 128, 270);
  /** An arrow at (x, y), `len` long, pointing `angle` (0 up, clockwise). */
  const arrow = (x: number, y: number, angle: number, len = 176, w = 1) => {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(w, len / 176);
    g.beginPath();
    g.moveTo(0, -88);
    g.lineTo(44, -18);
    g.lineTo(16, -18);
    g.lineTo(16, 88);
    g.lineTo(-16, 88);
    g.lineTo(-16, -18);
    g.lineTo(-44, -18);
    g.closePath();
    g.fill();
    g.restore();
  };
  /** A green panel with a white border (rounded corners, as the sheeting is cut). */
  const panel = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = GREEN;
    g.fillRect(x, y, w, h);
    g.strokeStyle = WHITE;
    g.lineWidth = 8;
    g.beginPath();
    g.roundRect(x + 12, y + 12, w - 24, h - 24, 18);
    g.stroke();
  };
  // Guide signs: green, white border, white lettering and an up arrow.
  const guide = (y: number, lines: string[], exit = false) => {
    panel(256, y, 768, 256);
    g.fillStyle = WHITE;
    g.textAlign = 'left';
    // Three lines set smaller, to fit the panel.
    const [size, step, top] = lines.length > 2 ? [50, 62, 82] : [64, 78, 110];
    g.font = font(size);
    lines.forEach((t, i) => g.fillText(t, 300, y + top + i * step));
    // Arrow at the right: up for straight on, up and to the right for an exit.
    arrow(930, y + 128, exit ? Math.PI / 4 : 0);
  };
  guide(0, ['Isla Larga', 'Straight on']);
  guide(256, ['Mainland', 'Downtown']);
  guide(512, ['Cayo Pilar', 'Airport', 'Exit 1, right lane'], true);
  // Over the auxiliary lane: an exit tab, the destination and a down arrow, and the yellow EXIT ONLY panel under it.
  const ex = { x: 256, y: 768, w: 768, h: 320 };
  panel(ex.x, ex.y, ex.w, 236);
  g.fillStyle = WHITE;
  g.textAlign = 'left';
  g.font = font(44, 700);
  g.fillText('EXIT 1', ex.x + 40, ex.y + 70);
  g.font = font(84);
  g.fillText('Cayo Pilar', ex.x + 40, ex.y + 170);
  arrow(ex.x + 650, ex.y + 120, Math.PI, 150, 0.9);
  g.fillStyle = '#e8b417';
  g.fillRect(ex.x, ex.y + 236, ex.w, 84);
  g.strokeStyle = '#111';
  g.lineWidth = 6;
  g.strokeRect(ex.x + 8, ex.y + 242, ex.w - 16, 72);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.font = font(60, 700);
  g.fillText('EXIT ONLY', ex.x + ex.w / 2, ex.y + 299);
  // The gore sign: EXIT 1 with an arrow up and to the right.
  panel(0, 768, 256, 192);
  g.fillStyle = WHITE;
  g.textAlign = 'center';
  g.font = font(54, 700);
  g.fillText('EXIT', 92, 845);
  g.fillText('1', 92, 912);
  arrow(190, 864, Math.PI / 4, 120, 0.8);
  // Exit advisory: yellow, black border, EXIT 25 MPH.
  g.fillStyle = '#e8b417';
  g.fillRect(0, 960, 256, 256);
  g.strokeStyle = '#111';
  g.lineWidth = 9;
  g.strokeRect(12, 972, 232, 232);
  g.fillStyle = '#111';
  g.font = font(54, 700);
  g.fillText('EXIT', 128, 1032);
  g.font = font(104, 700);
  g.fillText('25', 128, 1130);
  g.font = font(46, 700);
  g.fillText('MPH', 128, 1188);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The signs' faces (on the sheet) and their posts and gantries (concrete and steel). */
export function signParts(x0: number, x1: number): { faces: Part[]; frames: Part[] } {
  const faces: Part[] = [];
  const frames: Part[] = [];
  for (const s of SIGNS) {
    if (s.x < x0 || s.x >= x1) continue;
    const h = s.base ?? HIGHWAY_PROFILE(s.x);
    const sheet = SHEET[s.kind];
    // A gore sign stands on the nose's barriers; the rest on the shoulder or over the lanes.
    const foot = s.kind === 'gore' ? h + VIADUCT_BARRIER : h;
    const y = s.overhead ? h + 6.2 + sheet.h / 2 : foot + 1.6 + sheet.h / 2;
    const face = new THREE.PlaneGeometry(sheet.w, sheet.h);
    const [u0, v0, u1, v1] = sheet.uv;
    const uv = face.getAttribute('uv');
    // PlaneGeometry's corners: (0,1) (1,1) (0,0) (1,0) in uv; the sheet's v runs down from the top.
    uv.setXY(0, u0, 1 - v0);
    uv.setXY(1, u1, 1 - v0);
    uv.setXY(2, u0, 1 - v1);
    uv.setXY(3, u1, 1 - v1);
    // Looking back along the travel heading at the traffic coming (PlaneGeometry faces +z; a turn of t about y takes
    // +z to (sin t, 0, cos t)).
    const [dx, dz] = s.heading ?? [s.facing, 0];
    const turn = Math.atan2(-dx, -dz);
    const place = (g: Part, along: number) => g.rotateY(turn).translate(s.x - dx * along, 0, s.z - dz * along);
    faces.push(place(face.translate(0, y, 0), 0.06));
    // The back of the panel, and what holds it up.
    frames.push(paint(place(new THREE.BoxGeometry(sheet.w, sheet.h, 0.08).translate(0, y, 0), -0.02), TINT.galvanised));
    if (s.overhead) {
      if (s.posts === false) continue;
      const half = CARRIAGEWAY / 2 - 0.3;
      const [za, zb] = s.posts ?? [s.z - half, s.z + half];
      for (const zp of [za, zb]) frames.push(paint(box(s.x + s.facing * 0.4, h + 4.6, zp, 0.35, 9.2, 0.35), TINT.galvanised));
      frames.push(paint(box(s.x + s.facing * 0.4, h + 6.0, (za + zb) / 2, 0.5, 0.6, Math.abs(zb - za) - 0.4), TINT.galvanised));
      // A truss chord at the top too, and the sign's mounting arms (a gantry reads as steelwork, not a plank).
      frames.push(paint(box(s.x + s.facing * 0.4, h + 9.0, (za + zb) / 2, 0.4, 0.4, Math.abs(zb - za) - 0.4), TINT.galvanised));
    } else {
      const top = y - sheet.h / 2 + 0.2;
      frames.push(paint(place(new THREE.BoxGeometry(0.12, top - foot, 0.12).translate(0, (top + foot) / 2, 0), -0.1), TINT.galvanised));
    }
  }
  return { faces, frames };
}

/** The far proxy: the whole crossing in a couple of thousand triangles (deck boxes, piers, pylons, a few stays). */
export function proxyParts(): Part[] {
  const parts: Part[] = [];
  // Seen from kilometres off, a chord may sag a few decimetres: one box per straight grade.
  const xs = stations(HIGHWAY_WEST, HIGHWAY_EAST, 100, 0.3);
  for (let i = 0; i + 1 < xs.length; i++) {
    const [x, xe] = [xs[i]!, xs[i + 1]!];
    if (xe - x < 1) continue;
    const [h0, h1] = [HIGHWAY_PROFILE(x), HIGHWAY_PROFILE(xe)];
    const d = girderDepth((x + xe) / 2);
    // A little inside the near cells' deck, so where both draw the near one wins.
    const a = new THREE.Vector3(x, (h0 - d / 2) - 0.1, CROSSING_Z);
    const b = new THREE.Vector3(xe, (h1 - d / 2) - 0.1, CROSSING_Z);
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(len, d - 0.2, HIGHWAY_WIDTH - 0.4);
    g.rotateZ(Math.atan2(h1 - h0, xe - x));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, CROSSING_Z);
    parts.push(metres(g));
  }
  for (const x of [...PIER_XS, ...ANCHOR_PIERS]) {
    const top = HIGHWAY_PROFILE(x) - girderDepth(x) - 0.1;
    // Only to the waterline: drawn nearer than the far sea (squeeze), anything under water would show through it.
    const foot = WATER_LEVEL - 0.2;
    if (top - 2 < WATER_LEVEL + 0.5) continue;
    parts.push(box(x, (foot + top) / 2, CROSSING_Z, 2.8, top - foot, 5.6));
  }
  for (const x of PYLONS) parts.push(...pylonParts(x, false));
  // One plain material out there: no tints.
  for (const g of parts) g.deleteAttribute('color');
  return parts;
}

/** The pool of light each median lamp throws on its carriageway at night (m across), and how far out from the median. */
const POOL_SIZE = 24;
const POOL_OUT = 6;

/** Night point lights' colours (linear, before the glow): aviation red, channel green, the lamps' high-pressure sodium. */
const RED: readonly [number, number, number] = [1, 0.02, 0.01];
const GREEN: readonly [number, number, number] = [0.03, 1, 0.3];
const SODIUM: readonly [number, number, number] = [1, 0.62, 0.3];

/** A night light: a small octahedron that knows its centre (to grow with distance) and its colour. */
function pointLight(x: number, y: number, z: number, size: number, tint: readonly [number, number, number]): Part {
  const g = new THREE.OctahedronGeometry(size, 0).translate(x, y, z);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  g.setAttribute('centre', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [x, y, z]).flat(), 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => tint).flat(), 3));
  return g;
}

/** The red aviation lights: on each pylon's top, and on both faces where the legs join (each a small octahedron). */
export function aviationLightParts(): Part[] {
  const parts: Part[] = [];
  for (const x of PYLONS) {
    parts.push(pointLight(x, PYLON_TOP + 0.9, CROSSING_Z, 0.9, RED));
    for (const side of [-1, 1]) parts.push(pointLight(x + side * 2.6, pylonFrame(x).join + 4, CROSSING_Z, 0.9, RED));
  }
  return parts;
}

/**
 * The rest of the bridge's lights as points seen from afar: each median lamp's head (the lens faces down, so from off
 * the deck it can't be seen at all), and the channel's navigation lights under the main span on both faces, green on
 * its centre line and red at each edge (USCG bridge lighting, 33 CFR 118).
 */
export function deckLightParts(): Part[] {
  const parts: Part[] = [];
  for (const l of lampSpots()) parts.push(pointLight(l.x, HIGHWAY_PROFILE(l.x) + LAMP_HEIGHT + 0.05, l.head, 0.2, SODIUM));
  // Hung under the cantilevers' tips, on the faces a ship's crew looks up at.
  const under = (x: number) => HIGHWAY_PROFILE(x) - SLAB - 0.6;
  const face = HIGHWAY_WIDTH / 2 - 0.4;
  for (const side of [-1, 1]) {
    parts.push(pointLight((CHANNEL.west + CHANNEL.east) / 2, under((CHANNEL.west + CHANNEL.east) / 2), CROSSING_Z + side * face, 0.6, GREEN));
    for (const x of [CHANNEL.west, CHANNEL.east]) parts.push(pointLight(x, under(x), CROSSING_Z + side * face, 0.6, RED));
  }
  return parts;
}

/** Line paint (linear colours): MUTCD white and yellow, a little dulled by traffic film. */
const PAINT_WHITE = 0xdcd9d0;
const PAINT_YELLOW = 0xd2a32e;
/** US interstate lines: 15 cm wide; lane lines 3 m dashes on a 12 m cycle; 30 cm dotted lines past the ramps' mouths. */
const LINE = 0.15;
const DASH_CYCLE = 12.2;
const DASH = 3.05;

/** 1 inside a line of `width` centred on `centre` across `d`, antialiased by the pixel's footprint. */
function band(d: THREE.Node<'float'>, centre: number | THREE.Node<'float'>, width: number): THREE.Node<'float'> {
  const aa = fwidth(d).max(0.004);
  return float(1).sub(smoothstep(float(width / 2).sub(aa), float(width / 2).add(aa), d.sub(centre).abs()));
}

/** Precast segments along the girder (m), as on segmental box girders. */
const SEGMENT = 3.6;
/** Multiplies the structure's colour on faces that look down: dark joints between segments, each segment's own tone. */
function soffitPattern(): THREE.Node<'float'> {
  const down = smoothstep(float(-0.6), float(-0.85), normalWorld.y);
  const s = positionWorld.x.div(SEGMENT);
  const d = fract(s).sub(0.5).abs().oneMinus().sub(0.5).mul(SEGMENT);
  const joint = band(d, 0, 0.07);
  const tone = hash(floor(s)).sub(0.5).mul(0.12);
  return float(1).add(down.mul(tone.sub(joint.mul(0.4))));
}

/** 1 on the dash of a line dashed `dash` in every `cycle` metres along `s`. */
function dashes(s: THREE.Node<'float'>, cycle: number, dash: number): THREE.Node<'float'> {
  const t = s.div(cycle);
  const aa = fwidth(t).max(1e-4);
  const f = fract(t);
  return smoothstep(float(0).sub(aa), aa, f).mul(float(1).sub(smoothstep(float(dash / cycle).sub(aa), float(dash / cycle).add(aa), f)));
}

/**
 * The highway's colour: its asphalt, worn darker in the wheel paths and lighter on the shoulders, with the lines
 * painted from the plan (world x along, distance from the centre line across): a solid yellow edge line by the median,
 * a dashed white lane line and a solid white edge line by the outer shoulder. Lines stop short of the island's avenue.
 */
function highwayMarkings(): THREE.Node<'vec3'> {
  const x = positionWorld.x;
  const across = positionWorld.z.sub(CROSSING_Z);
  const w = across.abs();
  // From the centre line: the median barrier's face, the inner shoulder, two lanes, the outer shoulder.
  const lane0 = MEDIAN / 2 + INNER_SHOULDER;
  const lane1 = lane0 + LANE_WIDTH;
  const lane2 = lane1 + LANE_WIDTH;
  // From the seawall, where the mouth's paint on the street (block-view.ts) hands over.
  const on = smoothstep(float(HIGHWAY_WEST - 0.02), float(HIGHWAY_WEST), x).mul(float(1).sub(smoothstep(float(HIGHWAY_EAST - 34), float(HIGHWAY_EAST - 33), x)));
  const yellow = band(w, lane0 - LINE / 2, LINE);
  const laneLine = band(w, lane1, LINE).mul(dashes(x.sub(HIGHWAY_WEST), DASH_CYCLE, DASH));
  // (Where a ramp runs alongside, the shoulder past the edge line is the ramp's road, and its shader paints the lines.)
  const edge = band(w, lane2 + LINE / 2, LINE);
  const white = laneLine.add(edge).min(1).mul(on);
  // Wheel paths: two soft darker bands in each lane, 1.7 m apart; the shoulders, less driven on, a shade lighter.
  const track = (c: number) => exp(w.sub(c).div(0.32).pow(2).negate());
  const worn = track(lane0 + LANE_WIDTH / 2 - 0.85).add(track(lane0 + LANE_WIDTH / 2 + 0.85)).add(track(lane1 + LANE_WIDTH / 2 - 0.85)).add(track(lane1 + LANE_WIDTH / 2 + 0.85));
  const shoulder = float(1).sub(step(float(lane0), w).mul(step(w, float(lane2))));
  const base = materialColor.rgb.mul(float(1).sub(worn.mul(0.1)).add(shoulder.mul(0.05)));
  return mix(mix(base, color(PAINT_YELLOW), yellow.mul(on).mul(0.9)), color(PAINT_WHITE), white.mul(0.9));
}

/**
 * The ramps' lines from their uvs (x: metres along, y: metres from the deck's left edge) and attributes (ramp-geometry
 * roadStrip): a yellow left edge line and a white right one where barriered; and where a ramp meets the highway, the
 * through lane's edge line carried on as a 30 cm dotted line along the taper and auxiliary lane, the right edge line
 * running out of it over the taper, and at the gore the two white lines parting with chevrons between them (the V
 * pointing at oncoming traffic) up to the nose.
 */
function rampMarkings(): THREE.Node<'vec3'> {
  const s = uv().x;
  const v = uv().y;
  const edges = attribute('edges', 'vec2');
  const clipTip = attribute('clipTip', 'vec2');
  const junction = attribute('junction', 'vec4');
  const clipAt = clipTip.x;
  const tip = clipTip.y;
  const exit = step(0.5, junction.x);
  const entry = step(0.5, junction.x.negate());
  const any = exit.add(entry);
  // Distances from the tip (an exit's runs from its start, an entry's back from its end).
  const fromTip = (d: THREE.Node<'float'>) => exit.mul(d).add(entry.mul(tip.sub(d)));
  const here = fromTip(s);
  const taperEnd = fromTip(junction.y);
  const gore = fromTip(junction.z);
  const nose = fromTip(junction.w);
  const inTaper = any.mul(float(1).sub(step(taperEnd, here)));
  const beforeGore = any.mul(float(1).sub(step(gore, here)));
  const inGore = any.mul(step(gore, here)).mul(float(1).sub(step(nose, here)));
  const plain = float(1).sub(beforeGore).sub(inGore);
  const bw = VIADUCT_BARRIER_WIDTH;
  const leftAt = bw + 1.0 - LINE / 2;
  const rightAt = SLIP_WIDTH - bw - 1.9 + LINE / 2;
  const dotted = band(v, clipAt.add(0.15) , 0.3).mul(dashes(s, 3.66, 0.91)).mul(beforeGore);
  const throughLine = band(v, clipAt.add(LINE / 2) , LINE).mul(inGore);
  const leftLine = band(v, leftAt, LINE);
  // Over the taper the right line runs from the through edge (at the tip) out to its place.
  const f = smoothstep(float(0), float(1), here.div(taperEnd.max(1)).clamp(0, 1));
  const rightPos = mix(clipAt.add(LINE / 2), float(rightAt), select(inTaper.greaterThan(0.5), f, float(1)));
  const right = band(v, rightPos , LINE).mul(step(0.5, edges.y));
  // Chevrons: 45 degree bars 0.45 m wide every 9 m, inside the gore's two lines.
  const inner = clipAt.add(LINE);
  const outer = float(leftAt - LINE / 2);
  const mid = inner.add(outer).mul(0.5);
  const p = s.sub(v.sub(mid).abs());
  const cyc = fract(p.div(9));
  const aa = fwidth(p).div(9).max(1e-4);
  const bar = smoothstep(float(0.05).sub(aa), float(0.05), cyc).mul(float(1).sub(smoothstep(float(0.1), float(0.1).add(aa), cyc)));
  const inside = smoothstep(inner.add(0.05), inner.add(0.12), v).mul(float(1).sub(smoothstep(outer.sub(0.12), outer.sub(0.05), v)));
  const chevrons = bar.mul(inside).mul(inGore);
  const white = dotted.add(throughLine).add(leftLine.mul(inGore)).add(right).add(chevrons).min(1);
  const yellow = leftLine.mul(step(0.5, edges.x)).mul(plain);
  return mix(mix(materialColor.rgb, color(PAINT_YELLOW), yellow.mul(0.9)), color(PAINT_WHITE), white.mul(0.9));
}

export interface HighwayMaterials {
  asphalt: THREE.Material;
  concrete: THREE.Material;
}

/** Near-detail range by tier: the cells within it are drawn in full; the proxy draws beyond (m). */
export const NEAR_RANGE = { low: 300, medium: 450, high: 650 } as const;

export class HighwayView {
  readonly group = new THREE.Group();
  /**
   * The squeezed layers past the far plane (the proxy, the aviation lights): register it with FarLayers so they hide
   * under water. The aviation lights' own visibility (night) is on the mesh inside it.
   */
  readonly far = new THREE.Group();
  private readonly cells: { x0: number; x1: number; z0: number; z1: number; group: THREE.Group }[] = [];
  private readonly geometries: Part[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly nearCut = uniform(0);
  /**
   * Updates left that draw every cell: each one's buffers go up to the GPU with the first frames, not when the camera
   * first nears it minutes in (a hitch, and what the soak would read as growth), as the street furniture does.
   */
  private warm = WARM_FRAMES;
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  /** Night: lamp lenses, light pools on the deck, the signs' glow and the pylons' aviation lights. */
  private readonly lampGlow = uniform(0);
  private readonly signGlow = uniform(0);
  private readonly night: THREE.Object3D[] = [];
  private poolMaterial: THREE.MeshBasicNodeMaterial | null = null;
  /** Triangles in the far proxy (for the perf report). */
  readonly proxyTriangles: number;
  /** The ramps' lamps, lit at night with the median's. */
  private readonly rampLampSpots: RampLamp[];

  /**
   * `ramps`: the interchange's ramps (drawn in the cells their stretches fall in), `under(x, z, h)`: whether a road runs
   * under h there (no ramp column stands through it).
   */
  constructor(
    materials: HighwayMaterials,
    seabed: (x: number, z: number) => number,
    private readonly near: number,
    ramps: readonly Viaduct[] = [],
    under: (x: number, z: number, h: number) => boolean = () => false,
    /** Medium and High: the finer details (the rails' posts) that Low's triangle budget leaves out. */
    fine = false,
    /** Barnacles, algae and the splash band on the piers and pylon footings below the waterline. */
    growth?: MarineGrowth,
  ) {
    this.group.name = 'highway';
    this.rampLampSpots = ramps.flatMap(rampLamps);
    // The road over the last metres on Isla Larga lies on the boulevard's asphalt: offset so it wins. Its lines are
    // painted in the shader (no extra geometry or draws): the highway's from the plan, the ramps' from their uvs.
    const road = (materials.asphalt as THREE.MeshStandardNodeMaterial).clone();
    Object.assign(road, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    road.colorNode = highwayMarkings();
    road.name = 'highway-road';
    const rampRoad = road.clone();
    rampRoad.colorNode = rampMarkings();
    rampRoad.name = 'highway-ramp-road';
    // The concrete with vertex colours: the steel, lamp heads and stay sheaths tint the same textures (one draw).
    const structure = growth ? growth.material(materials.concrete, 'concrete', 'attribute') : (materials.concrete as THREE.MeshStandardNodeMaterial).clone();
    structure.vertexColors = true;
    // The girder's undersides read as cast concrete, not a flat grey slab: segment joints across them and a tone that
    // shifts a little segment to segment (precast or cast-in-place pours never match). Shader only, no geometry.
    structure.colorNode = (structure.colorNode ?? materialColor.rgb).mul(soffitPattern());
    structure.name = 'highway-structure';
    this.materials.push(rampRoad, structure);
    const sheet = signSheet();
    const signs = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
    if (sheet) {
      signs.map = sheet;
      this.textures.push(sheet);
    }
    // At night the faces stand out a little in the dark (retroreflective sheeting in headlights, which we don't cast).
    if (sheet) signs.emissiveNode = texture(sheet, uv()).rgb.mul(this.signGlow);
    signs.name = 'highway-signs';
    this.materials.push(road, signs);

    const addCell = (name: string, x0: number, x1: number, z0: number, z1: number, meshes: [Part[], THREE.Material, string, boolean][]) => {
      const group = new THREE.Group();
      group.name = name;
      for (const [parts, material, part, receive] of meshes) {
        if (!parts.length) continue;
        if (material === structure) for (const g of parts) if (!g.getAttribute('color')) paint(g, TINT.concrete);
        const merged = mergeGeometries(parts);
        for (const p of parts) p.dispose();
        // The silt at each pier's foot needs the floor under it (the growth reads it per vertex).
        if (growth && material === structure) stampSeabed(merged, seabed);
        this.geometries.push(merged);
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = part;
        mesh.receiveShadow = receive;
        group.add(mesh);
      }
      if (!group.children.length) return;
      this.cells.push({ x0, x1, z0, z1, group });
      this.group.add(group);
    };
    for (let x0 = HIGHWAY_WEST; x0 < HIGHWAY_EAST; x0 += CELL) {
      const x1 = Math.min(HIGHWAY_EAST, x0 + CELL);
      const { faces, frames } = signParts(x0, x1);
      const pylons = PYLONS.filter((x) => x >= x0 && x < x1).flatMap((x) => pylonParts(x, true));
      addCell(`highway-${x0}`, x0, x1, CROSSING_Z - HIGHWAY_WIDTH / 2, CROSSING_Z + HIGHWAY_WIDTH / 2, [
        [roadParts(x0, x1), road, 'road', true],
        [[...deckParts(x0, x1, fine), ...pierParts(x0, x1, seabed), ...lampParts(x0, x1, fine), ...pylons, ...frames], structure, 'structure', true],
        [faces, signs, 'signs', false],
      ]);
    }
    // The ramps in cells of their own, by their own plan extent: on Low they stay with the proxy until the camera nears
    // the interchange, rather than riding in with the highway's first cell (in view of the spawn).
    if (ramps.length) {
      const xs = ramps.flatMap((v) => v.points.map((p) => p.x));
      for (let x0 = Math.floor(Math.min(...xs) / RAMP_CELL) * RAMP_CELL; x0 <= Math.max(...xs); x0 += RAMP_CELL) {
        const x1 = x0 + RAMP_CELL;
        const here = ramps.map((v) => rampParts(v, x0, x1, seabed, under, fine));
        let [z0, z1] = [Infinity, -Infinity];
        for (const v of ramps) for (const p of v.points) if (p.x >= x0 && p.x < x1) [z0, z1] = [Math.min(z0, p.z - v.width / 2), Math.max(z1, p.z + v.width / 2)];
        if (z0 > z1) continue;
        addCell(`highway-ramps-${x0}`, x0, x1, z0, z1, [
          [here.flatMap((r) => r.road), rampRoad, 'road', true],
          [here.flatMap((r) => r.structure), structure, 'structure', true],
        ]);
      }
    }

    // The far proxy: one mesh, squeezed past the far plane, cut out where the near cells draw.
    const proxy = mergeGeometries([...proxyParts(), ...ramps.flatMap(rampProxyParts)]);
    this.geometries.push(proxy);
    this.proxyTriangles = proxy.index!.count / 3;
    const far = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    squeezePastFar(far);
    // The skyline's aerial perspective (skyline.ts), from the true distance, so it melts into the haze with the far shore.
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const amount = float(0.04).add(smoothstep(float(AERIAL_NEAR), float(AERIAL_FAR), trueDist).mul(AERIAL_MAX));
    far.colorNode = mix(color(0xbdb9b0), this.haze, amount);
    far.emissiveNode = this.haze.mul(amount).mul(0.35);
    // Inside the near range the cells draw: there the proxy is cut away (by plan distance from the camera). Measured on
    // the vertex's own place, not the squeezed one (positionWorld), which past the far plane is always nearer than the cut.
    const plan = positionGeometry.xz.sub(cameraPosition.xz).length();
    far.alphaTest = 0.5;
    far.opacityNode = select(plan.lessThan(this.nearCut), float(0), float(1));
    far.name = 'highway-far';
    this.materials.push(far);
    const proxyMesh = new THREE.Mesh(proxy, far);
    proxyMesh.name = 'highway-far';
    proxyMesh.frustumCulled = false;
    this.far.name = 'highway-far-layers';
    this.far.add(proxyMesh);
    this.group.add(this.far);
    this.addNight();
  }

  /** The night's meshes, hidden by day (no draws): lamp lenses, the pools under them, and the aviation lights. */
  private addNight(): void {
    const spots = lampSpots();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const slope = (x: number) => Math.atan2(HIGHWAY_PROFILE(x + 1) - HIGHWAY_PROFILE(x - 1), 2);

    // A lens facing down under each head: warm white, bright enough to read as lit.
    const lensGeom = new THREE.PlaneGeometry(0.36, 0.8).rotateX(Math.PI / 2);
    const lensMat = new THREE.MeshBasicNodeMaterial();
    lensMat.colorNode = vec3(1, 0.9, 0.72).mul(this.lampGlow);
    lensMat.name = 'highway-lamp-lens';
    const ramp = this.rampLampSpots;
    const lenses = new THREE.InstancedMesh(lensGeom, lensMat, spots.length + ramp.length);
    // Pools on the road below each head, tilted to the grade.
    const poolGeom = new THREE.PlaneGeometry(POOL_SIZE, POOL_SIZE).rotateX(-Math.PI / 2);
    const poolMat = litPoolMaterial({ name: 'highway-light-pools', stretch: 1.7 });
    this.poolMaterial = poolMat;
    const pools = new THREE.InstancedMesh(poolGeom, poolMat, spots.length + ramp.length);
    let i = 0;
    for (const { x, head, pool } of spots) {
      const h = HIGHWAY_PROFILE(x);
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), slope(x));
      lenses.setMatrixAt(i, m.compose(new THREE.Vector3(x, h + LAMP_HEIGHT + 0.11, head), q, one));
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(x, h + 0.04, pool), q, one));
      i++;
    }
    // The ramps' lamps: the lens turned along the road under it, the pool tilted to the ramp's grade there.
    for (const l of ramp) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-l.dz, l.dx));
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan(l.grade)));
      lenses.setMatrixAt(i, m.compose(new THREE.Vector3(l.head.x, l.head.y + 0.11, l.head.z), q, one));
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(l.road.x, l.road.y + 0.04, l.road.z), q, new THREE.Vector3(0.75, 1, 0.75)));
      i++;
    }
    for (const mesh of [lenses, pools]) {
      mesh.computeBoundingSphere();
      mesh.receiveShadow = false;
      mesh.castShadow = false;
    }
    lenses.name = 'highway-lamp-lenses';
    pools.name = 'highway-light-pools';
    this.geometries.push(lensGeom, poolGeom);
    this.materials.push(lensMat, poolMat);

    // Aviation lights: seen from across the bay, so squeezed past the far plane like the proxy, and grown with distance
    // to stay a few pixels. Steady-burning red (FAA L-810 style) on the legs, the tops flashing 0.5 s in every 2 s; the
    // lamp heads and the channel lights (deckLightParts) ride along in the same mesh.
    const avGeom = mergeGeometries([...aviationLightParts(), ...deckLightParts()]);
    const centre = attribute('centre', 'vec3');
    const dist = centre.sub(cameraPosition).length();
    // Grown from 200 m out (at 400 m they were 3 px and lost against the night sky from the shore and the islands).
    const grown = centre.add(positionGeometry.sub(centre).mul(dist.div(200).max(1)));
    const avMat = new THREE.MeshBasicNodeMaterial();
    squeezePastFar(avMat, grown);
    const top = centre.y.greaterThan(PYLON_TOP);
    const on = select(top, select(fract(time.mul(0.5)).lessThan(0.25), float(1), float(0.04)), float(1));
    // Deep red, and not so bright that the red channel's clip (or the tone map) whitens it to pink.
    avMat.colorNode = attribute('tint', 'vec3').mul(this.lampGlow).mul(0.55).mul(on);
    avMat.name = 'highway-aviation-lights';
    const aviation = new THREE.Mesh(avGeom, avMat);
    aviation.name = 'highway-aviation-lights';
    aviation.frustumCulled = false;
    this.geometries.push(avGeom);
    this.materials.push(avMat);

    for (const o of [lenses, pools, aviation]) {
      o.visible = false;
      this.night.push(o);
      (o === aviation ? this.far : this.group).add(o);
    }
  }

  /** Once a frame: near cells on within range of the camera, the proxy cut back to match. */
  update(cameraX: number, cameraZ: number): void {
    if (this.warm > 0) {
      this.warm--;
      for (const c of this.cells) c.group.visible = true;
      this.nearCut.value = 1e9;
      return;
    }
    let cut = Infinity;
    for (const c of this.cells) {
      const dx = cameraX < c.x0 ? c.x0 - cameraX : cameraX > c.x1 ? cameraX - c.x1 : 0;
      const dz = cameraZ < c.z0 ? c.z0 - cameraZ : cameraZ > c.z1 ? cameraZ - c.z1 : 0;
      const d = Math.hypot(dx, dz);
      c.group.visible = d < this.near;
      // The proxy may draw only past every visible cell's far end: cut it at the nearest invisible cell.
      if (!c.group.visible) cut = Math.min(cut, d);
    }
    this.nearCut.value = Number.isFinite(cut) ? Math.max(0, cut - 1) : 1e9;
  }

  /** The haze follows the skyline's from day to night; after dusk the lamps, pools, signs and aviation lights come on. */
  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
    this.lampGlow.value = night * 6;
    this.signGlow.value = night * 0.35;
    if (this.poolMaterial) this.poolMaterial.opacity = night * 0.42;
    for (const o of this.night) o.visible = night > 0.05;
  }

  /** Near cells drawn now (tests and the perf report). */
  visibleCells(): number {
    return this.cells.filter((c) => c.group.visible).length;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
