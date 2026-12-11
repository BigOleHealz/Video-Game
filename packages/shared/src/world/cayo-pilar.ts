import type { Land, Road } from './block';
import { FORT_CENTRE, FORT_MOAT, FORT_ROAD_END_Z } from './fort-boomer';
import { regionCoast, type FarRegion } from './regions';

/**
 * Cayo Pilar: the island off the mainland's east shore whose ground the Isla Larga highway passes over on piers,
 * ported from the brother's fork (docs/PLAN.md, "Port the brother's airport, Mudshark Tunnel, Cayo Pilar and Fort
 * Boomer"). Large, with many streets, buildings of all sizes and plenty of room under the highway for the camp: about
 * 680 m east-west and up to 570 m north-south. A natural island like Isla Larga (kind 'isle'): grass at street level inside the coast and a beach
 * all round shelving into the bay.
 *
 * The highway crosses it held at +12 (isla-highway.ts), and three streets pass under the deck: the end streets either
 * side and the middle avenue, where the ramps come down (a diamond: airport-interchange.ts). Between them the
 * strip under the deck is open ground, more than half a kilometre of it. A frontage street runs along each side of the
 * highway; the avenues run from them out to the shore streets, and the island's south-east lobe (east of the airport)
 * has a loop of its own. Every end is a T or a corner into another, so traffic loops with no dead end. The airport's
 * drawbridge leaves from the south shore (AIRPORT_SPUR_X), from a T on the south shore street.
 *
 * Its coast keeps the width of a beach and 40 m of water from its neighbours: the debris-field dive site's containers
 * off the plateau's edge (the north-west shore stays 48 m from them, so their seabed is the deep's as before), the
 * Mudshark Tunnel's portal island to the west and the airport island to the south; and 100 m of water from Palm Cay's
 * south-west horn, so the north-east corner is pulled back from where the brother drew it.
 */

export const CAYO_PILAR_NAME = 'Cayo Pilar';

/** The crossing's centre line (z), isla-larga.ts CROSSING_Z (not imported: isla-larga.ts imports this module; a test checks they agree). */
export const PILAR_CROSSING_Z = -9;
const CROSSING = PILAR_CROSSING_Z;

/**
 * The coast's corners, before the seeded splits make it wander. The edge leaving a point with a third value has that
 * roughness: the north-west shore by the dive site's containers and the south shore where the airport's drawbridge
 * lands (x 650..720) stay straight.
 */
const DRAWN: readonly (readonly [number, number] | readonly [number, number, number])[] = [
  // The north shore, west to east: past the dive site, a bulge north, then east, turning south-east well short of
  // Palm Cay's horn.
  [325, -80], [372, -112, 0], [455, -170],
  // Fort Boomer's headland (fort-boomer.ts), north of avenue 500's end: room for the fort, its moat and a margin of grass.
  [440, -215], [446, -265], [482, -292], [520, -295], [548, -270], [556, -232],
  [585, -215], [650, -212], [760, -212], [870, -205],
  [895, -170],
  // The east shore and the south-east lobe east of the airport.
  [930, -125], [960, -90], [985, -60], [985, 40], [978, 120], [970, 200], [955, 280], [915, 320], [860, 315], [838, 270], [835, 200],
  // The south shore along the airport's channel, the drawbridge's landing straight.
  [815, 163], [722, 158, 0], [648, 158], [560, 152], [470, 146], [400, 140],
  // The west shore, facing the mainland.
  [345, 125], [310, 80], [305, 20], [318, -45],
];

/**
 * Each drawn edge's key for its seeded wander: the headland's seven new edges (from the corner at index 2, where three
 * edges were) take keys of their own, and every edge before or after keeps the key it had, so the rest of the coast
 * wanders as it always did.
 */
const HEADLAND_AT = 2;
const HEADLAND_EDGES = 7;
const REPLACED_EDGES = 3;
const EDGE_KEYS: readonly number[] = DRAWN.map((_, n) => (n < HEADLAND_AT ? n : n < HEADLAND_AT + HEADLAND_EDGES ? 1000 + n : n - HEADLAND_EDGES + REPLACED_EDGES));

/** The island's shoreline, closed, counter-clockwise in x/z, about 6 m between points. */
export const CAYO_PILAR_OUTLINE: readonly (readonly [number, number])[] = regionCoast(
  { outline: DRAWN, rough: 0.04, seed: 0x9_11a } as unknown as FarRegion,
  6,
  EDGE_KEYS,
);

const xs = CAYO_PILAR_OUTLINE.map((p) => p[0]);
const zs = CAYO_PILAR_OUTLINE.map((p) => p[1]);

/** The island as a land: an isle, its bounds the outline's box. */
export const CAYO_PILAR: Land = {
  name: CAYO_PILAR_NAME,
  kind: 'isle',
  west: Math.min(...xs),
  east: Math.max(...xs),
  north: Math.min(...zs),
  south: Math.max(...zs),
  outline: CAYO_PILAR_OUTLINE,
  // Fort Boomer's moat, let into the headland's ground (fort-boomer.ts).
  basin: FORT_MOAT,
};

/** Every street on the island is a 10 m two-laner. */
export const PILAR_STREET_WIDTH = 10;
/**
 * The east-west streets (z), north to south: the far north street (across the bulge), the north street, the frontage
 * streets either side of the highway (far enough out from the deck's edges, z -24 and 6, to leave room beside it for
 * the ramps), the south street, the south shore street, and the south-east lobe's two.
 */
