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
// The data's schema (assets/miami/crossings.json; the runtime copy drops controls, osmWays, widthSource, deckOffsetM, deckSamples,
// junctions)

/**
 * Where a profile height came from: LiDAR bridge deck (class 17), LiDAR ground (class 2), interpolated, an estimated
 * deck the 2021 LiDAR lacks (I-395 was being rebuilt), the approaches CSV, or a low bridge's deck the LiDAR doesn't
 * read, set flat at its approaches' height (L, an estimate: F7 #1575, docs/miami/approximations.md).
 */
export type ProfileSource = 'D' | 'G' | 'I' | 'E' | 'A' | 'L';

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
  /** A low bridge's own LiDAR readings on its bridges, [metres along, NAVD88 m] (F7 #1575; crossings.json only). */
  deckSamples?: readonly (readonly [number, number])[];
  /** Metres along at which a low bridge's road on land meets a street at grade, and comes down to it (crossings.json only). */
  junctions?: readonly number[];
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
  /**
   * Baked (F7 #1575): stretches [s0, s1] of a low bridge's road on land where a street whose junction couldn't be held
   * at street level crosses it (crossings_bake.py settle): no embankment stands there, so no wall stands across that
   * street (it meets the road as a T on its ramp).
   */
  noFill?: readonly (readonly [number, number])[];
  /** Baked (F7 #1575): stretches [s0, s1] of its bridge sections where another carriageway's road runs under it, so no pier stands there. */
  pierClear?: readonly (readonly [number, number])[];
  /** A low bridge's carriageway that carries both directions on one deck (F7 #1575); otherwise a lone one does. */
  twoWay?: boolean;
  /** Set on a low bridge's carriageway (F7 #1575): deck from the LiDAR where it reads, else flat at its approaches (L). */
  deckProfile?: 'low';
}

