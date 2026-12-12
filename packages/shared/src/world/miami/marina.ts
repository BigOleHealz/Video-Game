import type { ZonePiece } from '../../physics';
import { insideLand, polygonInside } from '../block';
import { WATER_LEVEL } from '../../water';
import { VehicleModel } from '../../boat';
import type { DockLadder } from '../dock-ladders';
import { miamiToWorld } from './frame';
import { tileAt, tileKey } from './grid';
import { MIAMI_BEACH, MIAMI_LANDS } from './lands';
import { MARINA_OUTLINE, MARINA_PIER_LINES, SOUTH_POINTE_OUTLINE } from './marina-data';

/**
 * Miami Beach Marina (#1510, docs/MIAMI-ISLAND.md MI12): the docks on OSM's pier lines, the finger slips generated along
 * them, the boats moored in the slips, and a few anchored off South Pointe Park. Pure layout from constants (the pier
 * lines, marina-data.ts, generated from OSM) and the coast's rings, the same on every client and the server: nothing in
 * it is random but by a hash of an id. It lives in the crossings' lazy entry (`@game/shared/miami-crossings-code`), so
 * its code is never in the client's first download.
 *
 * Heights: the docks are fixed concrete decks DECK_TOP above the street (1.35 m over the water; Miami Beach Marina's are
 * fixed, not floating). Where a dock meets the seawall, the seawall's rail opens over that edge (coast-provide.ts, mode
 * 2: the parapet stands) and a short gangway climbs from the street over the parapet and down onto the deck. Estimates,
 * all in docs/miami/approximations.md: deck height and widths, finger lengths, slip widths, occupancy, the boats.
 */

/** The dock deck's top (game y: the street is 0, the water WATER_LEVEL). */
export const DECK_TOP = 0.45;
/** The deck slab's thickness, and the main docks' and short docks' widths (m). */
export const DECK_THICK = 0.4;
export const DOCK_WIDTH = 2.5;
export const SHORT_DOCK_WIDTH = 2;
/** A pier line shorter than this (m) is a short dock or a T-head: decked, no fingers. */
export const MAIN_DOCK_MIN = 50;
/** The gangway over the parapet: its top, how far it runs onto the land and out over the water (m). */
export const GANGWAY_TOP = 0.62;
export const GANGWAY_LAND = 2.6;
export const GANGWAY_OUT = 2.2;
/** A pier line's end this close to a seawalled edge (m) lands there. */
export const LANDING_REACH = 8;
/** Finger slips: the finger's width, and per slip class its finger length and the slip's clear width (m). */
export const FINGER_WIDTH = 0.9;
export const SLIP_CLASSES = {
  small: { finger: 9, width: 4.5 },
  large: { finger: 12.5, width: 6 },
} as const;
export type SlipClass = keyof typeof SLIP_CLASSES;
/** Share of slips with a boat in them. */
export const OCCUPANCY = 0.75;
/** A finger's tip (plus the slip's boat overhang) stays this far (m) from every other dock: the fairway between. */
export const FAIRWAY = 15;
/** No slip is generated past the marina's polygon by more than this (m), the ticket's selection margin. */
export const MARINA_MARGIN = 40;
/** The real basin's count (operator): the generated slips never exceed it. */
export const MARINA_SLIPS_MAX = 400;

/** The reused hulls (assets/models): bow -Z, keel at y 0, at their real length. */
export const MOORED_MODELS = ['boat-speedboat', 'boat-rib'] as const;
export type MooredModel = (typeof MOORED_MODELS)[number];
/**
 * Each model's hull as built (m): half-length, half-beam, its keel under the waterline and its gunwale over it
 * (shared/boat.ts SPEEDBOAT, RIB: their collision boxes).
 */
export const MOORED_HULLS: Readonly<Record<MooredModel, { halfLength: number; halfBeam: number; draft: number; freeboard: number }>> = {
  'boat-speedboat': { halfLength: 4.25, halfBeam: 1.35, draft: 0.6, freeboard: 1 },
  'boat-rib': { halfLength: 4, halfBeam: 0.76, draft: 0.5, freeboard: 0.85 },
};
/** Hull paints the tints pick from (multiplied over the model's own colours: whites, creams, pale blues and greys). */
export const HULL_TINTS: readonly number[] = [0xffffff, 0xffffff, 0xf4efe2, 0xe6eef5, 0xdfe4e6, 0xf2e6d0, 0xd8e6ee];

