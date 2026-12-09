import type { Footprint, Land, Road } from './block';

/**
 * The Strip (docs/PLAN.md, "Isla Larga barrier island"): the barrier island's middle, from North Point (z -2380) south to
 * where the Deco District will start (z -1050). Built second, from the top down.
 *
 * The island itself is natural ground: North Point's isle (north-point.ts) runs on south round the Strip, so the coast is
 * one shoreline from the north tip down, with a curving Atlantic beach and its fore-dune on the east and an irregular
 * bay shore of points and coves on the west, as Miami Beach's is from the air. The Strip's built blocks are made land
 * standing on that isle (CayDef.made): one flat block between each pair of cross streets, its bay edge set back where
 * the bay comes in, so the bay shore between them wanders while the streets stay a grid.
 *
 * - **Bay Road** (x 4680): estates on the bay side of it, their gardens running down to the shore; where the bay cuts
 *   in deepest (the cove between the fourth and fifth streets) it runs along the water as a palm promenade instead.
 * - **The middle blocks** between Bay Road and Atlantic Avenue: low-rise condos, a few storeys, facing either avenue.
 * - **Atlantic Avenue** (x 4775): the towers and hotels east of it, their pool decks between them and the beachwalk.
 * - **The beach**: the beachwalk paving at the towers' feet, the boardwalk's band of sand (made, flat), then the isle's
 *   own fore-dune and the open beach, as wide as the coast makes it (70 to 120 m).
 *
 * Until the Deco District joins it to Isla Larga's town, its south end is a beach on open water and it is reached by
 * boat or air, as North Point is.
 */

/** The Strip's ends (z): North Point's park, and where the Deco District will begin. */
export const STRIP_NORTH = -2380;
export const STRIP_SOUTH = -1050;

/**
 * Its extent across (x): the furthest the bay shore reaches west, the made blocks' east edge (the beachwalk's), and the
 * furthest the Atlantic shore reaches east. A box round the Strip for anything that needs one (streets, lamps, dressing).
 */
export const STRIP_X = { bay: 4535, dune: 4905, sea: 5080 } as const;
/** The east edge of the boardwalk's band of made sand, where the isle's dunes begin. */
export const STRIP_SAND_EAST = 4950;

/** The paved beachwalk along the made blocks' east edge, where the boardwalk and the beach paths come ashore (m). */
export const STRIP_BEACHWALK = 8;

/** Bay Road and Atlantic Avenue: Isla Larga's two avenues (isla-larga.ts AV_WEST, AV_EAST) carried north. */
export const BAY_ROAD_X = 4680;
export const ATLANTIC_AVE_X = 4775;
const STREET = 10;

/**
 * The cross streets (z), south to north, at uneven spacings as a real grid's are (155 to 215 m): each runs from Bay Road
 * to Atlantic Avenue. The first and last run along the Strip's ends, so both avenues end in a T.
 */
export const STRIP_STREETS: readonly number[] = [-1062, -1248, -1455, -1610, -1820, -2035, -2210, -2368];

/**
 * The made blocks: one per stretch between cross streets (south to north), from its bay edge (x) to the beachwalk. The bay
 * edges step in and out with the shore: a point pushes out where the bay edge is far west, a cove comes in where it is
 * far east (the fourth block's 4664 leaves only a promenade west of Bay Road, on the deepest cove).
 */
const BLOCK_EDGES: readonly number[] = [STRIP_SOUTH, -1248, -1455, -1610, -1820, -2035, -2210, STRIP_NORTH];
const BLOCK_WEST: readonly number[] = [4606, 4630, 4600, 4664, 4610, 4625, 4612];
export const STRIP_BLOCKS: readonly Land[] = BLOCK_WEST.map((west, i) => ({
  name: i === 0 ? 'The Strip' : `The Strip block ${i + 1}`,
  kind: 'land',
  far: true,
  west,
  east: STRIP_X.dune,
  north: BLOCK_EDGES[i + 1]!,
  south: BLOCK_EDGES[i]!,
}));
/** The boardwalk's band: flat made sand the length of the Strip east of the beachwalk, the dunes beyond it. */
export const STRIP_BEACH: Land = { name: 'Strip beach', kind: 'sand', far: true, west: STRIP_X.dune, east: STRIP_SAND_EAST, north: STRIP_NORTH, south: STRIP_SOUTH };

/**
 * Where the boardwalk's access ramps come down (z), south to north (strip-works.ts BOARDWALK_ACCESS): in the gaps between
 * the towers, at uneven spacings, each with a path cut through the fore-dune to the open beach (north-point.ts).
 */
export const STRIP_ACCESS: readonly number[] = [-1182, -1355, -1600, -1830, -2045, -2196];

/** Every land the Strip adds to the city (after every other land, so no earlier land's index moves). */
export const STRIP_LANDS: readonly Land[] = [...STRIP_BLOCKS, STRIP_BEACH];
/**
 * The made ground the Strip stands on North Point's isle (north-point.ts NORTH_POINT.made). The beach's band is not: the
 * isle's own ground draws it, flat at street level (NORTH_POINT.made.flat), so the beach is one sand.
 */
