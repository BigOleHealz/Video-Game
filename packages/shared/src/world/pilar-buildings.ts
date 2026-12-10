import { createRng, type Rng } from '../rng';
import { FORT_CENTRE, FORT_ROAD_END_Z } from './fort-boomer';
import { CUL_DE_SAC_RADIUS, insideLand, polygonDistance, type Footprint, type FootprintKind, type Road } from './block';
import {
  CAYO_PILAR,
  CAYO_PILAR_ROADS,
  PILAR_FRONTAGE_NORTH,
  PILAR_FRONTAGE_SOUTH,
  PILAR_LOBE_STREETS,
  PILAR_MIDDLE,
  PILAR_ST_NORTH,
  PILAR_ST_SOUTH,
  PILAR_STREET_WIDTH,
} from './cayo-pilar';
import { AIRPORT_ROADS } from './isla-larga';
import { SIDEWALK } from './mainland';

/**
 * Cayo Pilar's buildings (docs/FORK-ROADMAP.md, line F4): the island's town, lots cut along its streets' frontages so
 * they follow the streets if those move. Every size: a few apartment blocks and office towers downtown round the middle
 * avenue either side of the highway, shops, cafés and garages along the frontage streets and the main cross streets,
 * and detached houses out on the shore streets and the south-east lobe.
 *
 * They are plain kit buildings (not walk-in, not destructible): the kit draws their facades from the footprint and the
 * street they face (kit-plan.ts), each is one box collider, and they stream by cell like the city's. Nothing stands in
 * the strip between the frontage streets: the highway, its ramps and the camps under it keep all of that.
 *
 * Seeded, so the server and every client lay out the same town.
 */

/** Room kept clear for other things on the island: Ephue Bank's lot on avenue 500 (its own thread's), with a margin. */
export const PILAR_RESERVED: readonly { west: number; east: number; north: number; south: number }[] = [
  { west: 465, east: 498, north: 38, south: 69 },
  // Fort Boomer's headland and the turning circle at the end of its road (fort-boomer.ts): open ground to the moat.
  { west: 470, east: 530, north: FORT_CENTRE.z - 60, south: FORT_ROAD_END_Z + 2 * CUL_DE_SAC_RADIUS - 3 },
];

/** From a street's centre line to the face of a building on it: half the street, the sidewalk, and a little apron. */
const FRONT = PILAR_STREET_WIDTH / 2 + SIDEWALK + 0.5;
/** Least gap from a building to the shore (inside the coast; the beach is outside it). */
const SHORE_CLEARANCE = 8;
/** Least gap between two buildings' walls (back to back, side by side or round a corner). */
const CLEARANCE = 2;
/** The strip (z) the highway, its ramps and the camps keep: from the north frontage street's far sidewalk to the south one's. */
const HIGHWAY_STRIP = { north: PILAR_FRONTAGE_NORTH + FRONT - 0.5, south: PILAR_FRONTAGE_SOUTH - FRONT + 0.5 } as const;
/** The airliners approach over the south-east lobe (the runway runs east-west south of it): only low houses there. */
const LOBE_NORTH = PILAR_LOBE_STREETS[0]! - FRONT - 20;
const LOBE_WEST = 820;
/** The airport spur off the south street, over the drawbridge (a road of the airport's, not the island's). */
const SPUR: Road = AIRPORT_ROADS[0]!;

/** What a street's lots are for. */
type District = 'downtown' | 'main' | 'homes';

interface Plan {
  kind: FootprintKind;
  /** Frontage, depth and roof height, each as [least, most]. */
  w: readonly [number, number];
  d: readonly [number, number];
  h: readonly [number, number];
  /** Gap to the next lot along the street, [least, most]. */
  gap: readonly [number, number];
}

const PLANS: Record<string, Plan> = {
  house: { kind: 'house', w: [10, 13], d: [10, 12], h: [6.5, 7.5], gap: [4, 7] },
  shop: { kind: 'storefront', w: [12, 22], d: [12, 18], h: [7, 12], gap: [2, 4] },
  cafe: { kind: 'cafe', w: [12, 14], d: [10, 12], h: [6, 6.5], gap: [3, 5] },
  garage: { kind: 'garage', w: [14, 18], d: [10, 14], h: [7, 8], gap: [3, 5] },
  apartments: { kind: 'apartments', w: [14, 20], d: [14, 20], h: [12, 24], gap: [3, 6] },
  tower: { kind: 'tower', w: [15, 20], d: [15, 20], h: [26, 44], gap: [4, 8] },
};

/** Which plan a lot gets, by its district: weights over PLANS' keys. */
const MIX: Record<District, readonly (readonly [string, number])[]> = {
  downtown: [['tower', 3], ['apartments', 3], ['shop', 3], ['cafe', 1]],
  main: [['shop', 5], ['cafe', 2], ['garage', 2], ['apartments', 2]],
  homes: [['house', 8], ['apartments', 1], ['shop', 1]],
};

