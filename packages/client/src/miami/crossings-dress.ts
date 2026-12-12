import * as THREE from 'three/webgpu';
import { hasBarrier, onLandOrWall, seabedY, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, type Land } from '@game/shared';
import { crossingBoxes, measuredY, ON_STREET, type MiamiCrossing } from '@game/shared/miami-crossings-code';
import { boxPart, chamferPlan, column, place, prism, rectPlan, roundPlan, slice, stationAt, strut, tint, yawOf, type Part, type Station } from './crossings-geometry';

/**
 * The crossings' dressing (docs/MIAMI-ISLAND.md, MI4), on top of the swept roads and decks of crossings-view.ts: lane
 * paint, cobra-head street lamps on the causeways and highways, the drawbridges' leaves and tender houses, and the
 * piers drawn as Florida bridges have them (segmental bridges' twin columns under a hammerhead cap, beam bridges' pile
 * bents). All of it is led by the data: lanes, widths, draws and piers come from the crossing, its sections and boxes.
 */

/** Where a crossing's parts go: the square's merged meshes, one per material. */
export interface Buckets {
  road: Part[];
  /** The concrete with vertex tints: decks, barriers, caps, lamp steel, the tender houses. */
  concrete: Part[];
  /** Concrete standing in the water (marine growth at its foot), tinted. */
  wet: Part[];
  grass: Part[];
  /** Road paint and the drawbridges' steel grid decks (tinted, drawn just over the road). */
  paint: Part[];
}

/** Tones (they multiply the kit's light concrete texture): weathered warm concrete, galvanised and painted steel, stucco. */
export const TONE = {
  deck: 0xbab3a6,
  barrier: 0xc9c2b4,
  soffit: 0x8c867c,
  pier: 0xaea798,
  cap: 0xb5aea0,
  wall: 0xc2bbad,
  galvanised: 0xa4a9ad,
  lampHead: 0x3c3f43,
  leaf: 0x6a6862,
  stucco: 0xe8e0cc,
  roof: 0x8a8780,
  glass: 0x27313a,
  riprap: 0x9a9488,
} as const;

/** Paint and steel deck colours (the paint material is plain white: these are its colours). */
const PAINT = { white: 0xeeeee8, yellow: 0xe8b02a, grid: 0x3e4245, gridPlate: 0x7c8186, joint: 0x141516 } as const;

/** Paint stands this far over the road (m); the grid deck a little less. */
const PAINT_LIFT = 0.025;
const GRID_LIFT = 0.015;
/** Florida's long lines: 6 in (0.15 m) wide; lane lines 10 ft dashes with 30 ft gaps (3 m and 9 m). */
const LINE = 0.15;
const DASH = 3;
const DASH_CYCLE = 12;
/** Edge lines stand this far in from the barrier's foot (m). */
const EDGE_IN = 0.35;
/** A road on land ON_STREET (shared, with its colliders) or more over the street is on its embankment: painted, walled. */
export { ON_STREET };

/** The section kind at distance s along. */
export function kindAt(m: MiamiCrossing, s: number): 'bridge' | 'fill' | 'land' {
  return m.sections.find((r) => s >= r.s0 && s <= r.s1)?.kind ?? 'fill';
}

/** Whether the road at (a, b) is a structure (a bridge or fill, or land up on its embankment), not the street. */
export const raised = (m: MiamiCrossing, a: Station, b: Station): boolean => kindAt(m, (a.s + b.s) / 2) !== 'land' || Math.min(a.h, b.h) > ON_STREET;

/**
 * Whether the road at (a, b) gets lane paint: wherever it's a structure, and down on the ground between two structures
 * too (the MacArthur across Watson Island, the Venetian over its islands), so a causeway's lines run its whole way;
 * not on the stretches past its first and last structure, where it has become a city street.
 */
export function paintedSpan(m: MiamiCrossing, st: readonly Station[]): [number, number] | undefined {
  let [first, last] = [Infinity, -Infinity];
  for (let i = 0; i + 1 < st.length; i++) {
    if (!raised(m, st[i]!, st[i + 1]!)) continue;
    first = Math.min(first, st[i]!.s);
    last = Math.max(last, st[i + 1]!.s);
  }
  return first < last ? [first, last] : undefined;
}

