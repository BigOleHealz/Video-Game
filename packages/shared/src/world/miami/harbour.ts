import { type ZonePiece } from '../../physics';
import { polygonInside } from '../block';
import { coastWalls } from '../../water';
import { triangulate } from '../triangulate';
import { tileAt, tileKey } from './grid';
import { BRICKELL, DOWNTOWN_MIAMI, MIAMI_BEACH, MIAMI_LANDS } from './lands';
import {
  DECK_TOP,
  GANGWAY_LAND,
  GANGWAY_OUT,
  GANGWAY_TOP,
  hashId,
  keelY,
  LAMP_STEP,
  marinaGaps,
  marinaLayout,
  marinaPieces,
  MOORED_HULLS,
  OCCUPANCY,
  onLand,
  PILE_STEP,
  segDistance,
  slipBoat,
  world,
  type MarinaBoat,
  type MarinaLanding,
  type MarinaLayout,
  type MarinaSlab,
  type MooredModel,
} from './marina';
import { MIAMARINA_OUTLINE, MIAMARINA_PIERS, RIVER_BOX, RIVER_PIERS, RIVER_YARDS } from './marina-data';

/**
 * Downtown's waterfront boats (#1511): Miamarina at Bayside (its OSM pier polygons as decks, fingers and all, with
 * yachts and tour boats alongside every finger and face) and the Miami River from its mouth west to Brickell's edge
 * (working boats along both banks' walled quays, rafted two or three abreast off the boatyard parcels, and at the
 * river's OSM pier polygons). Built on Miami Beach Marina's pieces (marina.ts): the same decks, boats, gangways and
 * colliders, and `miamiMoorings` joins the two for the view and the zone. Pure layout from constants and the coast's
 * rings, the same everywhere; estimates in docs/miami/approximations.md.
 */

/** A boat lies alongside a face this far off it (m), and boats along a face this far apart end to end. */
const ALONGSIDE = 0.5;
const END_GAP = 2;
/** Faces shorter than this (m) moor nothing. */
const FACE_MIN = 9;
/** The river's navigable width kept clear past every moored hull (m, #1506's lane). */
export const RIVER_LANE = 25;
/** A quay faces the river where the far bank is within this (m) across. */
const RIVER_ACROSS = 170;
/** A quay edge is a boatyard's when its middle is within this (m) of a yard parcel. */
const YARD_REACH = 25;
/** No Miamarina boat past its polygon by more than this (m). */
const BAYSIDE_MARGIN = 40;

type Ring = readonly (readonly [number, number])[];

const worldRing = (pts: Ring): [number, number][] => pts.map(world);

/** A hull's footprint corners (world). */
export function hullCorners(b: Pick<MarinaBoat, 'x' | 'z' | 'yaw' | 'scale' | 'model'>, pad = 0): [number, number][] {
  const h = MOORED_HULLS[b.model];
  const [l, w] = [h.halfLength * b.scale + pad, h.halfBeam * b.scale + pad];
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return ([[-w, -l], [w, -l], [w, l], [-w, l]] as const).map(([x, z]) => [b.x + x * c + z * s, b.z - x * s + z * c]);
}

/** Whether two convex quads overlap (separating axes). */
export function quadsOverlap(a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [p, q] = [poly[i]!, poly[(i + 1) % poly.length]!];
      const [nx, nz] = [q[1] - p[1], p[0] - q[0]];
      let [amin, amax, bmin, bmax] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of a) [amin, amax] = [Math.min(amin, x * nx + z * nz), Math.max(amax, x * nx + z * nz)];
      for (const [x, z] of b) [bmin, bmax] = [Math.min(bmin, x * nx + z * nz), Math.max(bmax, x * nx + z * nz)];
      if (amax < bmin || bmax < amin) return false;
    }
  }
  return true;
}