/** A deck slab: from (x0, z0) to (x1, z1) along its middle (world), `width` across, its top at `top`. */
export interface MarinaSlab {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  width: number;
  top: number;
  /** The top's rise from end 0 to end 1 (m): a gangway's ramp; 0 for a flat deck. */
  rise: number;
  kind: 'dock' | 'finger' | 'gangway' | 'fuel';
}

/** A moored or anchored boat (world): its middle, yaw (three's rotation.y of the bow -Z model), scale, model and tint. */
export interface MarinaBoat {
  id: string;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  model: MooredModel;
  tint: number;
  /** Bobbing phase (rad). */
  phase: number;
  /** Its keel's y: the model's keel under the water by its draft, scaled. */
  y: number;
}

/** A finger slip: where it is, its class, and whether a boat is in it. */
export interface MarinaSlip {
  id: string;
  dock: string;
  cls: SlipClass;
  boat: MarinaBoat | null;
  /** The middle of the slip's mouth at the dock's edge, and out from the dock across it (unit), world. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** One of the two boats players can take lies here (MarinaLayout.berths): no instanced boat, the server's vehicle instead. */
  berth?: true;
}

/**
 * A boat players can take (#1510 AC4): the server's vehicle at a slip (server/miami-boats.ts), stern to the dock and
 * bow out to the fairway so she can be driven straight out. `id` is its vehicle id (MIAMI_BOAT_IDS), fixed.
 */
export interface MarinaBerth {
  id: number;
  slip: string;
  model: number;
  x: number;
  z: number;
  yaw: number;
}

/** Where a dock meets the seawall: the land edge (Miami Beach's ring numbering) and the point. */
export interface MarinaLanding {
  dock: string;
  edge: number;
  x: number;
  z: number;
}

export interface MarinaLayout {
  slabs: readonly MarinaSlab[];
  slips: readonly MarinaSlip[];
  boats: readonly MarinaBoat[];
  landings: readonly MarinaLanding[];
  /** Pile positions under the docks (world, every PILE_STEP m along each dock's edges). */
  piles: readonly { x: number; z: number }[];
  /** Dock lamps: low bollards on the main docks' edges, every LAMP_STEP m, sides alternating (world). */
  lamps: readonly { x: number; z: number }[];
  /** The fuel dock: a T-head across the end of the dock nearest the basin's entrance, its pumps on it (world; yaw turns the head's long side along x). */
  fuel: { x: number; z: number; yaw: number; dock: string } | null;
  /** Boarding ladders out of the water: at the docks' open ends, the fuel head's face and every FINGER_LADDER_EVERY-th finger's tip. */
  ladders: readonly DockLadder[];
  /** The two boats players can take, at their slips. */
  berths: readonly MarinaBerth[];
}

/**
 * The two boats players can take: their vehicle ids (a block of their own, clear of the smuggling buyer's 0xef80 and the
 * banks' staff from 0xefe0; never reuse or change one: they're the boats' wire ids), and their models, the cruiser (the
 * SS Minnow III model, Paloma, the stand-in for a cabin cruiser) first.
 */
export const MIAMI_BOAT_IDS = [0xef90, 0xef91] as const;
export const MIAMI_BOAT_MODELS = [VehicleModel.Paloma, VehicleModel.Speedboat] as const;
/** Half-length and half-beam (m) of the hulls the berths are sized for (boat.ts PALOMA, SPEEDBOAT). */
const BERTH_HULLS: Readonly<Record<number, { halfLength: number; halfBeam: number }>> = {
  [VehicleModel.Paloma]: { halfLength: 5.79, halfBeam: 1.58 },
  [VehicleModel.Speedboat]: { halfLength: 4.25, halfBeam: 1.35 },
};
/** A berthed boat's stern this far (m) off the dock's edge. */
const BERTH_OFF = 1.2;
/** The berths' slips are on the basin's inner docks: the outer dock's west face opens on the bay, not the basin. */
const OUTER_DOCK = 'w258423155';
/** A berth's way out to the entrance stays this far (m) from every deck's edge and moored hull. */
const BERTH_CLEAR = 7;
/** A ladder at every this-many-th finger's tip (counted along each dock side). */
export const FINGER_LADDER_EVERY = 8;

/** Dock lamps' spacing along a main dock (m). */
export const LAMP_STEP = 24;
/** The fuel dock's T-head: length across the dock's end, and depth (m). */
export const FUEL_HEAD = { length: 16, depth: 3.2 } as const;

/**
 * The basin's entrance: the gap between the outer dock's south end (w258423155) and the breakwater's north end
 * (w336335305), where boats come in from the bay (the middle of their nearest ends).
 */