/** Intervals [s0, s1] with the `cut` ones taken out. */
function minus(s0: number, s1: number, cut: readonly (readonly [number, number])[]): [number, number][] {
  let out: [number, number][] = [[s0, s1]];
  for (const [c0, c1] of cut) {
    out = out.flatMap(([a, b]): [number, number][] => (c1 <= a || c0 >= b ? [[a, b]] : [...(c0 > a ? [[a, c0] as [number, number]] : []), ...(c1 < b ? [[c1, b] as [number, number]] : [])]));
  }
  return out.filter(([a, b]) => b - a > 0.2);
}

/** A flat strip over the road from s0 to s1, centred u right of the centreline, `width` across, `lift` over the road. */
function band(st: readonly Station[], s0: number, s1: number, u: number, width: number, lift: number, hex: number): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  const q = slice(st, s0, s1);
  // From +u to -u, as the road is swept: faces up.
  for (const p of q) {
    for (const du of [width / 2, -width / 2]) {
      pos.push(p.x + p.rx * (u + du), p.h + lift, p.z + p.rz * (u + du));
      uv.push(p.s, du);
    }
  }
  const pos2: number[] = [];
  const uv2: number[] = [];
  for (let i = 0; i + 1 < q.length; i++) {
    for (const k of [0, 2, 1, 1, 2, 3]) {
      const j = i * 2 + k;
      pos2.push(pos[j * 3]!, pos[j * 3 + 1]!, pos[j * 3 + 2]!);
      uv2.push(uv[j * 2]!, uv[j * 2 + 1]!);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos2, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv2, 2));
  return tint(g, hex);
}

/**
 * Over this length (m) a lane is added or dropped: the lane line next to the edge tapers in from it (or out into it)
 * while the others ease to their new spacing. MUTCD's lane-drop taper L = W x S (ft, mph): 12 ft x 55 mph = 660 ft.
 */
export const LANE_TAPER = 200;
/** A lane line closer than this to an edge line isn't painted (it is merging into it). */
const MERGE_GAP = 0.6;

/**
 * A carriageway is two-way when its data says so (a low bridge's, F7 #1575: W Flagler and SW 1st Street are one-way on
 * one deck), else when it is its crossing's only one (the Venetian, NW 7th Street).
 */
export const twoWay = (m: MiamiCrossing): boolean => m.data.twoWay ?? m.crossing.carriageways.length === 1;

/**
 * Where the paint goes across the road at distance s: the edge lines (u, right of travel positive) and the dashed lane
 * lines. The edge lines stay on the pavement's edge all the way. A one-way carriageway restriped for more lanes on part
 * of it (the MacArthur's widened west bridge) splits the same width into more lanes there: through LANE_TAPER either
 * side, the lane count runs fractionally between the two, so the outermost lane line comes in from the right edge line
 * (a lane added) or goes out into it (a lane dropped) and the others ease to their new spacing; a line within MERGE_GAP
 * of an edge line isn't painted, so no dashed line ever runs beside a solid one.
 */
export function laneLines(m: MiamiCrossing, s: number): { edges: readonly number[]; dashed: readonly number[]; centre: readonly number[] } {
  const inner = m.viaduct.width / 2 - VIADUCT_BARRIER_WIDTH;
  const e = inner - EDGE_IN;
  if (twoWay(m)) {
    const lanes = Math.max(1, m.data.lanes);
    const laneW = (2 * inner) / lanes;
    const dashed: number[] = [];
    for (let k = 1; k < Math.floor(lanes / 2); k++) dashed.push(k * laneW, -k * laneW);
    return { edges: [e, -e], dashed, centre: [0.15, -0.15] };
  }
  let n = Math.max(1, m.data.lanes);
  for (const [a, b, k] of m.data.laneRuns ?? []) {
    const t = Math.min(1, Math.max(0, Math.min(s - (a - LANE_TAPER), b + LANE_TAPER - s) / LANE_TAPER));
    // Eased, so the lines leave and join their straight runs without a kink.
    n = Math.max(n, n + (k - n) * t * t * (3 - 2 * t));
  }
  const laneW = (2 * inner) / n;
  const dashed: number[] = [];
  for (let k = 1; k < Math.ceil(n); k++) {
    const u = -inner + k * laneW;
    if (u < e - MERGE_GAP && u > -e + MERGE_GAP) dashed.push(u);
  }
  return { edges: [e, -e], dashed, centre: [] };
}