const pick = (rng: Rng, mix: readonly (readonly [string, number])[]): Plan => {
  let r = rng.next() * mix.reduce((n, [, w]) => n + w, 0);
  for (const [key, w] of mix) if ((r -= w) < 0) return PLANS[key]!;
  return PLANS[mix[0]![0]]!;
};
const between = (rng: Rng, [a, b]: readonly [number, number]): number => a + rng.next() * (b - a);
/** Half-metre steps, so the kit's modules sit evenly and the numbers stay readable. */
const half = (v: number): number => Math.round(v * 2) / 2;

/** The district a road's lots belong to, at the point `along` it. */
function district(r: Road, along: number): District {
  const x = r.axis === 'ns' ? r.at : along;
  const z = r.axis === 'ew' ? r.at : along;
  const nearMiddle = Math.abs(x - PILAR_MIDDLE) < 110;
  if (nearMiddle && z > PILAR_ST_NORTH - 10 && z < PILAR_ST_SOUTH + 10) return 'downtown';
  if (z > LOBE_NORTH && x > LOBE_WEST) return 'homes';
  if (r.axis === 'ew' && (r.at === PILAR_FRONTAGE_NORTH || r.at === PILAR_FRONTAGE_SOUTH || r.at === PILAR_ST_NORTH || r.at === PILAR_ST_SOUTH)) return 'main';
  if (r.axis === 'ns' && r.at === PILAR_MIDDLE) return 'main';
  return 'homes';
}

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const overlaps = (a: Rect, b: Rect, pad = 0): boolean => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;

/** A road and its sidewalks, as a rectangle. */
const corridor = (r: Road): Rect => {
  const half = r.width / 2 + SIDEWALK;
  return r.axis === 'ew' ? { x0: r.from, x1: r.to, z0: r.at - half, z1: r.at + half } : { x0: r.at - half, x1: r.at + half, z0: r.from, z1: r.to };
};

/** Whether a lot is on the island's grass, clear of the shore. */
function onIsland(b: Rect): boolean {
  const pts: [number, number][] = [];
  for (const fx of [0, 0.5, 1]) for (const fz of [0, 0.5, 1]) pts.push([b.x0 + (b.x1 - b.x0) * fx, b.z0 + (b.z1 - b.z0) * fz]);
  return pts.every(([x, z]) => insideLand(CAYO_PILAR, x, z) && polygonDistance(CAYO_PILAR.outline!, x, z) < -SHORE_CLEARANCE);
}

function layOut(): Footprint[] {
  const rng = createRng(0x9_b1d);
  const roads = [...CAYO_PILAR_ROADS, SPUR];
  const corridors = roads.map(corridor);
  const placed: Rect[] = [];
  const out: Footprint[] = [];
  const fits = (b: Rect, low: boolean): boolean =>
    onIsland(b) &&
    !(b.z1 > HIGHWAY_STRIP.north && b.z0 < HIGHWAY_STRIP.south) &&
    !corridors.some((c) => overlaps(b, c, 0.4)) &&
    !PILAR_RESERVED.some((r) => overlaps(b, { x0: r.west, x1: r.east, z0: r.north, z1: r.south })) &&
    !placed.some((p) => overlaps(b, p, CLEARANCE)) &&
    (low || b.z1 < LOBE_NORTH || b.x1 < LOBE_WEST);
  for (const r of CAYO_PILAR_ROADS) {
    for (const side of [-1, 1] as const) {
      let at = r.from + 1;
      while (at < r.to - 8) {
        const d = district(r, at);
        const plan = pick(rng, MIX[d]);
        const w = half(between(rng, plan.w));
        const depth = half(between(rng, plan.d));
        const h = half(between(rng, plan.h));
        const near = r.at + side * FRONT;
        const far = near + side * depth;
        const [a0, a1] = [at, at + w];
        const [c0, c1] = [Math.min(near, far), Math.max(near, far)];
        const rect: Rect = r.axis === 'ew' ? { x0: a0, x1: a1, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: a0, z1: a1 };
        if (a1 <= r.to && fits(rect, h <= 8)) {
          placed.push(rect);
          out.push({
            id: `pilar-${out.length}`,
            kind: plan.kind,
            x: (rect.x0 + rect.x1) / 2,
            z: (rect.z0 + rect.z1) / 2,
            w: rect.x1 - rect.x0,
            d: rect.z1 - rect.z0,
            h,
          });
          at = a1 + half(between(rng, plan.gap));
        } else at += 3;
      }
    }
  }
  return out;
}

/** Every building on Cayo Pilar, appended after the city's (so no earlier building's index, and pane ids, move). */
export const PILAR_BUILDINGS: readonly Footprint[] = layOut();

