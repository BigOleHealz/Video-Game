import { buildViaduct, VIADUCT_STEP, type BarrierGap, type Viaduct } from '../../viaduct';
import { onLandOrWall, seabedY, WATER_LEVEL } from '../../water';
import type { Land } from '../block';
import { navd88ToGameY } from './frame';

/**
 * Miami's crossings (docs/MIAMI-ISLAND.md, MI4): the MacArthur and Venetian causeways, the river and Brickell Key
 * bridges, Port Boulevard, the Rickenbacker as far as the Miami sea's wall, and I-395 and I-95 as scenery. They are
 * DATA: assets/miami/crossings.json, written by tools/miami/py/crossings.py from OSM centrelines and NOAA LiDAR deck
 * heights (with the research packets' deck samples re-stationed onto them as test controls). This module only reads
 * that data into viaducts (shared/viaduct.ts) and the boxes that hold them up, so a new data drop (approach profiles,
 * more crossings) changes the JSON, not the code.
 *
 * Pure, and data-free: the JSON is imported only by the server's Miami zone and the client's lazy Miami chunk, so
 * nothing of it is in the client's first download.
 */

// ---------------------------------------------------------------------------------------------------------------
// The data's schema (assets/miami/crossings.json)

/** Where a profile height came from: LiDAR bridge deck (class 17), LiDAR ground (class 2), interpolated, an estimated deck the 2021 LiDAR lacks (I-395 was being rebuilt), the approaches CSV. */
export type ProfileSource = 'D' | 'G' | 'I' | 'E' | 'A';

export interface CarriagewayData {
  id: string;
  name: string;
  lanes: number;
  /** Road width between the barriers' outer faces (m). */
  widthM: number;
  widthSource: string;
  /** Whether each end runs on into a street ('open') or stops at the area's edge or a blocked island ('closed'). */
  ends: readonly ['open' | 'closed', 'open' | 'closed'];
  osmWays: readonly string[];
  /** The centreline in the direction of travel, world (x, z). */
  points: readonly (readonly [number, number])[];
  /** Stretches marked as bridges in OSM, metres along `points`. */
  bridges: readonly (readonly [number, number])[];
  /** Road height every ~10 m: [metres along, NAVD88 m, source]. */
  profile: readonly (readonly [number, number, ProfileSource])[];
  /** Independent LiDAR deck samples on this line: [metres along, NAVD88 m]. The decks are held within 0.3 m of them. */
  controls: readonly (readonly [number, number])[];
  /** The measured deck's centre right of the OSM line (m), for the record. */
  deckOffsetM?: number;
}

export interface SpanData {
  spanM: number;
  spanSource: string;
  girder: 'box' | 'beams';
}

export interface CrossingData {
  id: string;
  name: string;
  kind: 'causeway' | 'bridge' | 'drawbridge' | 'stub' | 'scenery';
  detail: 'hero' | 'medium' | 'low';
  /** Why part of it waits for research (docs/MIAMI-ISLAND.md 8b). */
  blocked?: string;
  carriageways: readonly CarriagewayData[];
  spans?: Readonly<Record<string, SpanData>>;
  bascule?: { centreFrac: number; leafM: number; leafSource: string };
}

export interface CrossingsData {
  meta: Record<string, unknown>;
  crossings: readonly CrossingData[];
}

// ---------------------------------------------------------------------------------------------------------------
// Into the game

/** A stretch of a carriageway: on piers over water, on fill over water, or on land. */
export interface CrossingSection {
  s0: number;
  s1: number;
  kind: 'bridge' | 'fill' | 'land';
}

export interface MiamiCrossing {
  crossing: CrossingData;
  data: CarriagewayData;
  viaduct: Viaduct;
  sections: readonly CrossingSection[];
  /** Distances along at which a pier stands (bridge sections only, between their abutments). */
  piers: readonly number[];
  span: SpanData;
}