/**
 * Lane paint: a solid edge line inside each barrier (white on the right, yellow on a one-way carriageway's left, as in
 * Florida), dashed white lane lines between lanes (laneLines), and a double yellow centre line on a two-way crossing.
 * Along `stretches` (paintedSpan: not where the road has become a city street), and not over a drawbridge's steel leaves.
 */
export function markings(m: MiamiCrossing, st: readonly Station[], stretches: readonly Station[][], leaves: readonly (readonly [number, number])[], out: (run: Station[], parts: Part[]) => void): void {
  const both = twoWay(m);
  const at0 = laneLines(m, 0);
  const solid = [
    { u: at0.edges[0]!, hex: PAINT.white },
    { u: at0.edges[1]!, hex: both ? PAINT.white : PAINT.yellow },
    ...at0.centre.map((u) => ({ u, hex: PAINT.yellow })),
  ];
  for (const run of stretches) {
    const parts: Part[] = [];
    for (const [s0, s1] of minus(run[0]!.s, run[run.length - 1]!.s, leaves)) {
      for (const l of solid) parts.push(band(st, s0, s1, l.u, LINE, PAINT_LIFT, l.hex));
      // Dashes keep their phase along the whole line, so they run on across a change of section; each sits at its
      // line's offset at its middle (dashes are 3 m: a taper moves a line 2 cm along one).
      for (let d = Math.floor(s0 / DASH_CYCLE) * DASH_CYCLE; d < s1; d += DASH_CYCLE) {
        const [a, b] = [Math.max(d, s0), Math.min(d + DASH, s1)];
        if (b - a <= 0.3) continue;
        for (const u of laneLines(m, (a + b) / 2).dashed) parts.push(band(st, a, b, u, LINE * 0.8, PAINT_LIFT, PAINT.white));
      }
    }
    if (parts.length) out(run, parts);
  }
}

/** Crossings with street lamps (the causeways and highways; the old Venetian and the river bridges have their own). */
const LIT = new Set(['macarthur', 'rickenbacker-stub', 'port-blvd', 'i-395', 'i-95']);
/** Lamp spacing along the road (m), the head's height over the road and the arm's reach in over it. */
const LAMP_EVERY = 55;
export const LAMP_HEIGHT = 12;
const LAMP_REACH = 3.2;

/** The side away from a twin carriageway (the outer side, where the lamps and the tender house stand); right if none near. */
export function outerSide(q: Station, siblings: readonly (readonly Station[])[]): -1 | 1 {
  let best = 80 * 80;
  let side: -1 | 1 = 1;
  for (const st of siblings) {
    for (const p of st) {
      const [dx, dz] = [p.x - q.x, p.z - q.z];
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        side = dx * q.rx + dz * q.rz > 0 ? -1 : 1;
      }
    }
  }
  return side;
}

/**
 * Cobra-head lamps: a galvanised pole on the outer barrier every LAMP_EVERY metres, its arm reaching in over the road
 * and a dark head at its end (Low: pole, arm and head; Medium and High add the base plate and the pole's slimmer top).
 * For the night, each head's lens (facing down) goes to `night.lens` and the pool it throws on the road to `night.pools`.
 */
