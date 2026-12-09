import type { StaticBox } from '../casino/geometry';
import type { Pit } from '../leisure/beach-club';
import { STRIP_BEACHWALK, STRIP_TOWERS, STRIP_X, towerEast } from './the-strip';

/**
 * The Strip's pool decks (docs/PLAN.md, "Isla Larga barrier island"): every tower has its pool on the ocean side, as
 * Miami Beach's hotels and condos do, between the tower's east face and the beachwalk. The deck is the land's paving
 * (ground-zones.ts keeps the lawn off it); the pool is a pit cut into the land's ground slab (physics.ts) with a water
 * surface, entry treads at its west end, a waist-deep shallow end and a deep end you swim in (pools.ts SWIM_POOLS).
 * The loungers, umbrellas, palms and beds round it are in the Strip's dressing (strip-dressing.ts).
 */

export interface StripPool {
  /** The tower it belongs to. */
  tower: string;
  /** The paved deck round the pool. */
  deck: { west: number; east: number; north: number; south: number };
  pit: Pit;
  /** The water's height. */
  surface: number;
}

/** The deck's top (the land's paving, y 0), the water a little below it. */
const SURFACE = -0.12;
/** Entry treads at the west end: count, run and rise. */
const TREADS = 3;
const TREAD_RUN = 0.45;
const TREAD_RISE = 0.3;
/** The shallow end's floor and length, then the deep end's floor (deep enough to swim: swim.ts SWIM_DRAFT 1.25). */
const SHALLOW = -1.15;
const SHALLOW_RUN = 7;
const DEEP = -2.3;
/** The slope from the shallow to the deep end, as two more steps. */
const STEP_RUN = 1.2;

/** Deck sizes and pool sizes per tower (x along the island's width, z along its length), varied tower by tower. */
const POOL_SIZES: readonly (readonly [number, number, number])[] = [
  [25, 10, -2], [22, 9, 3], [28, 11, 0], [24, 10, -3], [30, 12, 1], [26, 9, 2],
  [23, 10, -1], [27, 11, 3], [29, 12, -2], [24, 9, 0], [26, 11, 2], [22, 10, -3],
];

const DECK_EAST = STRIP_X.dune - STRIP_BEACHWALK - 4;

export const STRIP_POOLS: readonly StripPool[] = STRIP_TOWERS.map((t, i) => {
  const [len, wid, dz] = POOL_SIZES[i % POOL_SIZES.length]!;
  // Each deck from its own tower's (or podium's) terrace to the beachwalk's planting, the pool in the middle of it.
  const deckWest = towerEast(t) + 5;
  const cx = (deckWest + DECK_EAST) / 2;
  const cz = t.z + dz;
  return {
    tower: t.id,
    deck: { west: deckWest, east: DECK_EAST, north: cz - wid / 2 - 9, south: cz + wid / 2 + 9 },
    pit: { west: cx - len / 2, east: cx + len / 2, north: cz - wid / 2, south: cz + wid / 2, floor: DEEP },
    surface: SURFACE,
  };
});

/** The pool's floor from west to east as bands (west and east edges in x, each one's top). */
export function stripPoolBands(pool: StripPool): { west: number; east: number; top: number }[] {
  const out: { west: number; east: number; top: number }[] = [];
  let x = pool.pit.west;
  const band = (run: number, top: number) => {
    out.push({ west: x, east: x + run, top });
    x += run;
  };
  for (let i = 1; i <= TREADS; i++) band(TREAD_RUN, -i * TREAD_RISE);
  band(SHALLOW_RUN, SHALLOW);
  band(STEP_RUN, SHALLOW + (DEEP - SHALLOW) / 3);
  band(STEP_RUN, SHALLOW + ((DEEP - SHALLOW) * 2) / 3);
  band(pool.pit.east - x, DEEP);
  return out;
}

/** The floor's height at x inside the pool. */
export function stripPoolFloor(pool: StripPool, x: number): number {
  for (const b of stripPoolBands(pool)) if (x < b.east) return b.top;
  return DEEP;
}

/** The floor and treads as colliders (walkers stand on them, swimmers float over them: physics.ts poolFloors). */
export function stripPoolFloors(pool: StripPool): StaticBox[] {
  const p = pool.pit;
  return stripPoolBands(pool).map((b) => ({ x: (b.west + b.east) / 2, y: (DEEP - 0.5 + b.top) / 2, z: (p.north + p.south) / 2, hx: (b.east - b.west) / 2, hy: (b.top - (DEEP - 0.5)) / 2, hz: (p.south - p.north) / 2 }));
}

/** The pit's walls below the land's slab (a metre deep), down past the deep end's floor, so nobody slips out under it. */
export function stripPoolWalls(pool: StripPool): StaticBox[] {
  const { west: w, east: e, north: n, south: s } = pool.pit;
  const box = (west: number, east: number, north: number, south: number): StaticBox => ({ x: (west + east) / 2, y: (DEEP - 0.5 - 1) / 2, z: (north + south) / 2, hx: (east - west) / 2, hy: (-1 - (DEEP - 0.5)) / 2, hz: (south - north) / 2 });
  return [box(w - 0.5, w, n - 0.5, s + 0.5), box(e, e + 0.5, n - 0.5, s + 0.5), box(w, e, n - 0.5, n), box(w, e, s, s + 0.5)];
}