/** Points over a quad's area (its corners, edge middles and middle): what must all be on open water. */
function quadSamples(q: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  const [a, b, c, d] = q as [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
  for (const u of [0, 0.5, 1]) {
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      const [x0, z0] = [a[0] + (d[0] - a[0]) * v, a[1] + (d[1] - a[1]) * v];
      const [x1, z1] = [b[0] + (c[0] - b[0]) * v, b[1] + (c[1] - b[1]) * v];
      out.push([x0 + (x1 - x0) * u, z0 + (z1 - z0) * u]);
    }
  }
  return out;
}

/** What a placed boat must keep clear of: land, decks, slabs and the boats already placed. */
class Water {
  readonly hulls: [number, number][][] = [];
  constructor(
    private readonly decks: readonly Ring[],
    private readonly slabQuads: readonly (readonly (readonly [number, number])[])[],
  ) {}

  open(x: number, z: number): boolean {
    return !onLand(x, z) && !this.decks.some((d) => polygonInside(d, x, z));
  }

  /** True (and the hull kept) when the hull is all on open water, clear of every deck, slab and hull. */
  take(b: MarinaBoat): boolean {
    const hull = hullCorners(b);
    if (!quadSamples(hull).every(([x, z]) => this.open(x, z))) return false;
    for (const d of this.decks) for (const [x, z] of d) if (polygonInside(hull, x, z)) return false;
    if (this.slabQuads.some((q) => quadsOverlap(hull, q))) return false;
    const padded = hullCorners(b, 0.3);
    if (this.hulls.some((h) => quadsOverlap(padded, h))) return false;
    this.hulls.push(hull);
    return true;
  }
}

/** A slab's footprint (world). */
function slabQuad(s: MarinaSlab): [number, number][] {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
  const [nx, nz] = [-uz * (s.width / 2), ux * (s.width / 2)];
  return [[s.x0 + nx, s.z0 + nz], [s.x1 + nx, s.z1 + nz], [s.x1 - nx, s.z1 - nz], [s.x0 - nx, s.z0 - nz]];
}

/**
 * Boats alongside a face from a to b, on the side `out` points to (a unit normal): bow along the face, end to end, each
 * kept only where `water` takes it and the hash keeps the berth occupied. `raft` boats abreast at each berth.
 */
function alongside(id: string, a: readonly [number, number], b: readonly [number, number], out: readonly [number, number], water: Water, opts: { cls: 'small' | 'large'; occupancy: number; raft?: number; lane?: number; keep?: (b: MarinaBoat) => boolean; freighter?: boolean }): MarinaBoat[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < FACE_MIN) return [];
  const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const boats: MarinaBoat[] = [];
  let s = 1;
  for (let k = 0; s < len; k++) {
    const berth = `${id}:${k}`;
    const proto = opts.freighter ? freighterBoat(berth) : slipBoat(berth, opts.cls, 0, 0, 0);
    const half = MOORED_HULLS[proto.model].halfLength * proto.scale;
    const beam = MOORED_HULLS[proto.model].halfBeam * proto.scale;
    if (s + 2 * half > len) break;
    if (hashId(berth, 41) < opts.occupancy) {
      const mid = s + half;
      let off = ALONGSIDE + beam;
      const raft = opts.raft ?? 1;
      for (let r = 0; r < raft; r++) {
        const b0 = r === 0 ? proto : slipBoat(`${berth}:${r}`, opts.cls, 0, 0, 0);
        const bh = MOORED_HULLS[b0.model].halfBeam * b0.scale;
        if (r > 0) off += bh + 0.4;
        // Bow toward b along the face; a third lie the other way.
        const flip = hashId(berth, 43) < 0.33 ? Math.PI : 0;
        const boat: MarinaBoat = { ...b0, x: a[0] + ux * mid + out[0] * off, z: a[1] + uz * mid + out[1] * off, yaw: Math.atan2(-ux, -uz) + flip, id: r === 0 ? berth : `${berth}:${r}` };
        // The river's lane: open water for RIVER_LANE past the hull's outer side.
        if (opts.lane) {
          const edge = off + bh;
          let clear = true;
          for (let t = 1; t <= opts.lane && clear; t += 4) clear = water.open(boat.x + out[0] * (edge - off + t), boat.z + out[1] * (edge - off + t));
          if (!clear) break;
        }
        if ((opts.keep && !opts.keep(boat)) || !water.take(boat)) break;
        boats.push(boat);
        off += bh;
      }
    }
    s += 2 * half + END_GAP;
  }
  return boats;
}