export function marinaEntrance(): { x: number; z: number } {
  const line = (osm: string) => MARINA_PIER_LINES.find(([id]) => id === osm)?.[1].map(world) ?? [];
  const [a, b] = [line('w258423155'), line('w336335305')];
  let best = { d: Infinity, x: 0, z: 0 };
  for (const p of [a[0], a[a.length - 1]]) for (const q of [b[0], b[b.length - 1]]) {
    if (!p || !q) continue;
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { d, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2 };
  }
  return best;
}

/** Piles along each dock's edges, this far apart (m). */
export const PILE_STEP = 6;

/** A deterministic 0..1 from a string and a salt (FNV-1a, then a xorshift mix). */
export function hashId(s: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const world = (p: readonly [number, number]): [number, number] => {
  const w = miamiToWorld(p[0], p[1]);
  return [w.x, w.z];
};

/** The marina's polygon (world). */
export const marinaOutline = (): [number, number][] => MARINA_OUTLINE.map(world);

/** Distance (m) from (x, z) to the segment a-b. */
function segDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function polygonDistance(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    best = Math.min(best, segDistance(x, z, a[0], a[1], b[0], b[1]));
  }
  return best;
}

/** Inside the marina's polygon or within MARINA_MARGIN of it. */
export function nearMarina(x: number, z: number, outline = marinaOutline()): boolean {
  return polygonInside(outline, x, z) || polygonDistance(outline, x, z) <= MARINA_MARGIN;
}

/**
 * Each pier line's end that meets Miami Beach's ring within LANDING_REACH: the ring's edge (water.ts coastWalls numbering:
 * edge i runs from vertex i - 1 to vertex i) and the point where the pier's line crosses it. Given the ring, so
 * provideMiamiCoast can open the rails there before anything reads the walls.
 */
export function marinaLandings(ring: readonly (readonly [number, number])[]): MarinaLanding[] {
  const out: MarinaLanding[] = [];
  for (const [osm, pts] of MARINA_PIER_LINES) {
    const w = pts.map(world);
    if (w.length < 2) continue;
    for (const end of [0, w.length - 1]) {
      const [px, pz] = w[end]!;
      const [qx, qz] = w[end === 0 ? 1 : w.length - 2]!;
      let best = { d: LANDING_REACH, edge: -1, x: 0, z: 0 };
      for (let i = 0; i < ring.length; i++) {
        const a = ring[(i - 1 + ring.length) % ring.length]!;
        const b = ring[i]!;
        const d = segDistance(px, pz, a[0], a[1], b[0], b[1]);
        if (d >= best.d) continue;
        // Where the pier's line (from its next point through this end) crosses the edge's line.
        const [rx, rz] = [px - qx, pz - qz];
        const [sx, sz] = [b[0] - a[0], b[1] - a[1]];
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((a[0] - qx) * sz - (a[1] - qz) * sx) / den;
        const u = ((a[0] - qx) * rz - (a[1] - qz) * rx) / den;
        if (u < 0 || u > 1) continue;
        best = { d, edge: i, x: qx + rx * t, z: qz + rz * t };
      }
      if (best.edge < 0) continue;
      // The deck must run on out over the water: a pier line along a breakwater the coast has as land (w336335305) has
      // its end on the wall but its next point on land, and gets no gangway.
      const [ux, uz] = [qx - best.x, qz - best.z];
      const d = Math.hypot(ux, uz) || 1;
      if (polygonInside(ring, best.x + (ux / d) * (GANGWAY_OUT + 1), best.z + (uz / d) * (GANGWAY_OUT + 1))) continue;
      out.push({ dock: osm, edge: best.edge, x: best.x, z: best.z });
    }
  }
  return out;
}

/** The landings as seawall gaps for Miami Beach (edge -> 2: the parapet stands, its rail opens). */
export function marinaGaps(ring: readonly (readonly [number, number])[]): Map<number, 0 | 2> {
  return new Map(marinaLandings(ring).map((l) => [l.edge, 2 as const]));
}

const onLand = (x: number, z: number): boolean => MIAMI_LANDS.some((l) => l.kind !== 'bridge' && insideLand(l, x, z));

/** The runs of a polyline over water (world), sampled every metre; runs under 2 m are dropped. */
function waterRuns(pts: readonly [number, number][]): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const flush = () => {
    let len = 0;
    for (let i = 1; i < run.length; i++) len += Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1]);
    if (len >= 2) runs.push(run);
    run = [];
  };
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const p: [number, number] = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (onLand(p[0], p[1])) {
        if (run.length) flush();
      } else run.push(p);
    }
  }
  if (run.length) flush();
  // Thin each run to its corners: the polyline's own points (and the run's ends).
  return runs.map((r) => r.filter((p, i) => i === 0 || i === r.length - 1 || pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5)));
}