/** Structure under a box girder or beam deck (m): what passes under it clears its soffit. */
export const GIRDER_DEPTH = { box: 2.2, beams: 1.3 } as const;
/** Over land, a road within this of the ground (m) is laid on the street; higher, it stays on its embankment. */
const STREET_SNAP = 1;
/** Above this over the ground (m) the road keeps its measured height; in between it eases from the street up to it. */
const STREET_FULL = 3;
/** The road's surface over a land's (m), so the two never fight for the same pixels. */
const STREET_LIFT = 0.03;
/** A fill section shorter than this between two bridges is drawn as bridge (an abutment pair is not a causeway). */
const MIN_FILL = 30;
/** Bridge decks at most this high over the water (m) have no room under them for a pier to show: still piers, fewer. */
export const LOW_DECK = 2.5;

/** Linear interpolation in a [s, value, ...][] table sorted by s. */
function interp(table: readonly (readonly number[])[], s: number, col = 1): number {
  if (s <= table[0]![0]!) return table[0]![col]!;
  const n = table.length;
  if (s >= table[n - 1]![0]!) return table[n - 1]![col]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid]![0]! <= s) lo = mid;
    else hi = mid;
  }
  const [a, b] = [table[lo]!, table[hi]!];
  const t = (s - a[0]!) / (b[0]! - a[0]! || 1);
  return a[col]! + (b[col]! - a[col]!) * t;
}

/** The measured road height (game y) at distance s along a carriageway: the data, nothing adjusted. */
export function measuredY(c: CarriagewayData, s: number): number {
  return navd88ToGameY(interp(c.profile as readonly (readonly number[])[], s));
}

/** The OSM line resampled every VIADUCT_STEP metres or less, keeping each vertex, with its distance along. */
function resample(points: CarriagewayData['points']): { x: number; z: number; s: number }[] {
  const out = [{ x: points[0]![0], z: points[0]![1], s: 0 }];
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.ceil(len / VIADUCT_STEP));
    for (let k = 1; k <= n; k++) out.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, s: run + (len * k) / n });
    run += len;
  }
  return out;
}

/** Whether (x, z) is on any of the lands (no seawall pad). */
const onLand = (lands: readonly Land[], x: number, z: number): boolean => onLandOrWall(lands, x, z, 0);

/**
 * A carriageway's sections from its OSM bridge ranges and what's under its centreline: OSM's bridges are bridge (piers),
 * the rest is fill where it's over water and land where it's on land. Short fills between bridges join them.
 */
export function crossingSections(c: CarriagewayData, path: readonly { x: number; z: number; s: number }[], lands: readonly Land[]): CrossingSection[] {
  const inBridge = (s: number): boolean => c.bridges.some(([a, b]) => s >= a && s <= b);
  const raw: CrossingSection[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i]!, path[i + 1]!];
    const mid = (p.s + q.s) / 2;
    const kind: CrossingSection['kind'] = inBridge(mid) ? 'bridge' : onLand(lands, (p.x + q.x) / 2, (p.z + q.z) / 2) ? 'land' : 'fill';
    const last = raw[raw.length - 1];
    if (last && last.kind === kind) last.s1 = q.s;
    else raw.push({ s0: p.s, s1: q.s, kind });
  }
  // A short fill between two bridges (or a bridge and the end) is more bridge.
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i]!;
    if (r.kind === 'fill' && r.s1 - r.s0 < MIN_FILL && (raw[i - 1]?.kind === 'bridge' || raw[i + 1]?.kind === 'bridge')) r.kind = 'bridge';
  }
  const out: CrossingSection[] = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && last.kind === r.kind) last.s1 = r.s1;
    else out.push({ ...r });
  }
  return out;
}

/**
 * The road's height where it is drawn and driven: the measured profile, except on land, where a road within a metre of
 * the street is laid on it (Miami's lands are flat at y 0 until their terrain comes; the real streets are 1 to 2.5 m
 * NAVD88), easing up to the measured height where the approach climbs onto its embankment.
 */