/** A face this short (m) with a finger at both ends is a slip's head. */
const SLIP_HEAD = 20;

/**
 * Whether face a-b is a slip's head: short, with the deck (a finger) running out past it at both ends, felt 3 m out
 * just inside each end.
 */
function slipHead(ring: Ring, a: readonly [number, number], b: readonly [number, number], out: readonly [number, number]): boolean {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len > SLIP_HEAD) return false;
  const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const finger = (p: readonly [number, number], dir: number): boolean => [0.3, 0.8, 1.5].some((t) => polygonInside(ring, p[0] - ux * dir * t + out[0] * 3, p[1] - uz * dir * t + out[1] * 3));
  return finger(a, 1) && finger(b, -1);
}

/** River freighters' paints over the model's own (white, cream, pale grey). */
const FREIGHTER_TINTS: readonly number[] = [0xffffff, 0xffffff, 0xefe8da, 0xdde2e4];
/** A freighter at a boatyard's quay, and on a long upriver quay (m long or more) now and then. */
const FREIGHTER_YARD = 0.75;
const FREIGHTER_QUAY = 0.2;
const FREIGHTER_FACE = 55;

/** A moored freighter for a berth: 36 to 47 m, keel at its draft under the sea. */
function freighterBoat(id: string): MarinaBoat {
  const model: MooredModel = 'boat-freighter';
  const scale = 0.8 + hashId(id, 11) * 0.25;
  const tint = FREIGHTER_TINTS[Math.floor(hashId(id, 13) * FREIGHTER_TINTS.length)]!;
  return { id, x: 0, z: 0, yaw: 0, scale, model, tint, phase: hashId(id, 17) * Math.PI * 2, y: keelY(model, scale) };
}

/** A ring's unit normal on edge a-b pointing out of the ring (it may wind either way). */
function outward(ring: Ring, a: readonly [number, number], b: readonly [number, number]): [number, number] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, nz] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
  const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return polygonInside(ring, mx + nx * 0.3, mz + nz * 0.3) ? [-nx, -nz] : [nx, nz];
}

/**
 * Where a deck polygon meets a land's walled edge: for each pier polygon, the ring edge most of its vertices lie within
 * 3 m of, the point on it nearest their middle, and the edge's normal into the water. Given the ring, so coast-provide
 * can open the rail there before the walls are read.
 */
export function deckLandings(ring: Ring, decks: readonly (readonly [string, Ring])[]): (MarinaLanding & { nx: number; nz: number })[] {
  const out: (MarinaLanding & { nx: number; nz: number })[] = [];
  for (const [id, pts] of decks) {
    const w = worldRing(pts);
    // A pier the coast puts all on land (CUSP and OSM disagree there) gets no gangway: there's no deck to step onto.
    if (!deckTriangles(w, (x, z) => polygonInside(ring, x, z)).length) continue;
    const hits = new Map<number, [number, number][]>();
    for (const p of w) {
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[(i - 1 + ring.length) % ring.length]!, ring[i]!];
        if (segDistance(p[0], p[1], a[0], a[1], b[0], b[1]) > 3) continue;
        let list = hits.get(i);
        if (!list) hits.set(i, (list = []));
        list.push(p);
      }
    }
    let best: [number, [number, number][]] | null = null;
    for (const h of hits) if (!best || h[1].length > best[1].length) best = h;
    if (!best || best[1].length < 2) continue;
    const [edge, near] = best;
    const [a, b] = [ring[(edge - 1 + ring.length) % ring.length]!, ring[edge]!];
    const [cx, cz] = [near.reduce((t, p) => t + p[0], 0) / near.length, near.reduce((t, p) => t + p[1], 0) / near.length];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cz - a[1]) * dz) / (dx * dx + dz * dz)));
    const [x, z] = [a[0] + dx * t, a[1] + dz * t];
    const [nx, nz] = outward(ring, a, b);
    out.push({ dock: id, edge, x, z, nx, nz });
  }
  return out;
}