/** The keel's y for a hull at `scale`. */
const keelY = (model: MooredModel, scale: number): number => WATER_LEVEL - MOORED_HULLS[model].draft * scale;

/** A slip's boat: its model, scale and tint by the slip's id. */
function slipBoat(id: string, cls: SlipClass, x: number, z: number, yaw: number): MarinaBoat {
  const h = hashId(id, 7);
  const model: MooredModel = cls === 'large' || h < 0.68 ? 'boat-speedboat' : 'boat-rib';
  const scale = cls === 'large' ? 1.22 + hashId(id, 11) * 0.22 : 0.9 + hashId(id, 11) * 0.14;
  const tint = HULL_TINTS[Math.floor(hashId(id, 13) * HULL_TINTS.length)]!;
  return { id, x, z, yaw, scale, model, tint, phase: hashId(id, 17) * Math.PI * 2, y: keelY(model, scale) };
}

let LAYOUT: MarinaLayout | null = null;
let LAYOUT_RING: unknown = null;

/** The marina laid out (once a process, again if the coast's rings arrive after a first ask). */
export function marinaLayout(): MarinaLayout {
  const ring = MIAMI_BEACH.outline;
  if (LAYOUT && LAYOUT_RING === ring) return LAYOUT;
  LAYOUT_RING = ring;
  return (LAYOUT = buildLayout(ring ?? []));
}

interface Run {
  dock: string;
  pts: [number, number][];
  length: number;
}

