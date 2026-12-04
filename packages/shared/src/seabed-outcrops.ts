import { createRng } from './rng';
import type { WallRock } from './drop-off-rocks';
import { treasureSpots } from './reef';
import { CoralKind, REEF_SITES, WRECKS } from './reefs';
import { BAY_BOUNDS, SHELF_BOUNDS, DEEP_WRECK_SITE, inBay, onLandOrWall, outsideShelf, POCKET_ZONE, seabedY, WATER_LEVEL } from './water';
import { nearArches } from './sea-arches';
import { inDebrisFootprint, PLANE } from './debris-field';
import { nearVents } from './vents';
import { nearGarden } from './gardens';
import type { Land } from './world/block';

/** Something growing on or round an outcrop: a sea fan, a sea rod or a tube sponge, drawn like the reef's own. */
export interface OutcropGrowth {
  kind: CoralKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

/** The rocks and the life on them, across the open floor between the reefs. */
export interface Outcrops {
  rocks: WallRock[];
  growth: OutcropGrowth[];
}

/** Metres between the candidate spots an outcrop may sit at (one per cell, jittered inside it). */
const OUTCROP_CELL = 30;
/** The shallowest floor (m) an outcrop sits on: its rocks stay well under a boat's keel and off the beaches. */
const MIN_DEPTH = 5;
/** No rock's top comes closer to the surface than this (m). */
const TOP_CLEARANCE = 2.6;
/** How far out from the plateau's edge the drop-off's own rocks reach (shared wallRocks): outcrops start past them. */
const WALL_BAND = 90;
/** Out past this (m beyond the plateau's edge) outcrops thin out: the far floor is dark, few swim there. */
const FAR = 360;

/** The sea's east wall before the bay was widened for the eastern islands (water.ts BAY_BOUNDS): see `cells` below. */
const FIRST_EAST = 452;
/** A new outcrop on the plateau stands at least this far (m) in from its edge. */
const EDGE_ROOM = 8;
/** Metres from (x, z) in to the plateau's nearest edge (negative outside it). */
const insideShelf = (x: number, z: number): number => Math.min(x - SHELF_BOUNDS.west, SHELF_BOUNDS.east - x, z - SHELF_BOUNDS.north, SHELF_BOUNDS.south - z);

/** Odds a cell gets an outcrop: on the bay's plateau floor, on the deep floor past the wall, and out on the far floor. */
const ODDS_PLATEAU = 0.5;
const ODDS_DEEP = 0.42;
const ODDS_FAR = 0.14;
/** Odds a plateau cell with no outcrop gets a scatter of stones, and the shallowest floor one lies on (m). */
const SCATTER_ODDS = 0.6;
const SCATTER_DEPTH = 2.6;

const cache = new WeakMap<readonly Land[], Outcrops>();

/**
 * Rock outcrops scattered over the open seabed between the reefs, so the bay floor and the deep floor past the
 * drop-off aren't bare sand: each a weathered boulder or two bedded in the sand, smaller stones and rubble round it,
 * and sea fans, sea rods and tube sponges growing on it (sparser and plainer than the reefs, which stay the
 * highlight). Seeded, so every client and the server place the same; built once per lands array.
 *
 * Kept clear of the reefs, the wrecks, the treasure, the shipwreck spot saved past the drop-off, the drop-off's own
 * rocks, the lands, bridges and beaches, and the pocket rooms. The big rocks are solid to swimmers (shared rockTopY).
 */
export function seabedOutcrops(lands: readonly Land[]): Outcrops {
  const cached = cache.get(lands);
  if (cached) return cached;
  const rng = createRng(0x5eab);
  const rocks: WallRock[] = [];
  const growth: OutcropGrowth[] = [];
  const treasure = treasureSpots(lands);
  const { west, east, north, south } = BAY_BOUNDS;
  const depthAt = (x: number, z: number) => WATER_LEVEL - seabedY(lands, x, z);
  const clear = (x: number, z: number, minDepth = MIN_DEPTH): boolean => {
    if (!inBay(x, z, 12)) return false;
    const k = POCKET_ZONE;
    if (x > k.west - 20 && x < k.east + 20 && z > k.north - 20 && z < k.south + 20) return false;
    if (onLandOrWall(lands, x, z, 14)) return false;
    const out = outsideShelf(x, z);
    // The drop-off's own band (its lip, wall and fallen boulders) has rocks enough.
    if (out > 0 && out < WALL_BAND) return false;
    for (const s of REEF_SITES) if (Math.hypot(s.x - x, s.z - z) < s.radius + 14) return false;
    for (const w of WRECKS) if (Math.hypot(w.x - x, w.z - z) < 24) return false;
    if (Math.hypot(DEEP_WRECK_SITE.x - x, DEEP_WRECK_SITE.z - z) < DEEP_WRECK_SITE.radius + 20) return false;
    if (nearArches(x, z, 10)) return false;
    if (inDebrisFootprint(x, z, 6) || Math.hypot(x - PLANE.x, z - PLANE.z) < 14) return false;
    if (nearVents(x, z, 8) || nearGarden(x, z, 4)) return false;
    for (const t of treasure) if (Math.hypot(t.x - x, t.z - z) < 8) return false;
    return depthAt(x, z) >= minDepth;
  };
  const rock = (x: number, z: number, sx: number, sy: number, sz: number, bed: number) => {
    const floor = seabedY(lands, x, z);
    // Never close under the surface, whatever the roll.
    const room = (WATER_LEVEL - TOP_CLEARANCE - floor) / (0.6 - bed);
    const k = Math.min(1, room / sy);
    const r = { x, y: floor - sy * k * bed, z, sx: sx * k, sy: sy * k, sz: sz * k, yaw: rng.next() * Math.PI * 2, tilt: (rng.next() - 0.5) * 0.35 };
    // (In the shallows a stone shrunk to nothing is left out.)
    if (k > 0.35) rocks.push(r);
    return r;
  };
  // The cells the bay had before its east wall moved out (to FIRST_EAST) are rolled first, in their old order from the
  // old seed, so every outcrop west of there is where it always was; the new columns east of them follow, from a seed
  // of their own. On the widened plateau a new outcrop also keeps EDGE_ROOM back from the edge, so none of its stones
  // spills onto the drop-off's lip.
  const cells = (r: typeof rng, from: number, to: number, edgeRoom: number) => {
    for (let cz = Math.floor(north / OUTCROP_CELL); cz * OUTCROP_CELL < south; cz++) {
      for (let cx = from; cx * OUTCROP_CELL < to; cx++) {
        // Every cell draws the same number of rolls whatever it decides, so one change doesn't reshuffle the rest.
        const roll = r.next();
        const x = (cx + 0.15 + r.next() * 0.7) * OUTCROP_CELL;
        const z = (cz + 0.15 + r.next() * 0.7) * OUTCROP_CELL;
        const seed = (r.next() * 0x7fffffff) | 0;
        const scatterRoll = r.next();
        const out = outsideShelf(x, z);
        if (out <= 0 && insideShelf(x, z) < edgeRoom) continue;
        const odds = out <= 0 ? ODDS_PLATEAU : out < FAR ? ODDS_DEEP : ODDS_FAR;
        if (roll < odds && clear(x, z)) outcrop(x, z, seed, out > 0);
        // Between the outcrops on the plateau (the shallows too), now and then a scatter of stones and shell.
        else if (out <= 0 && scatterRoll < SCATTER_ODDS && clear(x, z, SCATTER_DEPTH)) scatter(x, z, seed);
      }
    }
  };
  const firstNew = Math.ceil(FIRST_EAST / OUTCROP_CELL);
  cells(rng, Math.floor(west / OUTCROP_CELL), Math.min(east, FIRST_EAST), 0);
  if (east > FIRST_EAST) cells(createRng(0x5eab ^ 0xea57), firstNew, east, EDGE_ROOM);

  function scatter(x: number, z: number, seed: number) {
    const r = createRng(seed ^ 0x51ca);
    const n = 4 + r.int(0, 9);
    const spread = 2 + r.next() * 3;
    for (let i = 0; i < n; i++) {
      const a = r.next() * Math.PI * 2;
      const d = Math.sqrt(r.next()) * spread;
      // Mostly fist-sized to knee-high; now and then a stone a swimmer would go round (still below SOLID_ROCK).
      const s = i === 0 ? 0.7 + r.next() * 0.8 : 0.15 + r.next() * 0.45;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (clear(px, pz, SCATTER_DEPTH)) rock(px, pz, s, s * (0.45 + r.next() * 0.4), s * (0.7 + r.next() * 0.4), 0.3);
    }
    if (r.next() < 0.5) {
      const a = r.next() * Math.PI * 2;
      const px = x + Math.cos(a) * 1.2;
      const pz = z + Math.sin(a) * 1.2;
      if (clear(px, pz, SCATTER_DEPTH)) growth.push({ kind: r.next() < 0.5 ? CoralKind.TubeSponge : CoralKind.SeaRod, x: px, y: seabedY(lands, px, pz) - 0.03, z: pz, yaw: r.next() * Math.PI * 2, scale: 0.5 + r.next() * 0.5 });
    }
  }

  function outcrop(x: number, z: number, seed: number, deep: boolean) {
    const r = createRng(seed);
    // The main rock: a low, broad boulder (bigger out on the deep floor), sometimes a pair leaning together.
    const big = (deep ? 3.2 : 2.4) + r.next() * (deep ? 3.2 : 2.2);
    const main = rock(x, z, big * (0.9 + r.next() * 0.5), big * (0.45 + r.next() * 0.3), big * (0.7 + r.next() * 0.4), 0.22);
    const reach = Math.max(main.sx, main.sz) * 0.5;
    if (r.next() < 0.45) {
      const a = r.next() * Math.PI * 2;
      const b = big * (0.5 + r.next() * 0.35);
      const d = reach * (0.7 + r.next() * 0.4);
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (clear(px, pz)) rock(px, pz, b * (0.9 + r.next() * 0.4), b * (0.5 + r.next() * 0.3), b * (0.7 + r.next() * 0.4), 0.22);
    }
    // Stones fallen round it, then rubble and shell in an apron on the sand.
    const stones = 2 + r.int(0, 4);
    for (let i = 0; i < stones; i++) {
      const a = r.next() * Math.PI * 2;
      const d = reach + 0.3 + r.next() * 2.5;
      const s = 0.4 + r.next() * 1.1;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (clear(px, pz)) rock(px, pz, s * (0.9 + r.next() * 0.5), s * (0.5 + r.next() * 0.4), s * (0.7 + r.next() * 0.4), 0.25);
    }
    const rubble = 5 + r.int(0, 8);
    for (let i = 0; i < rubble; i++) {
      const a = r.next() * Math.PI * 2;
      const d = reach + r.next() * 4.5;
      const s = 0.14 + r.next() * 0.3;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (clear(px, pz)) rock(px, pz, s, s * (0.5 + r.next() * 0.4), s * (0.7 + r.next() * 0.4), 0.3);
    }
    // Life: a sea fan or two on top, sea rods and sponges round its foot. Fewer out deep where the light is dimmer.
    const top = main.y + main.sy * 0.36;
    const onTop = r.next() < (deep ? 0.55 : 0.85) ? 1 + r.int(0, 2) : 0;
    for (let i = 0; i < onTop; i++) growth.push({ kind: i === 0 ? CoralKind.SeaFan : CoralKind.TubeSponge, x: x + (r.next() - 0.5) * main.sx * 0.3, y: top, z: z + (r.next() - 0.5) * main.sz * 0.3, yaw: r.next() * Math.PI * 2, scale: 0.8 + r.next() * 0.7 });
    const life = (deep ? 2 : 3) + r.int(0, deep ? 3 : 6);
    for (let i = 0; i < life; i++) {
      const a = r.next() * Math.PI * 2;
      const d = reach * (0.75 + r.next() * 0.35) + r.next() * 1.2;
      const pick = r.next();
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      const kind = pick < 0.35 ? CoralKind.SeaRod : pick < 0.7 ? CoralKind.TubeSponge : CoralKind.SeaFan;
      const scale = kind === CoralKind.SeaRod ? 0.6 + r.next() * 0.6 : 0.7 + r.next() * 0.8;
      if (clear(px, pz)) growth.push({ kind, x: px, y: seabedY(lands, px, pz) - 0.03, z: pz, yaw: r.next() * Math.PI * 2, scale });
    }
  }

  const result = { rocks, growth };
  cache.set(lands, result);
  return result;
}