/** Every deck polygon by the land its landing is on: Downtown's Miamarina piers and the river piers (both banks). */
const DECKS: readonly (readonly [string, Ring])[] = [...MIAMARINA_PIERS.filter((p) => p[1] === 'deck').map((p) => [p[0], p[2]] as const), ...RIVER_PIERS];

/** Seawall gaps (edge -> 2) per Miami land name for every dock landing: Miami Beach Marina's and the decks'. */
export function mooringGaps(rings: (name: string) => Ring | undefined): Map<string, Map<number, 0 | 2>> {
  const out = new Map<string, Map<number, 0 | 2>>();
  const beach = rings(MIAMI_BEACH.name);
  if (beach) out.set(MIAMI_BEACH.name, marinaGaps(beach));
  for (const land of [DOWNTOWN_MIAMI, BRICKELL]) {
    const ring = rings(land.name);
    if (!ring) continue;
    const m = new Map<number, 0 | 2>(deckLandings(ring, DECKS).map((l) => [l.edge, 2 as const]));
    if (m.size) out.set(land.name, m);
  }
  return out;
}

let HARBOUR: MarinaLayout | null = null;
let HARBOUR_KEY: unknown = null;

/** Miamarina's and the river's moorings (once a process, again if the coast arrives after a first ask). */
export function harbourLayout(): MarinaLayout {
  const key = DOWNTOWN_MIAMI.outline;
  if (HARBOUR && HARBOUR_KEY === key) return HARBOUR;
  HARBOUR_KEY = key;
  return (HARBOUR = buildHarbour());
}