export function lamps(
  m: MiamiCrossing,
  st: readonly Station[],
  siblings: readonly (readonly Station[])[],
  fine: boolean,
  out: (x: number, z: number, parts: Part[]) => void,
  night: { lens: Part[]; pools: Part[] },
): void {
  if (!LIT.has(m.crossing.id)) return;
  const v = m.viaduct;
  const w = v.width / 2;
  const length = v.s[v.s.length - 1]!;
  const detailed = fine && m.crossing.detail !== 'low';
  for (let s = LAMP_EVERY / 2; s < length - 10; s += LAMP_EVERY) {
    const q = stationAt(st, s);
    const ahead = stationAt(st, s + 1);
    if (!raised(m, q, ahead)) continue;
    const side = outerSide(q, siblings);
    if (!hasBarrier(v, side, s)) continue;
    const yaw = yawOf(q);
    const u = side * (w - VIADUCT_BARRIER_WIDTH / 2);
    const [x, z] = [q.x + q.rx * u, q.z + q.rz * u];
    const base = q.h + VIADUCT_BARRIER;
    const top = q.h + LAMP_HEIGHT;
    const hu = u - side * LAMP_REACH;
    const head = new THREE.Vector3(q.x + q.rx * hu, top + 0.3, q.z + q.rz * hu);
    const parts: Part[] = [];
    // Open-ended square sections (their ends are never seen): a pole is 8 triangles.
    if (detailed) {
      parts.push(tint(place(column(rectPlan(0.5, 0.5), base, base + 0.08, true), x, 0, z, yaw), TONE.galvanised));
      parts.push(tint(place(column(rectPlan(0.26, 0.26), base, base + 6), x, 0, z, yaw), TONE.galvanised));
      parts.push(tint(place(column(rectPlan(0.18, 0.18), base + 6, top + 0.1), x, 0, z, yaw), TONE.galvanised));
      // The arm: a short rise off the pole, then out over the road, lifting a little to the head.
      const knee = new THREE.Vector3(q.x + q.rx * (u - side * 0.9), top + 0.15, q.z + q.rz * (u - side * 0.9));
      parts.push(tint(strut(new THREE.Vector3(x, top - 0.35, z), knee, 0.1, 0.1), TONE.galvanised));
      parts.push(tint(strut(knee, head, 0.09, 0.09), TONE.galvanised));
    } else {
      parts.push(tint(place(column(rectPlan(0.22, 0.22), base, top + 0.1), x, 0, z, yaw), TONE.galvanised));
      parts.push(tint(strut(new THREE.Vector3(x, top - 0.1, z), head, 0.1, 0.1), TONE.galvanised));
    }
    // The head: long across the road (along the arm), its lens under it.
    const hx = head.x - q.rx * side * 0.35;
    const hz = head.z - q.rz * side * 0.35;
    parts.push(tint(boxPart({ x: hx, y: head.y - 0.02, z: hz, sx: 0.4, sy: 0.18, sz: 0.85, yaw }), TONE.lampHead));
    out(x, z, parts);
    night.lens.push(lensQuad(hx, head.y - 0.12, hz, yaw));
    // The pool: over the road between the barriers only (past them it would light the air), tilted to the grade.
    const pool = new THREE.PlaneGeometry(POOL_ALONG, 2 * (w - VIADUCT_BARRIER_WIDTH)).rotateX(-Math.PI / 2).rotateZ(Math.atan(ahead.h - q.h));
    night.pools.push(place(pool.toNonIndexed(), q.x, q.h + 0.04, q.z, yaw));
    pool.dispose();
  }
}

/** A lamp's pool of light along the road (m). */
const POOL_ALONG = 26;

/** A lamp's lens: a small quad under the head, facing down. */
function lensQuad(x: number, y: number, z: number, yaw: number): Part {
  const [a, c] = [0.15, 0.36];
  const pos = [-a, 0, -c, a, 0, -c, a, 0, c, -a, 0, -c, a, 0, c, -a, 0, c];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return place(g, x, y, z, yaw);
}

/** A drawbridge's movable span: its centre, each leaf's length and how many leaves. */
export interface Draw {
  centre: number;
  leaf: number;
  leaves: 1 | 2;
}

/** The Venetian's two draws: double-leaf bascules (estimate) where its deck humps over the channels. */
const VENETIAN_LEAF = 11;
/** A Venetian bridge rising this high (NAVD88 m) is a draw: the fixed spans are about 1.8 m. */
const VENETIAN_DRAW_DECK = 3;