export interface SpanData {
  spanM: number;
  spanSource: string;
  girder: 'box' | 'beams' | 'slab';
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
  /** A low bridge (F7 #1575): its carriageways' decks from the LiDAR where it reads, else flat at the approaches (L). */
  deckProfile?: 'low';
  /** A low bridge built as one deck split at its median (F7 #1575): the bake holds its two halves level side by side. */
  oneDeck?: boolean;
  note?: string;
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

/**
 * Structure under a box girder, beam or slab deck (m): what passes under it clears its soffit. A slab is a short canal
 * bridge's precast slab units (F7 #1575: West Avenue, Alton Road, NW 11th Street; an estimate).
 */
export const GIRDER_DEPTH = { box: 2.2, beams: 1.3, slab: 0.6 } as const;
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

/**
 * The road's centreline: `points` smoothed (resample), each station moved `shift` right of it (the normal from its
 * neighbours, as crossings_bake.py moves it), keeping its distance along `points`.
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

/** A rounded corner's stations turn at most this much each (rad), so no facet shows. */
export const ARC_STEP = 0.02;
/** ...and stand at least this far apart (m) on a tight street corner. */
const ARC_MIN_CHORD = 0.25;

/**
 * The OSM line as a smooth road (crossings_bake.py resample does the same): every vertex's corner rounded off with a
 * circular arc tangent to both legs, reaching half the shorter leg each way (so neighbouring arcs meet tangent at a
 * leg's midpoint, and a curve OSM draws as short legs becomes one smooth bend), sampled every ARC_STEP of turn; the
 * straights between every VIADUCT_STEP metres or less. Each station keeps the distance along the OSM line (`s`: an
 * arc's stations share out its two tangent lengths evenly), which every baked table is keyed on.
 */
export function resample(points: CarriagewayData['points']): { x: number; z: number; s: number }[] {
  const pts: (readonly [number, number])[] = [points[0]!];
  for (const p of points) {
    const q = pts[pts.length - 1]!;
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 1e-6) pts.push(p);
  }
  const n = pts.length;
  const out = [{ x: pts[0]![0], z: pts[0]![1], s: 0 }];
  if (n < 2) return out;
  const len: number[] = [];
  const ux: number[] = [];
  const uz: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const l = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
    len.push(l);
    ux.push((pts[i + 1]![0] - pts[i]![0]) / l);
    uz.push((pts[i + 1]![1] - pts[i]![1]) / l);
  }
  // Each vertex's turn (signed, + toward +x cross +z) and tangent length.
  const turn = new Array<number>(n).fill(0);
  const tan = new Array<number>(n).fill(0);
  for (let i = 1; i + 1 < n; i++) {
    turn[i] = Math.atan2(ux[i - 1]! * uz[i]! - uz[i - 1]! * ux[i]!, ux[i - 1]! * ux[i]! + uz[i - 1]! * uz[i]!);
    if (Math.abs(turn[i]!) > 1e-4) tan[i] = Math.min(len[i - 1]!, len[i]!) / 2;
  }
  let run = 0;
  for (let i = 0; i + 1 < n; i++) {
    const [ax, az] = pts[i]!;
    // The straight: from the end of vertex i's arc to the start of vertex i+1's.
    const [t0, t1] = [tan[i]!, len[i]! - tan[i + 1]!];
    const straight = t1 - t0;
    if (straight > 1e-6) {
      const m = Math.max(1, Math.ceil(straight / VIADUCT_STEP));
      for (let k = 1; k <= m; k++) {
        const t = t0 + (straight * k) / m;
        out.push({ x: ax + ux[i]! * t, z: az + uz[i]! * t, s: run + t });
      }
    }
    run += len[i]!;
    // The arc round vertex i+1.
    const T = tan[i + 1]!;
    if (T <= 0) continue;
    const th = Math.abs(turn[i + 1]!);
    const side = Math.sign(turn[i + 1]!);
    const R = T / Math.tan(th / 2);
    const [bx, bz] = [pts[i + 1]![0] - ux[i]! * T, pts[i + 1]![1] - uz[i]! * T];
    // Toward the inside of the turn: the leg's direction turned a right angle the way the road turns.
    const [nx, nz] = [-uz[i]! * side, ux[i]! * side];
    const m = Math.max(1, Math.min(Math.ceil(th / ARC_STEP), Math.ceil((R * th) / ARC_MIN_CHORD)), Math.ceil((R * th) / VIADUCT_STEP));
    for (let k = 1; k <= m; k++) {
      const f = (th * k) / m;
      const [a, b] = [R * Math.sin(f), R * (1 - Math.cos(f))];
      out.push({ x: bx + ux[i]! * a + nx * b, z: bz + uz[i]! * a + nz * b, s: run - T + (2 * T * k) / m });
    }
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

/** How near a bridge section's ends (m) a pier moved out of a `pierClear` stretch may stand; nearer, it's left out. */
const PIER_END_ROOM = 2;

/**
 * Pier stations along a bridge section: evenly spaced at about the span, none at the abutments themselves. One that
 * falls in a `clear` stretch (another carriageway's road under the deck) moves out to its nearer end, or is left out
 * if that is no longer on the section or in the clear, or if a pier already stands there.
 */
export function piersOf(sections: readonly CrossingSection[], spanM: number, clear: CarriagewayData['pierClear'] = []): number[] {
  const out: number[] = [];
  const inClear = (s: number): readonly [number, number] | undefined => clear.find(([a, b]) => s > a && s < b);
  for (const r of sections) {
    if (r.kind !== 'bridge') continue;
    const len = r.s1 - r.s0;
    const n = Math.max(1, Math.round(len / spanM));
    for (let k = 1; k < n; k++) {
      let s = r.s0 + (len * k) / n;
      const c = inClear(s);
      if (c) {
        const ends = [c[0], c[1]].filter((e) => e > r.s0 + PIER_END_ROOM && e < r.s1 - PIER_END_ROOM && !inClear(e));
        if (!ends.length) continue;
        s = ends.reduce((m, e) => (Math.abs(e - s) < Math.abs(m - s) ? e : m));
      }
      // Two moved to one clear stretch's end (or one there already) are one pier.
      if (out.some((o) => Math.abs(o - s) < PIER.along)) continue;
      out.push(s);
    }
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
      made.push({ crossing, data: c, viaduct, sections, piers: piersOf(sections, span.spanM, c.pierClear), span });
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
  /** Rise per metre along +x (the box pitched to it, viaduct-physics runQuat); level when missing. */
  grade?: number;
  /** Fill: ends that meet the next chord's box at a bend (1 start, 2 end), as ViaductCollider.joined. */
  joined?: number;
}

/** A road on land this high over the street (m) stands on an embankment (retaining walls, colliders); lower, it is the street. */
export const ON_STREET = 0.5;

/** Whether the stretch s0..s1 of a carriageway touches one of its `noFill` stretches (no embankment there: F7 #1575). */
export const noFillAt = (c: CarriagewayData, s0: number, s1: number): boolean => (c.noFill ?? []).some(([a, b]) => s1 > a && s0 < b);
/** An embankment's colliders reach this far down (m): into the street, under its retaining walls' foot. */
const EMBANKMENT_FOOT = -0.5;
/** ...and up to this far under the road (m): the kerb's depth, clear of a car on the road. */
const EMBANKMENT_LID = 0.4;
/** A fill or embankment collider is one box along a chord of the road while the road stays this close to it (m) and it is at most CHORD_MAX long. */
const CHORD_FIT = 0.1;
const CHORD_MAX = 40;

/** Points i..j of a viaduct as chords [i0, i1]: each as long as the road stays within CHORD_FIT of it, in plan and height. */
function chords(v: Viaduct, i: number, j: number): [number, number][] {
  const out: [number, number][] = [];
  let i0 = i;
  const fits = (a: number, b: number): boolean => {
    const [p, q] = [v.points[a]!, v.points[b]!];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len > CHORD_MAX) return false;
    if (len < 1e-9) return true;
    const [dx, dz] = [(q.x - p.x) / len, (q.z - p.z) / len];
    for (let k = a + 1; k < b; k++) {
      const r = v.points[k]!;
      const along = (r.x - p.x) * dx + (r.z - p.z) * dz;
      if (Math.abs((r.x - p.x) * -dz + (r.z - p.z) * dx) > CHORD_FIT || Math.abs(p.h + ((q.h - p.h) * along) / len - r.h) > CHORD_FIT) return false;
    }
    return true;
  };
  for (let k = i + 1; k <= j; k++) {
    if (k - i0 > 1 && !fits(i0, k)) {
      out.push([i0, k - 1]);
      i0 = k - 1;
    }
  }
  out.push([i0, j]);
  return out;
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
  // By distance along (a rounded corner's stations are a little closer in plan than in `s`).
  const t = Math.max(0, Math.min(1, (s - v.s[lo]!) / (v.s[lo + 1]! - v.s[lo]! || 1)));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

const BOXES = new WeakMap<MiamiCrossing, readonly CrossingBox[]>();

/**
 * The boxes that stand under and at the ends of a crossing (colliders, and what the view draws as solid): each pier's
 * columns from CROSSING_FOOT to the soffit, the fill under fill sections and embankments on land from below the
 * ground to the road's underside (a pitched box per chord, the road's width), and a wall across each closed end. From the data alone (no bed or land test: the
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
  // Under the road wherever it stands on something solid: causeway fill, and an embankment on land (ON_STREET or more
  // over the street, where the view draws its retaining walls). A pitched box per chord of the road (CHORD_FIT), from
  // under the road down past the foot (the fill's below the bed, an embankment's into the street), so the walls stop
  // a car or a boat (they're walls, not ground: the deck's slab is the ground) and the top follows the grade.
  const solid = (i: number): boolean => {
    const [p, q] = [v.points[i]!, v.points[i + 1]!];
    const kind = sectionAt(m.data, (v.s[i]! + v.s[i + 1]!) / 2);
    return kind === 'fill' || (kind === 'land' && Math.min(p.h, q.h) > ON_STREET && !noFillAt(m.data, v.s[i]!, v.s[i + 1]!));
  };
  for (let i = 0; i + 1 < v.points.length; ) {
    if (!solid(i)) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j + 1 < v.points.length && solid(j)) j++;
    // Points i..j stand on solid ground: lay chords along them.
    const fill = sectionAt(m.data, (v.s[i]! + v.s[j]!) / 2) === 'fill';
    const foot = fill ? CROSSING_FOOT : EMBANKMENT_FOOT;
    const runs = chords(v, i, j).filter(([i0, i1]) => Math.hypot(v.points[i1]!.x - v.points[i0]!.x, v.points[i1]!.z - v.points[i0]!.z) > 1e-6);
    const yaws = runs.map(([i0, i1]) => Math.atan2(v.points[i1]!.z - v.points[i0]!.z, v.points[i1]!.x - v.points[i0]!.x));
    // Where two chords meet at an angle, each reaches past the joint far enough to close the wedge on the bend's
    // outside (half the width x the half angle); the inside's corner that leaves is in the box the hit glances off
    // (`joined`, Physics.sweepBox).
    const reach = (k: number, other: number): number => {
      if (other < 0 || other >= runs.length) return 0.05;
      const turn = Math.abs(Math.atan2(Math.sin(yaws[other]! - yaws[k]!), Math.cos(yaws[other]! - yaws[k]!)));
      return (v.width / 2) * Math.tan(Math.min(turn, 1) / 2) + 0.05;
    };
    runs.forEach(([i0, i1], k) => {
      const [a, b] = [v.points[i0]!, v.points[i1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      // Up to the slab's underside over the water; on land up to just under the road, where the kerb's edge is drawn
      // (the slab is ground, which a car on the street drives through: this is its wall).
      const lid = fill ? v.depth - 0.05 : EMBANKMENT_LID;
      const [ta, tb] = [a.h - lid, b.h - lid];
      if (Math.max(ta, tb) - foot < 0.3) return;
      const grade = (tb - ta) / len;
      const slope = Math.hypot(1, grade);
      // Square to the pitched top: deep enough that its lower edge is under the foot at both ends.
      const deep = (Math.max(ta, tb) - foot) / slope;
      const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const [ux, uy, uz] = [(-dx * grade) / slope, 1 / slope, (-dz * grade) / slope];
      const [r0, r1] = [reach(k, k - 1), reach(k, k + 1)];
      // Centred on the chord stretched r0 back and r1 on.
      const shift = (r1 - r0) / 2;
      const [mx, my, mz] = [(a.x + b.x) / 2 + dx * shift, (ta + tb) / 2 + grade * shift, (a.z + b.z) / 2 + dz * shift];
      const joined = (k > 0 ? 1 : 0) | (k + 1 < runs.length ? 2 : 0);
      out.push({ kind: 'fill', x: mx - (ux * deep) / 2, y: my - (uy * deep) / 2, z: mz - (uz * deep) / 2, sx: (len + r0 + r1) * slope, sy: deep, sz: v.width, yaw: Math.atan2(dz, dx), grade, ...(joined ? { joined } : {}) });
    });
    i = j;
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