export const STRIP_MADE: readonly Land[] = STRIP_BLOCKS;

const north = STRIP_STREETS[STRIP_STREETS.length - 1]!;
const south = STRIP_STREETS[0]!;
export const STRIP_ROADS: readonly Road[] = [
  { axis: 'ns', at: BAY_ROAD_X, width: STREET, from: north - STREET / 2, to: south + STREET / 2 },
  { axis: 'ns', at: ATLANTIC_AVE_X, width: STREET, from: north - STREET / 2, to: south + STREET / 2 },
  ...STRIP_STREETS.map((z): Road => ({ axis: 'ew', at: z, width: STREET, from: BAY_ROAD_X - STREET / 2, to: ATLANTIC_AVE_X + STREET / 2 })),
];

/**
 * The Strip's towers and hotels along the beach side of Atlantic Avenue, broadside to the street and end-on to the sea as
 * Collins Avenue's are (every flat gets the ocean), each with its pool deck between it and the beachwalk. No two alike:
 * long low hotels and tall thin slabs, a squat point tower, some set well back behind a forecourt, some on a podium
 * that fills the lot to the pavement, with low-rise motels and gaps between them, so the skyline from the bay steps
 * and breaks rather than repeating.
 *
 * They don't break: a destructible tower is cut into chunks storey by storey, and a dozen of these would be some 65,000
 * chunks (the whole city today is about 10,500), past the chunk ids' 16 bits and many times over the room's open-time
 * budget (server rebuilds.test). They stand like the casino, solid, until destruction can load them lazily.
 */
type Look = 'condo' | 'glass' | string;
interface Tower {
  z: number;
  /** West face (x): how far back from Atlantic Avenue's pavement it stands. */
  west: number;
  /** Depth across the island (x) and length along it (z), roof height. */
  w: number;
  d: number;
  h: number;
  look: Look;
  /** A podium in front of it filling the lot out to Atlantic Avenue's pavement: its west face, length and height. */
  podium?: { west: number; d: number; h: number };
}
const TOWERS: readonly Tower[] = [
  // Block 1: a long twelve-storey resort hotel set back behind its forecourt.
  { z: -1130, west: 4800, w: 24, d: 64, h: 46, look: 'Hotel Solmar' },
  // Block 2: a tall balcony slab on a podium at the pavement, and a glass point tower.
  { z: -1300, west: 4806, w: 22, d: 38, h: 112, look: 'condo', podium: { west: 4788, d: 58, h: 11 } },
  { z: -1404, west: 4794, w: 30, d: 30, h: 138, look: 'glass' },
  // Block 3: a low, very long hotel the length of the block.
  { z: -1532, west: 4790, w: 22, d: 82, h: 38, look: 'Hotel Arenal' },
  // Block 4: a mid-rise balcony condo, then (past a motel) the Strip's tallest, a slim glass tower.
  { z: -1662, west: 4798, w: 24, d: 46, h: 84, look: 'condo' },
  { z: -1790, west: 4810, w: 26, d: 28, h: 152, look: 'glass' },
  // Block 5: a broad, plain twenty-storey condo slab, and a glass tower on a podium.
  { z: -1880, west: 4792, w: 22, d: 54, h: 66, look: 'condo' },
  { z: -1985, west: 4812, w: 26, d: 34, h: 122, look: 'glass', podium: { west: 4788, d: 48, h: 14 } },
  // Block 6: the big hotel, broad and tall.
  { z: -2120, west: 4796, w: 28, d: 58, h: 92, look: 'Hotel Coral Reef' },
  // Block 7: a balcony condo near the park.
  { z: -2262, west: 4802, w: 24, d: 38, h: 100, look: 'condo' },
];
const kindOf = (look: Look): Footprint['kind'] => (look === 'condo' ? 'apartments' : look === 'glass' ? 'tower' : 'hero');
export const STRIP_TOWERS: readonly Footprint[] = TOWERS.map((t, i) => ({
  id: `strip-tower-${i + 1}`,
  // The kit's looks (kit-plan.ts styleFor): 'apartments' is the balcony facade, a 'hero' named Hotel the Deco hotel,
  // a tall 'tower' glass.
  kind: kindOf(t.look),
  ...(t.look !== 'condo' && t.look !== 'glass' ? { name: t.look } : {}),
  x: t.west + t.w / 2,
  z: t.z,
  w: t.w,
  d: t.d,
  h: t.h,
  front: 'w',
}));
/**
 * The towers' podiums: a few storeys of lobby, shops and parking in front of a tower, from its west face out to Atlantic
 * Avenue's pavement and longer than the tower along the street, so the tower rises set back behind it.
 */
export const STRIP_PODIUMS: readonly Footprint[] = TOWERS.flatMap((t, i) => {
  if (!t.podium) return [];
  const w = t.west - t.podium.west;
  return [{ id: `strip-podium-${i + 1}`, kind: 'apartments' as const, x: t.podium.west + w / 2, z: t.z, w, d: t.podium.d, h: t.podium.h, front: 'w' as const }];
});
/** A tower's east face (where its pool deck begins). */
export function towerEast(t: Footprint): number {
  return t.x + t.w / 2;
}