function buildLayout(ring: readonly (readonly [number, number])[]): MarinaLayout {
  const outline = marinaOutline();
  const landings = marinaLandings(ring);
  const slabs: MarinaSlab[] = [];
  const piles: { x: number; z: number }[] = [];
  const runs: Run[] = [];
  for (const [osm, pts] of MARINA_PIER_LINES) {
    const w = pts.map(world);
    // A landing pier starts its deck GANGWAY_OUT past the wall, the gangway between.
    for (const l of landings.filter((k) => k.dock === osm)) {
      const near = Math.hypot(w[0]![0] - l.x, w[0]![1] - l.z) < Math.hypot(w[w.length - 1]![0] - l.x, w[w.length - 1]![1] - l.z) ? 0 : w.length - 1;
      const next = w[near === 0 ? 1 : w.length - 2]!;
      const [dx, dz] = [next[0] - l.x, next[1] - l.z];
      const d = Math.hypot(dx, dz) || 1;
      const [ux, uz] = [dx / d, dz / d];
      const start: [number, number] = [l.x + ux * GANGWAY_OUT, l.z + uz * GANGWAY_OUT];
      w[near] = start;
      slabs.push({ x0: l.x - ux * GANGWAY_LAND, z0: l.z - uz * GANGWAY_LAND, x1: l.x, z1: l.z, width: 2, top: GANGWAY_TOP, rise: GANGWAY_TOP, kind: 'gangway' });
      slabs.push({ x0: l.x, z0: l.z, x1: start[0], z1: start[1], width: 2, top: DECK_TOP, rise: DECK_TOP - GANGWAY_TOP, kind: 'gangway' });
    }
    for (const r of waterRuns(w)) {
      let length = 0;
      for (let i = 1; i < r.length; i++) length += Math.hypot(r[i]![0] - r[i - 1]![0], r[i]![1] - r[i - 1]![1]);
      runs.push({ dock: osm, pts: r, length });
    }
  }
  const lamps: { x: number; z: number }[] = [];
  for (const r of runs) {
    const width = r.length >= MAIN_DOCK_MIN ? DOCK_WIDTH : SHORT_DOCK_WIDTH;
    if (r.length >= MAIN_DOCK_MIN) {
      // Bollard lamps along the deck's edges, sides alternating, from 6 m out.
      let along = 0;
      let k = 0;
      for (let i = 1; i < r.pts.length; i++) {
        const [a, b] = [r.pts[i - 1]!, r.pts[i]!];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        for (let s = 6 + k * LAMP_STEP - along; s < len - 1; s += LAMP_STEP, k++) {
          const side = k % 2 ? 1 : -1;
          lamps.push({ x: a[0] + ux * s - uz * side * (width / 2 - 0.2), z: a[1] + uz * s + ux * side * (width / 2 - 0.2) });
        }
        along += len;
      }
    }
    for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = [r.pts[i - 1]!, r.pts[i]!];
      slabs.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], width, top: DECK_TOP, rise: 0, kind: 'dock' });
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      for (let s = 1; s < len; s += PILE_STEP) {
        for (const side of [-1, 1]) piles.push({ x: a[0] + ux * s - uz * side * (width / 2 - 0.15), z: a[1] + uz * s + ux * side * (width / 2 - 0.15) });
      }
    }
  }
  // The fuel dock (estimate, flagged): a T-head across the open end of the main dock nearest the entrance.
  const entrance = marinaEntrance();
  let fuel: MarinaLayout['fuel'] = null;
  let fuelD = Infinity;
  for (const r of runs) {
    if (r.length < MAIN_DOCK_MIN) continue;
    for (const [end, prev] of [[r.pts[0]!, r.pts[1]!], [r.pts[r.pts.length - 1]!, r.pts[r.pts.length - 2]!]] as const) {
      // Only an open end (not the one at the wall).
      if (landings.some((l) => Math.hypot(l.x - end[0], l.z - end[1]) < GANGWAY_OUT + 1)) continue;
      const d = Math.hypot(end[0] - entrance.x, end[1] - entrance.z);
      if (d >= fuelD) continue;
      fuelD = d;
      const [dx, dz] = [end[0] - prev[0], end[1] - prev[1]];
      const len = Math.hypot(dx, dz) || 1;
      const [ux, uz] = [dx / len, dz / len];
      const c = { x: end[0] + ux * (FUEL_HEAD.depth / 2), z: end[1] + uz * (FUEL_HEAD.depth / 2) };
      fuel = { x: c.x, z: c.z, yaw: Math.atan2(ux, uz), dock: r.dock };
    }
  }
  if (fuel) {
    // The head's long side runs across the dock: along the dock's normal.
    const [nx, nz] = [Math.cos(fuel.yaw), -Math.sin(fuel.yaw)];
    const h = FUEL_HEAD.length / 2;
    slabs.push({ x0: fuel.x - nx * h, z0: fuel.z - nz * h, x1: fuel.x + nx * h, z1: fuel.z + nz * h, width: FUEL_HEAD.depth, top: DECK_TOP, rise: 0, kind: 'fuel' });
  }
  // The fingers and their slips, along the main docks' straight segments, each side.
  const slips: MarinaSlip[] = [];
  /** Finger tips that carry a ladder. */
  const tips: DockLadder[] = [];
  const mains = runs.filter((r) => r.length >= MAIN_DOCK_MIN);
  const clear = (x: number, z: number, own: Run): boolean => {
    if (!nearMarina(x, z, outline) || onLand(x, z)) return false;
    for (const o of runs) {
      if (o === own) continue;
      const reach = o.length >= MAIN_DOCK_MIN ? FAIRWAY : 3;
      for (let i = 1; i < o.pts.length; i++) if (segDistance(x, z, o.pts[i - 1]![0], o.pts[i - 1]![1], o.pts[i]![0], o.pts[i]![1]) < reach) return false;
    }
    return true;
  };
  for (const r of mains) {
    for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = [r.pts[i - 1]!, r.pts[i]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 20) continue;
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      for (const side of [-1, 1] as const) {
        const cls: SlipClass = hashId(`${r.dock}:${i}:${side}`, 3) < 0.55 ? 'large' : 'small';
        const c = SLIP_CLASSES[cls];
        const pitch = c.width + FINGER_WIDTH;
        // Out from the deck's edge: the side's normal.
        const [nx, nz] = [-uz * side, ux * side];
        const edge = DOCK_WIDTH / 2;
        const fingerAt = (s: number): boolean => {
          // The finger's root, tip and the boat's overhang past the tip, all clear.
          for (const f of [0.3, 0.6, 1]) {
            const t = edge + (c.finger + 1.5) * f;
            if (!clear(a[0] + ux * s + nx * t, a[1] + uz * s + nz * t, r)) return false;
          }
          return true;
        };
        let prev: number | null = null;
        let fingers = 0;
        for (let s = 4; s <= len - 3; s += pitch) {
          if (!fingerAt(s)) {
            prev = null;
            continue;
          }
          const [fx, fz] = [a[0] + ux * s + nx * (edge + c.finger / 2), a[1] + uz * s + nz * (edge + c.finger / 2)];
          slabs.push({ x0: fx - nx * (c.finger / 2), z0: fz - nz * (c.finger / 2), x1: fx + nx * (c.finger / 2), z1: fz + nz * (c.finger / 2), width: FINGER_WIDTH, top: DECK_TOP, rise: 0, kind: 'finger' });
          piles.push({ x: fx + nx * (c.finger / 2 - 0.3), z: fz + nz * (c.finger / 2 - 0.3) });
          if (prev !== null) {
            const id = `${r.dock}:${i}:${side}:${Math.round(s)}`;
            const mid = (prev + s) / 2;
            const occupied = hashId(id, 5) < OCCUPANCY;
            let boat: MarinaBoat | null = null;
            if (occupied) {
              const k = slipBoat(id, cls, 0, 0, 0);
              const half = MOORED_HULLS[k.model].halfLength * k.scale;
              // Bow toward the dock, a metre off its edge (stern-to is rarer here); the model's bow is -Z.
              const out = edge + 1 + half;
              const [bx, bz] = [a[0] + ux * mid + nx * out, a[1] + uz * mid + nz * out];
              boat = { ...k, x: bx, z: bz, yaw: Math.atan2(nx, nz) };
            }
            slips.push({ id, dock: r.dock, cls, boat, x: a[0] + ux * mid + nx * edge, z: a[1] + uz * mid + nz * edge, nx, nz });
          }
          prev = s;
          if (fingers++ % FINGER_LADDER_EVERY === FINGER_LADDER_EVERY / 2) tips.push({ x: fx + nx * (c.finger / 2), z: fz + nz * (c.finger / 2), nx, nz, top: DECK_TOP });
        }
      }
    }
  }
  // More fingers fit than the real basin's slips: the spaces past MARINA_SLIPS_MAX (picked by hash, spread over every
  // dock) stay empty water between their fingers.
  if (slips.length > MARINA_SLIPS_MAX) {
    const keep = new Set([...slips].sort((a, b) => hashId(a.id, 31) - hashId(b.id, 31)).slice(0, MARINA_SLIPS_MAX));
    for (let i = slips.length - 1; i >= 0; i--) if (!keep.has(slips[i]!)) slips.splice(i, 1);
  }
  const berths = pickBerths(slips, slabs, entrance);
  const boats = slips.flatMap((s) => (s.boat ? [s.boat] : []));
  boats.push(...southPointeBoats());
  const ladders = [...endLadders(runs, slabs, landings, fuel), ...tips];
  return { slabs, slips, boats, landings, piles, lamps, fuel, ladders, berths };
}