export const PILAR_ST_FAR_NORTH = -165;
export const PILAR_ST_NORTH = -105;
export const PILAR_FRONTAGE_NORTH = CROSSING - 38;
export const PILAR_FRONTAGE_SOUTH = CROSSING + 38;
export const PILAR_ST_SOUTH = 80;
export const PILAR_ST_SHORE = 125;
export const PILAR_LOBE_STREETS: readonly number[] = [160, 230];
/**
 * The streets that pass under the highway (x): the end streets closing the frontage streets' ends, and the middle
 * avenue, where the ramps come down either side (the diamond: airport-interchange.ts). Only these cross under; elsewhere the
 * ramps run low beside the deck.
 */
export const PILAR_END_WEST = 362;
export const PILAR_END_EAST = 930;
export const PILAR_MIDDLE = 646;
export const PILAR_UNDERPASSES: readonly number[] = [PILAR_END_WEST, PILAR_MIDDLE, PILAR_END_EAST];
/**
 * The avenues (x), west to east, the middle one among them. The middle avenue runs from the far north street to the
 * south shore street under the highway; each other avenue comes in two halves, out from the frontage streets.
 */
export const PILAR_AVENUES: readonly number[] = [425, 500, 580, PILAR_MIDDLE, 715, 790, 860];

const W = PILAR_STREET_WIDTH;
const H = W / 2;
/** Where each avenue's north half starts and south half ends (z): the street it Ts into. */
const NORTH_END: Record<number, number> = { 425: PILAR_ST_NORTH, 500: PILAR_ST_FAR_NORTH, 580: PILAR_ST_FAR_NORTH, 715: PILAR_ST_FAR_NORTH, 790: PILAR_ST_FAR_NORTH, 860: PILAR_ST_FAR_NORTH };
const SOUTH_END: Record<number, number> = { 425: PILAR_ST_SOUTH, 500: PILAR_ST_SHORE, 580: PILAR_ST_SHORE, 715: PILAR_ST_SHORE, 790: PILAR_ST_SHORE, 860: PILAR_LOBE_STREETS[1]! };
const [LOBE_N, LOBE_S] = PILAR_LOBE_STREETS as [number, number];

const STREETS: readonly Road[] = [
  // The frontage streets, the island's spine either side of the highway, from end street to end street.
  { axis: 'ew', at: PILAR_FRONTAGE_NORTH, width: W, from: PILAR_END_WEST - H, to: PILAR_END_EAST + H },
  { axis: 'ew', at: PILAR_FRONTAGE_SOUTH, width: W, from: PILAR_END_WEST - H, to: PILAR_END_EAST + H },
  // The end streets, under the highway: the west one from the north frontage street to the south street, the east one
  // from the north street down into the south-east lobe.
  { axis: 'ns', at: PILAR_END_WEST, width: W, from: PILAR_FRONTAGE_NORTH - H, to: PILAR_ST_SOUTH + H, underpass: true },
  { axis: 'ns', at: PILAR_END_EAST, width: W, from: PILAR_ST_NORTH - H, to: LOBE_S + H, underpass: true },
  // The middle avenue, far north street to south shore street, under the highway.
  { axis: 'ns', at: PILAR_MIDDLE, width: W, from: PILAR_ST_FAR_NORTH - H, to: PILAR_ST_SHORE + H, underpass: true },
  // The east-west streets.
  { axis: 'ew', at: PILAR_ST_FAR_NORTH, width: W, from: 500 - H, to: 860 + H },
  { axis: 'ew', at: PILAR_ST_NORTH, width: W, from: 425 - H, to: PILAR_END_EAST + H },
  { axis: 'ew', at: PILAR_ST_SOUTH, width: W, from: PILAR_END_WEST - H, to: PILAR_END_EAST + H },
  { axis: 'ew', at: PILAR_ST_SHORE, width: W, from: 500 - H, to: 790 + H },
  { axis: 'ew', at: LOBE_N, width: W, from: 860 - H, to: PILAR_END_EAST + H },
  { axis: 'ew', at: LOBE_S, width: W, from: 860 - H, to: PILAR_END_EAST + H },
  // The other avenues, each in two halves: out north from the north frontage street, out south from the south one.
  ...PILAR_AVENUES.filter((x) => x !== PILAR_MIDDLE).flatMap((x): Road[] => [
    { axis: 'ns', at: x, width: W, from: NORTH_END[x]! - H, to: PILAR_FRONTAGE_NORTH + H },
    { axis: 'ns', at: x, width: W, from: PILAR_FRONTAGE_SOUTH - H, to: SOUTH_END[x]! + H },
  ]),
];
/**
 * The road to Fort Boomer: avenue 500 carried on north from the far north street up the headland to a turning circle
 * across the moat from the gate (fort-boomer.ts). A dead end, fronting nothing.
 */
export const FORT_ROAD: Road = { axis: 'ns', at: FORT_CENTRE.x, width: W, from: FORT_ROAD_END_Z, to: PILAR_ST_FAR_NORTH + H, culDeSac: 'from' };

/** The island's streets; each fronts only the buildings it runs past (block.ts `frontsAlong`). */
export const CAYO_PILAR_ROADS: readonly Road[] = [...STREETS.map((r) => ({ ...r, frontsAlong: true })), FORT_ROAD];

/** The strip under the highway's deck (z), edge to edge (its 24.2 m: isla-highway.ts HIGHWAY_WIDTH): the streets cross it, and the camp lives in it. */
export const UNDER_DECK = { north: CROSSING - 12.1, south: CROSSING + 12.1 } as const;

/** Every land and road the island adds (after the others, so nothing earlier moves its index). */
export const CAYO_PILAR_LANDS: readonly Land[] = [CAYO_PILAR];