/** The measured crest of a stretch: the middle of where the deck is within a few cm of its highest. */
function crest(m: MiamiCrossing, s0: number, s1: number): { s: number; y: number } {
  const pts = m.data.profile.filter(([s]) => s >= s0 && s <= s1);
  if (!pts.length) return { s: (s0 + s1) / 2, y: measuredY(m.data, (s0 + s1) / 2) };
  const top = Math.max(...pts.map((p) => p[1]));
  const near = pts.filter((p) => p[1] >= top - 0.04);
  return { s: (near[0]![0] + near[near.length - 1]![0]) / 2, y: top };
}

/**
 * A carriageway's draws. The river bridges carry theirs in the data (`bascule`: the leaf, and the centre as a fraction
 * of the OSM bridge stretch it is in, which is the one where the measured deck crests). The Venetian's two are where
 * its deck humps over the channels (its data names them, not where they are).
 */
export function drawsOf(m: MiamiCrossing): Draw[] {
  const b = m.crossing.bascule;
  if (b) {
    let best: { r: readonly [number, number]; y: number } | null = null;
    for (const r of m.data.bridges) {
      const c = crest(m, r[0], r[1]);
      if (!best || c.y > best.y) best = { r, y: c.y };
    }
    if (!best) return [];
    return [{ centre: best.r[0] + b.centreFrac * (best.r[1] - best.r[0]), leaf: b.leafM, leaves: 2 }];
  }
  if (m.crossing.id === 'venetian') {
    return m.data.bridges
      .map((r) => crest(m, r[0], r[1]))
      .filter((c) => c.y > VENETIAN_DRAW_DECK)
      .map((c) => ({ centre: c.s, leaf: VENETIAN_LEAF, leaves: 2 as const }));
  }
  return [];
}

/** The stretch a draw's leaves cover (s0, s1). */
export const leafSpan = (d: Draw): [number, number] => (d.leaves === 2 ? [d.centre - d.leaf, d.centre + d.leaf] : [d.centre - d.leaf / 2, d.centre + d.leaf / 2]);

/**
 * A draw's leaves: the open steel grid deck across the road (darker plates at the heels, the joint between the leaves),
 * and the leaves' steel fascia girders under the barriers. With `house`, the bridge tender's house on `houseSide`: a
 * stucco box with a band of windows under a flat roof, on a platform beside the heel, on a column from the water.
 */