/** Distance (m) from (x, z) to a slab's footprint, a rectangle (0 inside it). */
export function slabDistance(s: Pick<MarinaSlab, 'x0' | 'z0' | 'x1' | 'z1' | 'width'>, x: number, z: number): number {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1e-9;
  const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
  const along = (x - s.x0) * ux + (z - s.z0) * uz;
  const across = Math.abs(-(x - s.x0) * uz + (z - s.z0) * ux);
  return Math.hypot(Math.max(0, -along, along - len), Math.max(0, across - s.width / 2));
}

/**
 * The two boats players can take: the cruiser and the speedboat in the large slips on the basin's inner docks with the
 * shortest clear run out to the entrance (a straight line from the slip's mouth, BERTH_CLEAR from every deck and moored
 * hull, over water). Those slips lose their instanced boat. Deterministic: the layout's own geometry, nothing else.
 */
function pickBerths(slips: MarinaSlip[], slabs: readonly MarinaSlab[], entrance: { x: number; z: number }): MarinaBerth[] {
  const decks = slabs.filter((s) => s.kind !== 'gangway');
  const hulls = slips.flatMap((s) => (s.boat ? [s.boat] : []));
  const reach = DOCK_WIDTH / 2 + SLIP_CLASSES.large.finger + 4;
  const mouth = (slip: MarinaSlip): [number, number] => [slip.x + slip.nx * reach, slip.z + slip.nz * reach];
  const runOf = (slip: MarinaSlip): number => {
    const [mx, mz] = mouth(slip);
    return Math.hypot(entrance.x - mx, entrance.z - mz);
  };
  // Nearest first (ties by id), checked until two are clear.
  const order = slips
    .filter((slip) => slip.cls === 'large' && slip.dock !== OUTER_DOCK)
    .map((slip) => ({ slip, run: runOf(slip) }))
    .sort((a, b) => a.run - b.run || (a.slip.id < b.slip.id ? -1 : 1));
  const candidates: { slip: MarinaSlip; run: number }[] = [];
  for (const c of order) {
    if (candidates.length === MIAMI_BOAT_IDS.length) break;
    const [mx, mz] = mouth(c.slip);
    let clear = true;
    // (From BERTH_CLEAR out of the mouth: the neighbours' sterns stand a little past the fingers' tips.)
    for (let d = BERTH_CLEAR; d <= c.run && clear; d += 2) {
      const [x, z] = [mx + ((entrance.x - mx) * d) / c.run, mz + ((entrance.z - mz) * d) / c.run];
      if (onLand(x, z) || decks.some((s) => slabDistance(s, x, z) < BERTH_CLEAR)) clear = false;
      else if (hulls.some((b) => Math.hypot(b.x - x, b.z - z) - MOORED_HULLS[b.model].halfLength * b.scale < BERTH_CLEAR)) clear = false;
    }
    if (clear) candidates.push(c);
  }
  return candidates.slice(0, MIAMI_BOAT_IDS.length).map(({ slip }, i) => {
    const model = MIAMI_BOAT_MODELS[i]!;
    const out = BERTH_OFF + BERTH_HULLS[model]!.halfLength;
    slip.boat = null;
    slip.berth = true;
    // Bow out along the slip (the vehicle's forward is (-sin yaw, -cos yaw)).
    return { id: MIAMI_BOAT_IDS[i]!, slip: slip.id, model, x: slip.x + slip.nx * out, z: slip.z + slip.nz * out, yaw: Math.atan2(-slip.nx, -slip.nz) };
  });
}

