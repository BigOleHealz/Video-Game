import { buildViaduct, VIADUCT_STEP, type BarrierGap, type Viaduct } from '../../viaduct';
import { FLOOR_DEPTH, WATER_LEVEL } from '../../water';
import { navd88ToGameY } from './frame';

/**
 * Miami's crossings (docs/MIAMI-ISLAND.md MI4, docs/miami/ARCHITECTURE.md §5): the MacArthur and Venetian causeways, the
 * river and Brickell Key bridges, Port Boulevard, the Rickenbacker as far as the Miami sea's wall, and I-395 and I-95
 * as scenery. They are DATA: assets/miami/crossings.json, written by tools/miami/py/crossings.py from OSM centrelines
 * and NOAA LiDAR deck heights (with the research packets' deck samples re-stationed onto them as test controls), and
 * baked against the shipped coast by crossings_bake.py: each stretch's kind (bridge, fill, land) and where the road
 * comes down to the street are in the data, so nothing here tests a land outline. Server and client read the same
 * numbers and build the same decks whatever order their lazy loads finish in (ARCHITECTURE.md §7 invariant 4).
 *
 * The game reads the runtime copy (crossings-data.ts, `@game/shared/miami-crossings`), imported only by the server's
 * Miami zone and the client's lazy Miami chunks. Everything worked out of it is cached once a process (WeakMaps on the
 * data), shared by every room; only Rapier's colliders are per room (Physics.openZone).
 */

// ---------------------------------------------------------------------------------------------------------------
// The data's schema (assets/miami/crossings.json; the runtime copy drops controls, osmWays, widthSource, deckOffsetM)

/** Where a profile height came from: LiDAR bridge deck (class 17), LiDAR ground (class 2), interpolated, an estimated deck the 2021 LiDAR lacks (I-395 was being rebuilt), the approaches CSV. */
export type ProfileSource = 'D' | 'G' | 'I' | 'E' | 'A';

/** A stretch of a carriageway: on piers, on fill over water, or on land (baked: crossings_bake.py). */
export type SectionKind = 'bridge' | 'fill' | 'land';

export interface CarriagewayData {
  id: string;
  name: string;
  lanes: number;
  /** Baked from the manifest: stretches [s0, s1, lanes] that carry more lanes than `lanes` (the same deck, restriped). */
  laneRuns?: readonly (readonly [number, number, number])[];
  /** Road width between the barriers' outer faces (m). */
  widthM: number;
  widthSource?: string;
  /** Whether each end runs on into a street ('open') or stops at the area's edge or a blocked island ('closed'). */
  ends: readonly ['open' | 'closed', 'open' | 'closed'];
  osmWays?: readonly string[];
  /** The centreline in the direction of travel, world (x, z). */
  points: readonly (readonly [number, number])[];
  /** Stretches marked as bridges in OSM, metres along `points`. */
  bridges: readonly (readonly [number, number])[];
  /** Road height every ~10 m: [metres along, NAVD88 m, source]. */
  profile: readonly (readonly [number, number, ProfileSource])[];
  /** Independent LiDAR deck samples on this line: [metres along, NAVD88 m]. The decks are held within 0.3 m of them. */
  controls?: readonly (readonly [number, number])[];
  /** The measured deck's centre right of the OSM line (m), for the record. */
  deckOffsetM?: number;
  /** Baked: its stretches, [s0, s1, kind], end to end. */
  sections: readonly (readonly [number, number, SectionKind])[];
  /** Baked: where the road isn't its measured height (down on a street, easing up from the shore), runs of [s, game y]. */
  road: readonly (readonly (readonly [number, number])[])[];
  /**
   * Baked: how far the road stands right of `points` (m, left if negative), [s, m] interpolated, 0 past either end:
   * where a twin carriageway runs closer than their half widths, each moves half the shortfall apart so the two decks
   * meet barrier to barrier on their divider. Distances along stay those of `points`.
   */
  shift?: readonly (readonly [number, number])[];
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
  meta?: Record<string, unknown>;
  crossings: readonly CrossingData[];
}

/** The runtime module's shape (crossings-data.ts): the JSON as a string, parsed once a process. */
export interface CrossingsModule {
  readonly json: string;
}

const DECODED = new WeakMap<CrossingsModule, CrossingsData>();

/** The crossings' data, parsed once a process (every room and the client's view and prediction share it). */
export function decodeCrossings(m: CrossingsModule): CrossingsData {
  let d = DECODED.get(m);
  if (!d) DECODED.set(m, (d = JSON.parse(m.json) as CrossingsData));
  return d;
}

// ---------------------------------------------------------------------------------------------------------------
// Into the game