export function roadY(c: CarriagewayData, s: number, x: number, z: number, lands: readonly Land[]): number {
  const y = measuredY(c, s);
  if (!onLand(lands, x, z)) return y;
  const ground = 0;
  const e = y - ground;
  if (e >= STREET_FULL) return y;
  if (e <= STREET_SNAP) return ground + STREET_LIFT;
  const t = (e - STREET_SNAP) / (STREET_FULL - STREET_SNAP);
  return ground + STREET_LIFT + (y - ground - STREET_LIFT) * t * t * (3 - 2 * t);
}

/** Barrier gaps: none on bridges and fill; both sides open where the road is down on a street (side streets meet it). */
function barrierGaps(sections: readonly CrossingSection[], path: readonly { x: number; z: number; s: number; h: number }[]): BarrierGap[] {
  const gaps: BarrierGap[] = [];
  let open: number | null = null;
  for (const p of path) {
    const low = sections.some((r) => r.kind === 'land' && p.s >= r.s0 && p.s <= r.s1) && p.h <= STREET_LIFT + 0.5;
    if (low && open === null) open = p.s;
    if (!low && open !== null) {
      gaps.push({ side: -1, s0: open, s1: p.s }, { side: 1, s0: open, s1: p.s });
      open = null;
    }
  }
  if (open !== null) {
    const end = path[path.length - 1]!.s + 1;
    gaps.push({ side: -1, s0: open, s1: end }, { side: 1, s0: open, s1: end });
  }
  return gaps;
}

/** The span a crossing's carriageway uses: a named one if the crossing has it for this line, else the default. */
function spanOf(crossing: CrossingData): SpanData {
  const named = crossing.spans && Object.entries(crossing.spans).find(([k]) => k !== 'default');
  return (named?.[1] ?? crossing.spans?.['default']) ?? { spanM: 30, spanSource: 'estimate', girder: 'beams' };
}

/** Pier stations along a bridge section: evenly spaced at about the span, none at the abutments themselves. */
function piersOf(sections: readonly CrossingSection[], spanM: number): number[] {
  const out: number[] = [];
  for (const r of sections) {
    if (r.kind !== 'bridge') continue;
    const len = r.s1 - r.s0;
    const n = Math.max(1, Math.round(len / spanM));
    for (let k = 1; k < n; k++) out.push(r.s0 + (len * k) / n);
  }
  return out;
}

/** Every carriageway of the data as a crossing: its viaduct, sections and piers, laid over `lands` (the layout's). */
export function miamiCrossings(data: CrossingsData, lands: readonly Land[]): MiamiCrossing[] {
  const out: MiamiCrossing[] = [];
  for (const crossing of data.crossings) {
    const span = spanOf(crossing);
    for (const c of crossing.carriageways) {
      const path = resample(c.points);
      const sections = crossingSections(c, path, lands);
      const withH = path.map((p) => ({ ...p, h: roadY(c, p.s, p.x, p.z, lands) }));
      const gaps = barrierGaps(sections, withH);
      const viaduct = buildViaduct({
        id: `miami:${c.id}`,
        path,
        height: (s, x, z) => roadY(c, s, x, z, lands),
        width: c.widthM,
        depth: GIRDER_DEPTH[span.girder],
        gaps,
      });
      out.push({ crossing, data: c, viaduct, sections, piers: piersOf(sections, span.spanM), span });
    }
  }
  return out;
}

/** A static box: centre, full sizes (x along the road, y up, z across) and the plan heading of its x axis. */
export interface CrossingBox {
  kind: 'pier' | 'fill' | 'end';
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  /** Heading of +x: atan2(dz, dx) in plan. */
  yaw: number;
}