/**
 * A ladder at each dock run's open end (not where it meets the wall, another deck or the land), and one on the fuel
 * head's outer face: the deck's edge there, facing the water.
 */
function endLadders(runs: readonly Run[], slabs: readonly MarinaSlab[], landings: readonly MarinaLanding[], fuel: MarinaLayout['fuel']): DockLadder[] {
  const out: DockLadder[] = [];
  const decks = slabs.filter((s) => s.kind !== 'gangway');
  const open = (x: number, z: number, own: MarinaSlab | null): boolean => !onLand(x, z) && !decks.some((s) => s !== own && slabDistance(s, x, z) < 1.2);
  for (const r of runs) {
    for (const [end, prev] of [[r.pts[0]!, r.pts[1]!], [r.pts[r.pts.length - 1]!, r.pts[r.pts.length - 2]!]] as const) {
      if (landings.some((l) => Math.hypot(l.x - end[0], l.z - end[1]) < GANGWAY_OUT + 1)) continue;
      const len = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
      const [nx, nz] = [(end[0] - prev[0]) / len, (end[1] - prev[1]) / len];
      // The slab this end is on: its own; anything else within reach of the water off it is another deck.
      const at = (x: number, z: number, p: readonly [number, number]) => x === p[0] && z === p[1];
      const own = decks.find((s) => s.kind === 'dock' && ((at(s.x0, s.z0, end) && at(s.x1, s.z1, prev)) || (at(s.x1, s.z1, end) && at(s.x0, s.z0, prev)))) ?? null;
      if (!open(end[0] + nx * 1.5, end[1] + nz * 1.5, own) || !open(end[0] + nx * 0.4, end[1] + nz * 0.4, own)) continue;
      out.push({ x: end[0], z: end[1], nx, nz, top: DECK_TOP });
    }
  }
  if (fuel) {
    // The head's face away from its dock (the dock's own direction).
    const [nx, nz] = [Math.sin(fuel.yaw), Math.cos(fuel.yaw)];
    out.push({ x: fuel.x + nx * (FUEL_HEAD.depth / 2), z: fuel.z + nz * (FUEL_HEAD.depth / 2), nx, nz, top: DECK_TOP });
  }
  return out;
}

/**
 * Boats at anchor off South Pointe Park on the Government Cut side: off the park's southern shore, 45 to 75 m out, where
 * the water is (estimate: kept within 80 m of the shore so the channel's middle stays clear for #1506's lanes).
 */
export function southPointeBoats(): MarinaBoat[] {
  const park = SOUTH_POINTE_OUTLINE.map(world);
  let [west, east] = [Infinity, -Infinity];
  for (const p of park) [west, east] = [Math.min(west, p[0]), Math.max(east, p[0])];
  const out: MarinaBoat[] = [];
  for (let k = 0; k < 10 && out.length < 7; k++) {
    const x = west + ((k + 0.5) / 10) * (east - west);
    // The park's southern edge at this x: the largest z of its outline's crossings.
    let shore = -Infinity;
    for (let i = 0; i < park.length; i++) {
      const [a, b] = [park[i]!, park[(i + 1) % park.length]!];
      if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) continue;
      shore = Math.max(shore, a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
    }
    if (!Number.isFinite(shore)) continue;
    const id = `south-pointe:${k}`;
    const z = shore + 45 + hashId(id, 19) * 30;
    if (onLand(x, z) || onLand(x, z - 8) || onLand(x, z + 8)) continue;
    const yaw = (hashId(id, 23) - 0.5) * 1.2 + Math.PI / 2;
    out.push(slipBoat(id, hashId(id, 29) < 0.5 ? 'large' : 'small', x, z, yaw));
    const b = out[out.length - 1]!;
    out[out.length - 1] = { ...b, x, z, yaw };
  }
  return out;
}