export interface CrossingSection {
  s0: number;
  s1: number;
  kind: SectionKind;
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
/** Bridge decks at most this high over the water (m) have no room under them for a pier to show: still piers, fewer. */
export const LOW_DECK = 2.5;
/** How far down the piers and the fill's colliders reach (m): the seawalls' foot, under any bed near a crossing. */
export const CROSSING_FOOT = WATER_LEVEL - FLOOR_DEPTH - 0.5;
/** Barriers are left off where the road is within this of the street (m): side streets meet it there. */
const STREET_GAP = 0.03 + 0.5;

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

/** The baked distances are to the centimetre: a station within this of a run's end is in it. */
const BAKED_S = 0.01;

/** The road's height (game y) at distance s: the baked run there (down on a street), else the measured profile. */
export function roadY(c: CarriagewayData, s: number): number {
  for (const run of c.road) if (s >= run[0]![0] - BAKED_S && s <= run[run.length - 1]![0] + BAKED_S) return interp(run as readonly (readonly number[])[], s);
  return measuredY(c, s);
}

/** The kind of stretch at distance s along (its baked sections; past the ends, the end's). */
export function sectionAt(c: CarriagewayData, s: number): SectionKind {
  for (const [a, b, k] of c.sections) if (s >= a - BAKED_S && s <= b + BAKED_S) return k;
  return s <= 0 ? c.sections[0]![2] : c.sections[c.sections.length - 1]![2];
}

/** The OSM line resampled every VIADUCT_STEP metres or less, keeping each vertex, with its distance along (as crossings_bake.py does). */
/**
 * The road's centreline: `points` resampled, each station moved `shift` right of it (the normal from its neighbours,
 * as crossings_bake.py moves it), keeping its distance along `points`.
 */
export function carriagewayPath(c: CarriagewayData): { x: number; z: number; s: number }[] {
  const path = resample(c.points);
  const shift = c.shift;
  if (!shift?.length) return path;
  const n = path.length;
  return path.map((p, i) => {
    const d = p.s < shift[0]![0] || p.s > shift[shift.length - 1]![0] ? 0 : interp(shift as readonly (readonly number[])[], p.s);
    if (d === 0) return p;
    const [a, b] = [path[Math.max(0, i - 1)]!, path[Math.min(n - 1, i + 1)]!];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x - ((b.z - a.z) / len) * d, z: p.z + ((b.x - a.x) / len) * d, s: p.s };
  });
}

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