/**
 * Low-rise motels and apartment houses between the towers on the beach side (MiMo walk-ups of three to five storeys),
 * end-on to the avenue: (z, west face, depth, length, height).
 */
const MOTELS: readonly (readonly [number, number, number, number, number])[] = [
  [-1214, 4786, 22, 34, 13], [-1735, 4788, 30, 26, 16], [-2330, 4790, 24, 40, 18],
];
export const STRIP_MOTELS: readonly Footprint[] = MOTELS.map(([z, west, w, d, h], i) => ({ id: `strip-motel-${i + 1}`, kind: 'apartments', x: west + w / 2, z, w, d, h, front: 'w' }));

/**
 * Bay Road's waterfront estates: Mediterranean and modern villas on the bay side of Bay Road, each behind a front garden,
 * its back lawn running down to the shore, as Miami Beach's Bayshore and Sunset Islands houses do. Lots vary as real
 * ones do: a few big mansions on deep lots, smaller houses between, a gap here and there. Each (z, depth across the
 * shore, length along it, roof height, front setback from Bay Road's pavement). Solid like the towers (whole streets of
 * walk-in houses would cost the room's open-time budget too), with the gardens planted by the Strip's dressing.
 */
const ESTATES: readonly (readonly [number, number, number, number, number])[] = [
  // Block 1 (bay edge 4606).
  [-1094, 20, 24, 9, 12], [-1140, 16, 18, 8, 9], [-1196, 26, 32, 11, 16], [-1230, 15, 16, 7, 8],
  // Block 2 (4630: a shallow lot on the cove).
  [-1280, 14, 20, 8, 7], [-1336, 16, 26, 9, 8], [-1392, 15, 18, 8, 9], [-1432, 14, 16, 7, 7],
  // Block 3 (4600: the point, the deepest lots).
  [-1490, 24, 34, 11, 14], [-1556, 20, 22, 9, 18], [-1592, 16, 18, 8, 10],
  // Block 4 is the promenade on the cove: no houses.
  // Block 5 (4610).
  [-1846, 18, 22, 9, 10], [-1898, 28, 30, 10, 15], [-1962, 16, 20, 8, 9], [-2010, 20, 24, 9, 12],
  // Block 6 (4625).
  [-2062, 16, 20, 8, 8], [-2118, 20, 30, 10, 10], [-2176, 15, 18, 8, 8],
  // Block 7 (4612).
  [-2236, 22, 26, 10, 12], [-2288, 17, 20, 8, 9], [-2340, 24, 28, 11, 14],
];
/** Bay Road's west pavement's back edge (x): the estates' front gardens begin here. */
const BAY_ROAD_BACK = BAY_ROAD_X - STREET / 2 - 3;
export const STRIP_ESTATES: readonly Footprint[] = ESTATES.map(([z, d, w, h, setback], i) => ({
  id: `strip-estate-${i + 1}`,
  kind: 'house',
  x: BAY_ROAD_BACK - setback - d / 2,
  z,
  // The footprint's x is across the shore (the house's depth), z along it.
  w: d,
  d: w,
  h,
  front: 'e',
}));

/**
 * Low-rise condos on the middle blocks between Bay Road and Atlantic Avenue, two to six storeys, some facing either
 * avenue, gaps for their car parks and gardens: (z, centre x, depth, length, height, front).
 */
const FLATS: readonly (readonly [number, number, number, number, number, 'w' | 'e'])[] = [
  [-1098, 4704, 20, 34, 12, 'w'], [-1150, 4752, 22, 44, 18, 'e'], [-1206, 4702, 18, 28, 9, 'w'],
  [-1290, 4708, 26, 30, 15, 'w'], [-1318, 4754, 18, 24, 7, 'e'], [-1384, 4703, 16, 40, 21, 'w'], [-1420, 4750, 22, 32, 12, 'e'],
  [-1494, 4752, 20, 50, 9, 'e'], [-1560, 4705, 22, 26, 15, 'w'],
  [-1652, 4702, 18, 36, 12, 'w'], [-1700, 4752, 22, 28, 18, 'e'], [-1776, 4706, 24, 30, 9, 'w'],
  [-1864, 4750, 20, 36, 15, 'e'], [-1930, 4704, 20, 44, 12, 'w'], [-1996, 4754, 16, 26, 7, 'e'],
  [-2080, 4703, 18, 30, 18, 'w'], [-2150, 4751, 22, 40, 12, 'e'],
  [-2250, 4706, 24, 34, 9, 'w'], [-2318, 4752, 20, 30, 15, 'e'],
];
export const STRIP_FLATS: readonly Footprint[] = FLATS.map(([z, x, w, d, h, front], i) => ({
  id: `strip-flats-${i + 1}`,
  kind: 'apartments',
  x,
  z,
  w,
  d,
  h,
  front,
}));

/** Every building the Strip adds (after every other building, so no earlier building's index moves). */
export const STRIP_BUILDINGS: readonly Footprint[] = [...STRIP_TOWERS, ...STRIP_PODIUMS, ...STRIP_MOTELS, ...STRIP_ESTATES, ...STRIP_FLATS];