export function drawParts(m: MiamiCrossing, st: readonly Station[], lands: readonly Land[], d: Draw, fine: boolean, house: -1 | 1 | 0, out: (x: number, z: number, b: keyof Buckets, parts: Part[]) => void): void {
  const v = m.viaduct;
  const w = v.width / 2;
  const inner = w - VIADUCT_BARRIER_WIDTH;
  const [s0, s1] = leafSpan(d);
  const mid = stationAt(st, d.centre);
  const paint: Part[] = [band(st, s0, s1, 0, 2 * inner, GRID_LIFT, PAINT.grid)];
  if (fine) for (const s of [s0, s1]) paint.push(band(st, s - 0.25, s + 0.25, 0, 2 * inner, GRID_LIFT + 0.004, PAINT.gridPlate));
  if (d.leaves === 2) paint.push(band(st, d.centre - 0.05, d.centre + 0.05, 0, 2 * inner, GRID_LIFT + 0.006, PAINT.joint));
  else paint.push(band(st, s1 - 0.05, s1 + 0.05, 0, 2 * inner, GRID_LIFT + 0.006, PAINT.joint));
  out(mid.x, mid.z, 'paint', paint);

  // The leaves' fascia: dark steel plate girders standing just proud of the deck's edges.
  const q = slice(st, s0, s1);
  const depth = v.depth - 0.05;
  const fascia: Part[] = [];
  for (const side of [-1, 1] as const) {
    const u = side * (w + 0.04);
    const pos: number[] = [];
    for (let i = 0; i + 1 < q.length; i++) {
      const [a, b] = [q[i]!, q[i + 1]!];
      const [ta, tb, ba, bb] = [
        [a.x + a.rx * u, a.h - 0.02, a.z + a.rz * u],
        [b.x + b.rx * u, b.h - 0.02, b.z + b.rz * u],
        [a.x + a.rx * u, a.h - depth, a.z + a.rz * u],
        [b.x + b.rx * u, b.h - depth, b.z + b.rz * u],
      ];
      // Faces out (side): right of travel winds one way, left the other.
      if (side > 0) pos.push(...ta!, ...ba!, ...tb!, ...tb!, ...ba!, ...bb!);
      else pos.push(...ta!, ...tb!, ...ba!, ...tb!, ...bb!, ...ba!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < pos.length / 3; i++) uv.set([pos[i * 3]! + pos[i * 3 + 2]!, pos[i * 3 + 1]!], i * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    fascia.push(tint(g, TONE.leaf));
  }
  out(mid.x, mid.z, 'concrete', fascia);

  if (!house) return;
  // The tender's house, beside the heel of the first leaf (its controls look along the channel).
  const heel = stationAt(st, s0 - 3.2);
  const yaw = yawOf(heel);
  const u = house * (w + 0.3 + 2.2);
  const [x, z] = [heel.x + heel.rx * u, heel.z + heel.rz * u];
  const floor = heel.h + 0.05;
  const hp: Part[] = [
    tint(boxPart({ x, y: floor - 0.3, z, sx: 5, sy: 0.6, sz: 4.8, yaw }), TONE.deck),
    tint(boxPart({ x, y: floor + 1.5, z, sx: 4.2, sy: 3, sz: 4, yaw }), TONE.stucco),
    tint(boxPart({ x, y: floor + 1.95, z, sx: 4.26, sy: 1.05, sz: 4.06, yaw }), TONE.glass),
    tint(boxPart({ x, y: floor + 3.15, z, sx: 4.8, sy: 0.3, sz: 4.6, yaw }), TONE.roof),
  ];
  if (fine) hp.push(tint(boxPart({ x, y: floor + 1.1, z: z, sx: 4.24, sy: 0.12, sz: 4.04, yaw }), TONE.stucco));
  out(x, z, 'concrete', hp);
  const bed = Math.min(bedY(lands, x, z), WATER_LEVEL - 0.5);
  if (floor - 0.6 - bed > 0.3) out(x, z, 'wet', [tint(place(column(chamferPlan(1.6, 1.6, 0.3), bed, floor - 0.6), x, 0, z, yaw), TONE.pier)]);
}

/**
 * Where something standing at (x, z) is drawn down to: the seabed over water, the street (0) on land. The view's own
 * (what it draws stops at the bed); the colliders reach CROSSING_FOOT whatever the bed (crossings.ts crossingBoxes).
 */
export function bedY(lands: readonly Land[], x: number, z: number): number {
  return onLandOrWall(lands, x, z, 0) ? 0 : seabedY(lands, x, z);
}

/** Box girders' piers: columns chamfered this much (m), and a hammerhead cap this deep at the columns, this at its tips. */
const COLUMN_CHAMFER = 0.35;
const CAP_DEPTH = 1.9;
const CAP_TIP = 0.7;
const CAP_ALONG = 2.4;
/** A segmental pier's cap needs this much clear height under the soffit (m) to be drawn. */
const CAP_MIN_CLEAR = 2.6;
/** A footing at the waterline: wider than the column by this each side (m), its top this far over the water. */
const FOOTING_OUT = 0.3;
const FOOTING_TOP = 0.4;
/** A bent's piles: radius (m) and their offset from the collider column's centre, across. */
const PILE_R = 0.34;
const PILE_OFF = 0.52;

/**
 * The piers, drawn on the colliders' columns (crossingBoxes, so each stays inside or within a few tenths of its box):
 * under box girders, chamfered columns on a waterline footing, a hammerhead cap under the soffit rounding up to its
 * tips (an arch between twin columns); under beam decks, a bent of round piles in pairs with a cap beam.
 */
export function pierParts(m: MiamiCrossing, st: readonly Station[], lands: readonly Land[], fine: boolean, out: (x: number, z: number, b: keyof Buckets, parts: Part[]) => void): void {
  const v = m.viaduct;
  const box = m.span.girder === 'box';
  for (const b of crossingBoxes(m)) {
    if (b.kind !== 'pier') continue;
    // Drawn from the bed (the collider goes on down to CROSSING_FOOT).
    const [y0, y1] = [Math.max(b.y - b.sy / 2, Math.min(bedY(lands, b.x, b.z), WATER_LEVEL - 0.5)), b.y + b.sy / 2];
    if (y1 - y0 < 0.5) continue;
    const parts: Part[] = [];
    if (box) {
      parts.push(tint(place(column(fine ? chamferPlan(b.sx, b.sz, COLUMN_CHAMFER) : rectPlan(b.sx, b.sz), y0, y1), b.x, 0, b.z, b.yaw), TONE.pier));
      if (fine && WATER_LEVEL + FOOTING_TOP - y0 > 0.3) {
        parts.push(tint(place(column(rectPlan(b.sx + 2 * FOOTING_OUT, b.sz + 2 * FOOTING_OUT), y0, WATER_LEVEL + FOOTING_TOP, true), b.x, 0, b.z, b.yaw), TONE.pier));
      }
    } else {
      // Two piles side by side in the column's footprint.
      const [rx, rz] = [-Math.sin(b.yaw), Math.cos(b.yaw)];
      for (const o of [-PILE_OFF, PILE_OFF]) parts.push(tint(place(column(roundPlan(PILE_R, fine ? 8 : 6), y0, y1), b.x + rx * o, 0, b.z + rz * o, b.yaw), TONE.pier));
    }
    out(b.x, b.z, 'wet', parts);
  }

  // The caps, at each pier station under the soffit.
  const w = v.width / 2;
  const cols = crossingBoxes(m).filter((b) => b.kind === 'pier');
  for (const s of m.piers) {
    const q = stationAt(st, s);
    const soffit = q.h - v.depth;
    const yaw = yawOf(q);
    if (box) {
      if (soffit - WATER_LEVEL < CAP_MIN_CLEAR) continue;
      // Columns at this pier: their offsets across (from the colliders near this station).
      const offs = cols.filter((c) => Math.hypot(c.x - q.x, c.z - q.z) < w + 2).map((c) => (c.x - q.x) * q.rx + (c.z - q.z) * q.rz);
      if (!offs.length) continue;
      const half = Math.max(w - 2.0, Math.max(...offs.map(Math.abs)) + 0.9 + 0.3);
      const outer = Math.max(...offs.map(Math.abs)) + 0.9;
      const inner = offs.length > 1 ? Math.min(...offs.map(Math.abs)) - 0.9 : 0;
      const n = fine ? 3 : 1;
      const under: [number, number][] = [];
      // Underside from the right tip to the left: a quarter-round from the tip down to the column's outer face...
      const depthAt = (z: number): number => {
        const a = Math.abs(z);
        if (a >= outer) {
          const t = Math.min(1, (a - outer) / Math.max(0.01, half - outer));
          return CAP_TIP + (CAP_DEPTH - CAP_TIP) * Math.sqrt(Math.max(0, 1 - t * t));
        }
        if (a <= inner && inner > 0.5) return CAP_DEPTH - 0.45 * (1 - (a / inner) ** 2);
        return CAP_DEPTH;
      };
      const zs = new Set<number>([half, outer, -outer, -half, 0]);
      for (let k = 1; k < n; k++) for (const sgn of [-1, 1]) zs.add(sgn * (outer + ((half - outer) * k) / n));
      if (inner > 0.5 && fine) for (const t of [0.5, 1]) for (const sgn of [-1, 1]) zs.add(sgn * inner * t);
      for (const z of [...zs].sort((a, b) => b - a)) under.push([z, -depthAt(z)]);
      const profile: [number, number][] = [[-half, 0], [half, 0], ...under];
      out(q.x, q.z, 'concrete', [tint(place(prism(profile, -CAP_ALONG / 2, CAP_ALONG / 2), q.x, soffit, q.z, yaw), TONE.cap)]);
    } else {
      if (soffit - WATER_LEVEL < 1.2) continue;
      out(q.x, q.z, 'concrete', [tint(boxPart({ x: q.x, y: soffit - 0.45, z: q.z, sx: 1.0, sy: 0.9, sz: Math.max(3, v.width - 1.2), yaw }), TONE.cap)]);
    }
  }
}