/** Where the bed is under (x, z): the seabed over water, the land's street level (0) on land. */
export function bedY(lands: readonly Land[], x: number, z: number): number {
  return onLand(lands, x, z) ? 0 : seabedY(lands, x, z);
}

/** Pier column sizes (m) along and across the road, per column; columns per pier from the deck's width. */
export const PIER = { along: 1.6, across: 1.8, gap: 7 } as const;

/** Columns across a deck of width w (m): one per ~PIER.gap metres, at least one. */
export const pierColumns = (w: number): number => Math.max(1, Math.round((w - 2) / PIER.gap));

/**
 * The boxes that stand under and at the ends of a crossing (colliders, and what the view draws as solid): each pier's
 * columns from the bed to the soffit, the fill under fill sections from the bed to the road's underside (a box per
 * straight-ish run, the road's width), and a wall across each closed end.
 */
export function crossingBoxes(m: MiamiCrossing, lands: readonly Land[]): CrossingBox[] {
  const v = m.viaduct;
  const out: CrossingBox[] = [];
  const pose = (s: number): { x: number; z: number; h: number; dx: number; dz: number } => {
    let i = 0;
    while (i < v.points.length - 2 && v.s[i + 1]! < s) i++;
    const [a, b] = [v.points[i]!, v.points[i + 1]!];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const t = Math.max(0, Math.min(1, (s - v.s[i]!) / len));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
  };
  for (const s of m.piers) {
    const p = pose(s);
    const soffit = p.h - v.depth;
    const n = pierColumns(v.width);
    for (let k = 0; k < n; k++) {
      const off = n === 1 ? 0 : -((n - 1) * PIER.gap) / 2 + k * PIER.gap;
      const [x, z] = [p.x - p.dz * off, p.z + p.dx * off];
      const bed = Math.min(bedY(lands, x, z), WATER_LEVEL - 0.5);
      if (soffit - bed < 0.5) continue;
      out.push({ kind: 'pier', x, y: (soffit + bed) / 2, z, sx: PIER.along, sy: soffit - bed, sz: PIER.across, yaw: Math.atan2(p.dz, p.dx) });
    }
  }
  // Fill: one box per ~40 m of a fill section, under the road from the bed up to the slab's underside.
  for (const r of m.sections) {
    if (r.kind !== 'fill') continue;
    const n = Math.max(1, Math.ceil((r.s1 - r.s0) / 40));
    for (let k = 0; k < n; k++) {
      const [s0, s1] = [r.s0 + ((r.s1 - r.s0) * k) / n, r.s0 + ((r.s1 - r.s0) * (k + 1)) / n];
      const [a, b] = [pose(s0), pose(s1)];
      const top = Math.min(a.h, b.h) - v.depth;
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const bed = seabedY(lands, mx, mz);
      if (top - bed < 0.3) continue;
      out.push({ kind: 'fill', x: mx, y: (top + bed) / 2, z: mz, sx: Math.hypot(b.x - a.x, b.z - a.z) + 0.4, sy: top - bed, sz: v.width, yaw: Math.atan2(b.z - a.z, b.x - a.x) });
    }
  }
  // A closed end: a wall the barrier's height across the road, standing on the deck.
  m.data.ends.forEach((e, i) => {
    if (e !== 'closed') return;
    const s = i === 0 ? 0.3 : v.s[v.s.length - 1]! - 0.3;
    const p = pose(s);
    out.push({ kind: 'end', x: p.x, y: p.h + 0.55, z: p.z, sx: 0.5, sy: 1.1, sz: v.width, yaw: Math.atan2(p.dz, p.dx) });
  });
  return out;
}

/** The largest gap (m) between a carriageway's built road and its LiDAR controls (the MI4 gate holds it within 0.3 m). */
export function controlError(m: MiamiCrossing): number {
  let worst = 0;
  for (const [s, navd] of m.data.controls) worst = Math.max(worst, Math.abs(measuredY(m.data, s) - navd88ToGameY(navd)));
  return worst;
}