/** A boat's or a deck's keel-to-top box under the water: its bottom (game y), deep enough for any hull's keel. */
const BLOCK_FOOT = WATER_LEVEL - 1.6;

/**
 * The marina's colliders as zone boxes (CROSSING_BOX numbers each), grouped by the Miami tile they stand in: every deck,
 * finger and gangway a ground box (stood on), its top on the slab's top; under each deck, finger and the fuel head a box
 * solid to vehicles only, from below a keel up to the deck (a driven boat stops at a dock's edge, where a swimmer passes
 * under it); and each moored boat's hull, keel to gunwale (solid: a driven boat, a swimmer and a shot meet it).
 */
export function marinaPieces(layout = marinaLayout()): readonly ZonePiece[] {
  /** Each collider: its CROSSING_BOX numbers, whether it's solid to vehicles only, its box's centre and reach. */
  const byTile = new Map<number, { nums: number[]; vehicle: boolean; x: number; z: number; r: number }[]>();
  const add = (nums: number[], vehicle: boolean, x: number, z: number, r: number) => {
    const { tx, tz } = tileAt(x, z);
    const key = tileKey(tx, tz);
    let list = byTile.get(key);
    if (!list) byTile.set(key, (list = []));
    list.push({ nums, vehicle, x, z, r });
  };
  for (const s of layout.slabs) {
    const [cx, cz] = [(s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2];
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    if (len < 0.05) continue;
    const yaw = Math.atan2(s.x1 - s.x0, s.z1 - s.z0);
    // q = qy(yaw) * qx(pitch): the slab's length along its own z; a gangway pitched up toward end 1 by its rise.
    const pitch = -Math.atan2(s.rise, len);
    const [hy, hp] = [yaw / 2, pitch / 2];
    const [cy, sy, cp, sp] = [Math.cos(hy), Math.sin(hy), Math.cos(hp), Math.sin(hp)];
    const midTop = s.top - s.rise / 2;
    const half = Math.hypot(len, s.rise) / 2;
    add([cx, midTop - DECK_THICK / 2, cz, s.width / 2, DECK_THICK / 2, half, cy * sp, sy * cp, -sy * sp, cy * cp, 1], false, cx, cz, half + s.width);
    if (s.kind === 'gangway') continue;
    // Under the deck, to the slab's bottom: boats stop at its edge.
    const bottom = s.top - DECK_THICK;
    add([cx, (BLOCK_FOOT + bottom) / 2, cz, s.width / 2, (bottom - BLOCK_FOOT) / 2, half, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), 0], true, cx, cz, half + s.width);
  }
  for (const b of layout.boats) {
    const h = MOORED_HULLS[b.model];
    const [hl, hb] = [h.halfLength * b.scale, h.halfBeam * b.scale];
    const top = WATER_LEVEL + h.freeboard * b.scale;
    add([b.x, (b.y + top) / 2, b.z, hb, (top - b.y) / 2, hl, 0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2), 0], false, b.x, b.z, hl + hb);
  }
  // A tile's colliders in pieces of at most PIECE_BOXES (in the order made: a dock's deck, its blocker and its fingers
  // together), so a fill call's budget is never overrun by much.
  const pieces: ZonePiece[] = [];
  for (const [tile, list] of byTile) {
    for (let i = 0; i < list.length; i += PIECE_BOXES) {
      const part = list.slice(i, i + PIECE_BOXES);
      const [ground, vehicle] = [part.filter((c) => !c.vehicle), part.filter((c) => c.vehicle)];
      pieces.push({
        west: Math.min(...part.map((c) => c.x - c.r)),
        east: Math.max(...part.map((c) => c.x + c.r)),
        north: Math.min(...part.map((c) => c.z - c.r)),
        south: Math.max(...part.map((c) => c.z + c.r)),
        cost: part.length,
        ...(ground.length ? { boxes: Float32Array.from(ground.flatMap((c) => c.nums)) } : {}),
        ...(vehicle.length ? { vehicleBoxes: Float32Array.from(vehicle.flatMap((c) => c.nums)) } : {}),
        tile,
      });
    }
  }
  return pieces;
}

/** Colliders a marina piece holds at most (fillZone's budget counts a piece whole). */
export const PIECE_BOXES = 40;