function buildHarbour(): MarinaLayout {
  const slabs: MarinaSlab[] = [];
  const decks = DECKS.map(([id, pts]) => ({ id, ring: worldRing(pts) }));
  const landings: MarinaLanding[] = [];
  // Gangways where a deck meets its land's wall: up from the street over the parapet, down onto the deck.
  for (const land of [DOWNTOWN_MIAMI, BRICKELL]) {
    const ring = land.outline;
    if (!ring) continue;
    for (const l of deckLandings(ring, DECKS)) {
      landings.push(l);
      slabs.push({ x0: l.x - l.nx * GANGWAY_LAND, z0: l.z - l.nz * GANGWAY_LAND, x1: l.x, z1: l.z, width: 2, top: GANGWAY_TOP, rise: GANGWAY_TOP, kind: 'gangway' });
      slabs.push({ x0: l.x, z0: l.z, x1: l.x + l.nx * GANGWAY_OUT, z1: l.z + l.nz * GANGWAY_OUT, width: 2, top: DECK_TOP, rise: DECK_TOP - GANGWAY_TOP, kind: 'gangway' });
    }
  }
  // Miamarina's line piers (short timber docks at its south end) as plain decks over the water.
  for (const [id, kind, pts] of MIAMARINA_PIERS) {
    if (kind !== 'line') continue;
    const w = worldRing(pts);
    for (let i = 1; i < w.length; i++) {
      const [a, b] = [w[i - 1]!, w[i]!];
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (onLand(mid[0], mid[1])) continue;
      slabs.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], width: 2, top: DECK_TOP, rise: 0, kind: 'dock' });
      void id;
    }
  }
  const water = new Water(
    decks.map((d) => d.ring),
    slabs.map(slabQuad),
  );
  const boats: MarinaBoat[] = [];
  // Miamarina: alongside every finger and face of its decks, within its polygon plus the margin.
  const marina = worldRing(MIAMARINA_OUTLINE);
  const inBayside = (b: MarinaBoat): boolean => polygonInside(marina, b.x, b.z) || marina.some((_, i) => segDistance(b.x, b.z, marina[i]![0], marina[i]![1], marina[(i + 1) % marina.length]![0], marina[(i + 1) % marina.length]![1]) <= BAYSIDE_MARGIN);
  for (const d of decks) {
    const river = RIVER_PIERS.some(([id]) => id === d.id);
    for (let i = 0; i < d.ring.length; i++) {
      const [a, b] = [d.ring[i]!, d.ring[(i + 1) % d.ring.length]!];
      const out = outward(d.ring, a, b);
      // A short face between two fingers is a slip's head: its boats lie alongside the fingers, not across the mouth.
      if (slipHead(d.ring, a, b, out)) continue;
      const cls = river ? 'small' : hashId(`${d.id}:${i}`, 47) < 0.6 ? 'large' : 'small';
      boats.push(...alongside(`${d.id}:${i}`, a, b, out, water, { cls, occupancy: river ? 0.85 : OCCUPANCY, raft: river ? 2 : 1, ...(river ? { lane: RIVER_LANE } : { keep: inBayside }) }));
    }
  }
  // The river: both banks' walled quays in its stretch, where the far bank is within RIVER_ACROSS.
  const box = { west: world([RIVER_BOX.west, 0])[0], east: world([RIVER_BOX.east, 0])[0], north: world([0, RIVER_BOX.north])[1], south: world([0, RIVER_BOX.south])[1] };
  const inBox = (b: MarinaBoat): boolean => b.x >= box.west && b.x <= box.east && b.z >= box.north && b.z <= box.south;
  const yards = RIVER_YARDS.map(([, pts]) => worldRing(pts));
  const nearYard = (x: number, z: number): boolean => yards.some((y) => polygonInside(y, x, z) || y.some((p, i) => segDistance(x, z, p[0], p[1], y[(i + 1) % y.length]![0], y[(i + 1) % y.length]![1]) < YARD_REACH));
  for (const land of [DOWNTOWN_MIAMI, BRICKELL]) {
    const ring = land.outline;
    if (!ring) continue;
    const walls = coastWalls(MIAMI_LANDS, land);
    for (let i = 0; i < ring.length; i++) {
      if (walls[i] !== 1) continue;
      const [a, b] = [ring[(i - 1 + ring.length) % ring.length]!, ring[i]!];
      const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (mx < box.west || mx > box.east || mz < box.north || mz > box.south) continue;
      const out = outward(ring, a, b);
      let across = Infinity;
      for (let t = 10; t <= RIVER_ACROSS; t += 5) {
        if (onLand(mx + out[0] * t, mz + out[1] * t)) {
          across = t;
          break;
        }
      }
      if (across > RIVER_ACROSS) continue;
      const yard = nearYard(mx, mz);
      // About one boat per 40 m of quay: the occupancy that gives that at the hulls' length; rafts of 2 or 3 off a yard.
      const occ = yard ? 0.8 : 0.32;
      const raft = yard ? 2 + (hashId(`${land.name}:${i}`, 53) < 0.4 ? 1 : 0) : 1;
      // Freighters first (a boatyard's quay, now and then a long one upriver), the small boats in the berths left.
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const freighters = yard ? FREIGHTER_YARD : len >= FREIGHTER_FACE ? FREIGHTER_QUAY : 0;
      if (freighters) boats.push(...alongside(`freighter:${land.name}:${i}`, a, b, out, water, { cls: 'large', occupancy: freighters, lane: RIVER_LANE, keep: inBox, freighter: true }));
      boats.push(...alongside(`river:${land.name}:${i}`, a, b, out, water, { cls: 'small', occupancy: occ, raft, lane: RIVER_LANE, keep: inBox }));
    }
  }
  // Dock lamps along the decks' long faces, every LAMP_STEP m.
  const lamps: { x: number; z: number }[] = [];
  for (const d of decks) {
    let along = 0;
    for (let i = 0; i < d.ring.length; i++) {
      const [a, b] = [d.ring[i]!, d.ring[(i + 1) % d.ring.length]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const out = outward(d.ring, a, b);
      for (let s = (LAMP_STEP - (along % LAMP_STEP)) % LAMP_STEP; s < len; s += LAMP_STEP) {
        const [x, z] = [a[0] + ((b[0] - a[0]) * s) / len - out[0] * 0.25, a[1] + ((b[1] - a[1]) * s) / len - out[1] * 0.25];
        if (!onLand(x, z)) lamps.push({ x, z });
      }
      along += len;
    }
  }
  // Piles under the decks' faces (0.3 m in) and both edges of the line piers, every PILE_STEP m over the water.
  const piles: { x: number; z: number }[] = [];
  for (const d of decks) {
    for (let i = 0; i < d.ring.length; i++) {
      const [a, b] = [d.ring[i]!, d.ring[(i + 1) % d.ring.length]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const out = outward(d.ring, a, b);
      for (let s = PILE_STEP / 2; s < len; s += PILE_STEP) {
        const [x, z] = [a[0] + ((b[0] - a[0]) * s) / len - out[0] * 0.3, a[1] + ((b[1] - a[1]) * s) / len - out[1] * 0.3];
        if (!onLand(x, z)) piles.push({ x, z });
      }
    }
  }
  for (const s of slabs) {
    if (s.kind !== 'dock') continue;
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
    for (let t = 1; t < len; t += PILE_STEP) for (const side of [-1, 1]) piles.push({ x: s.x0 + ux * t - uz * side * (s.width / 2 - 0.15), z: s.z0 + uz * t + ux * side * (s.width / 2 - 0.15) });
  }
  return { slabs, slips: [], boats, landings, piles, lamps, fuel: null, decks };
}

/** Every Miami mooring: Miami Beach Marina's (marina.ts) and Downtown's (Miamarina and the river). */
export function miamiMoorings(): MarinaLayout {
  const a = marinaLayout();
  const b = harbourLayout();
  return { slabs: [...a.slabs, ...b.slabs], slips: a.slips, boats: [...a.boats, ...b.boats], landings: [...a.landings, ...b.landings], piles: [...a.piles, ...b.piles], lamps: [...a.lamps, ...b.lamps], fuel: a.fuel, decks: [...a.decks, ...b.decks] };
}

/** A deck polygon's triangles (indices into its ring), land triangles left out (the walk is there already; `land` says where). */
export function deckTriangles(ring: Ring, land: (x: number, z: number) => boolean = onLand): number[] {
  const tri = triangulate(ring as [number, number][]);
  const out: number[] = [];
  for (let k = 0; k < tri.length; k += 3) {
    const [a, b, c] = [ring[tri[k]!]!, ring[tri[k + 1]!]!, ring[tri[k + 2]!]!];
    if (land((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) continue;
    out.push(tri[k]!, tri[k + 1]!, tri[k + 2]!);
  }
  return out;
}

/** A deck triangle's share of a piece's cost (what fillZone's budget counts), as the land ground's. */
const DECK_TRIANGLE_COST = 0.1;

/**
 * Every mooring's colliders for Physics.openZone: the slabs as ground boxes per tile (marinaPieces), and each deck
 * polygon as one flat triangle mesh at DECK_TOP (its land triangles left out), loaded and freed with its middle's tile.
 */
export function mooringPieces(layout = miamiMoorings()): readonly ZonePiece[] {
  const out: ZonePiece[] = [...marinaPieces(layout)];
  for (const d of layout.decks) {
    const indices = deckTriangles(d.ring);
    if (!indices.length) continue;
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of d.ring) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
    const [cx, cz] = [(west + east) / 2, (north + south) / 2];
    const vertices = new Float32Array(d.ring.length * 3);
    d.ring.forEach(([x, z], i) => vertices.set([x - cx, DECK_TOP, z - cz], i * 3));
    const { tx, tz } = tileAt(cx, cz);
    out.push({ west, east, north, south, cost: 1 + (indices.length / 3) * DECK_TRIANGLE_COST, ground: { x: cx, z: cz, vertices, indices: Uint32Array.from(indices) }, tile: tileKey(tx, tz) });
  }
  return out;
}