/** Barrier gaps: none on bridges and fill; both sides open where the road is down on a street (side streets meet it). */
function barrierGaps(c: CarriagewayData, path: readonly { s: number; h: number }[]): BarrierGap[] {
  const gaps: BarrierGap[] = [];
  let open: number | null = null;
  for (const p of path) {
    const low = sectionAt(c, p.s) === 'land' && p.h <= STREET_GAP;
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

/** Lanes a carriageway carries at s (its own count, or a lane run's there). */
export function lanesAt(c: CarriagewayData, s: number): number {
  for (const [a, b, n] of c.laneRuns ?? []) if (s >= a && s <= b) return n;
  return c.lanes;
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

const CROSSINGS = new WeakMap<CrossingsData, readonly MiamiCrossing[]>();

/**
 * Every carriageway of the data as a crossing: its viaduct, sections and piers. Worked out once a process for the data
 * (a pure function of it, no lands): every room's zone, the client's prediction world and its view share the objects.
 */
export function miamiCrossings(data: CrossingsData): readonly MiamiCrossing[] {
  let out = CROSSINGS.get(data);
  if (out) return out;
  const made: MiamiCrossing[] = [];
  for (const crossing of data.crossings) {
    const span = spanOf(crossing);
    for (const c of crossing.carriageways) {
      const path = carriagewayPath(c);
      const sections = c.sections.map(([s0, s1, kind]) => ({ s0, s1, kind }));
      const gaps = barrierGaps(
        c,
        path.map((p) => ({ s: p.s, h: roadY(c, p.s) })),
      );
      const viaduct = buildViaduct({ id: `miami:${c.id}`, path, along: path.map((p) => p.s), height: (s) => roadY(c, s), width: c.widthM, depth: GIRDER_DEPTH[span.girder], gaps });
      made.push({ crossing, data: c, viaduct, sections, piers: piersOf(sections, span.spanM), span });
    }
  }
  CROSSINGS.set(data, (out = made));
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

/** Pier column sizes (m) along and across the road, per column; columns per pier from the deck's width. */
export const PIER = { along: 1.6, across: 1.8, gap: 7 } as const;

/** Columns across a deck of width w (m): one per ~PIER.gap metres, at least one. */
export const pierColumns = (w: number): number => Math.max(1, Math.round((w - 2) / PIER.gap));

/** The road's centreline at distance s along a viaduct: position, height and plan direction. */
export function crossingPose(v: Viaduct, s: number): { x: number; z: number; h: number; dx: number; dz: number } {
  let lo = 0;
  let hi = v.points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (v.s[mid]! <= s) lo = mid;
    else hi = mid;
  }
  const [a, b] = [v.points[lo]!, v.points[lo + 1]!];
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const t = Math.max(0, Math.min(1, (s - v.s[lo]!) / len));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

const BOXES = new WeakMap<MiamiCrossing, readonly CrossingBox[]>();

/**
 * The boxes that stand under and at the ends of a crossing (colliders, and what the view draws as solid): each pier's
 * columns from CROSSING_FOOT to the soffit, the fill under fill sections from CROSSING_FOOT to the road's underside (a
 * box per ~40 m, the road's width), and a wall across each closed end. From the data alone (no bed or land test: the
 * colliders reach below any bed instead, where nobody meets them), so server and client make the same ones; the view
 * stops what it draws at the bed. Cached per crossing.
 */
export function crossingBoxes(m: MiamiCrossing): readonly CrossingBox[] {
  const known = BOXES.get(m);
  if (known) return known;
  const v = m.viaduct;
  const out: CrossingBox[] = [];
  for (const s of m.piers) {
    const p = crossingPose(v, s);
    const soffit = p.h - v.depth;
    const n = pierColumns(v.width);
    if (soffit - CROSSING_FOOT < 0.5) continue;
    for (let k = 0; k < n; k++) {
      const off = n === 1 ? 0 : -((n - 1) * PIER.gap) / 2 + k * PIER.gap;
      const [x, z] = [p.x - p.dz * off, p.z + p.dx * off];
      out.push({ kind: 'pier', x, y: (soffit + CROSSING_FOOT) / 2, z, sx: PIER.along, sy: soffit - CROSSING_FOOT, sz: PIER.across, yaw: Math.atan2(p.dz, p.dx) });
    }
  }
  // Fill: one box per ~40 m of a fill section, under the road from the foot up to the slab's underside.
  for (const r of m.sections) {
    if (r.kind !== 'fill') continue;
    const n = Math.max(1, Math.ceil((r.s1 - r.s0) / 40));
    for (let k = 0; k < n; k++) {
      const [s0, s1] = [r.s0 + ((r.s1 - r.s0) * k) / n, r.s0 + ((r.s1 - r.s0) * (k + 1)) / n];
      const [a, b] = [crossingPose(v, s0), crossingPose(v, s1)];
      const top = Math.min(a.h, b.h) - v.depth;
      if (top - CROSSING_FOOT < 0.3) continue;
      out.push({ kind: 'fill', x: (a.x + b.x) / 2, y: (top + CROSSING_FOOT) / 2, z: (a.z + b.z) / 2, sx: Math.hypot(b.x - a.x, b.z - a.z) + 0.4, sy: top - CROSSING_FOOT, sz: v.width, yaw: Math.atan2(b.z - a.z, b.x - a.x) });
    }
  }
  // A closed end: a wall the barrier's height across the road, standing on the deck.
  m.data.ends.forEach((e, i) => {
    if (e !== 'closed') return;
    const s = i === 0 ? 0.3 : v.s[v.s.length - 1]! - 0.3;
    const p = crossingPose(v, s);
    out.push({ kind: 'end', x: p.x, y: p.h + 0.55, z: p.z, sx: 0.5, sy: 1.1, sz: v.width, yaw: Math.atan2(p.dz, p.dx) });
  });
  BOXES.set(m, out);
  return out;
}

/** The largest gap (m) between a carriageway's measured profile and its LiDAR controls (the MI4 gate holds it within 0.3 m). */
export function controlError(c: CarriagewayData): number {
  let worst = 0;
  for (const [s, navd] of c.controls ?? []) worst = Math.max(worst, Math.abs(measuredY(c, s) - navd88ToGameY(navd)));
  return worst;
}

/**
 * The coast's seawall edges at the crossings' landings (crossings-data.ts COAST_LANDINGS, baked against the same coast):
 * per land name, edge index to mode, 0 no seawall, 2 the parapet without its rail. lands.ts provideMiamiCoast hands
 * them to the lands with their rings.
 */
export function decodeLandings(rows: readonly (readonly [string, string])[]): Map<string, ReadonlyMap<number, 0 | 2>> {
  const out = new Map<string, ReadonlyMap<number, 0 | 2>>();
  for (const [land, edges] of rows) {
    const m = new Map<number, 0 | 2>();
    for (const e of edges.split(',')) {
      const [i, mode] = e.split(':').map(Number);
      m.set(i!, mode === 2 ? 2 : 0);
    }
    out.set(land, m);
  }
  return out;
}
