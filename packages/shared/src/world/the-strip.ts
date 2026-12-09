import type { Footprint, Land, Road } from './block';

/**
 * The Strip (docs/PLAN.md, "Isla Larga barrier island"): the barrier island's middle, from North Point (z -2380) south to
 * where the Deco District will start (z -1050). Built second, from the top down. Four bands west to east, each a
 * straight-edged land as a made-land island is (the real one was dredged and bulkheaded):
 *
 * - **Bayside** (x 4600..4735): Bay Road down the middle, mansions on the bay and the canal, bulkheads on the bay.
 * - **The canal** (x 4735..4760): an Indian Creek stand-in, 25 m of boat-deep water between seawalls, crossed by the
 *   cross streets on culvert causeways.
 * - **Oceanside** (x 4760..4905): Atlantic Avenue down its west edge, the towers and their pool decks east of it.
 * - **The beach** (x 4905..5035): one broad Atlantic beach, the boardwalk along its dune line.
 *
 * Until the Deco District joins it to Isla Larga's town, its south end is a seawall on open water and it is reached by
 * boat or air, as North Point is.
 */

/** The Strip's ends (z): North Point's south shore, and where the Deco District will begin. */
export const STRIP_NORTH = -2380;
export const STRIP_SOUTH = -1050;

/** The bands' edges (x), west to east. */
export const STRIP_X = { bay: 4600, canalWest: 4735, canalEast: 4760, dune: 4905, sea: 5035 } as const;

/** The paved beachwalk along the Oceanside's east edge, where the boardwalk and the beach paths come ashore (m). */
export const STRIP_BEACHWALK = 8;

/** Bay Road and Atlantic Avenue: Isla Larga's two avenues (isla-larga.ts AV_WEST, AV_EAST) carried north. */
export const BAY_ROAD_X = 4680;
export const ATLANTIC_AVE_X = 4775;
const STREET = 10;

/**
 * The cross streets (z), south to north: each runs from the bay side's west kerb road over a causeway across the canal
 * to Atlantic Avenue. The first and last run along the Strip's ends, so every avenue ends in a T.
 */
export const STRIP_STREETS: readonly number[] = [-1062, -1290, -1520, -1750, -1980, -2200, -2368];
/** The streets that cross the canal on a causeway (z); the others stop at Bay Road. The canal runs between them. */
export const CANAL_CROSSINGS: readonly number[] = [-1062, -1750, -2368];
/** A causeway's width across the canal (m): the street and its sidewalks. */
const CROSSING_WIDTH = 18;

export const STRIP_BAYSIDE: Land = { name: 'The Strip bayside', kind: 'land', far: true, west: STRIP_X.bay, east: STRIP_X.canalWest, north: STRIP_NORTH, south: STRIP_SOUTH };
export const STRIP_OCEANSIDE: Land = { name: 'The Strip', kind: 'land', far: true, west: STRIP_X.canalEast, east: STRIP_X.dune, north: STRIP_NORTH, south: STRIP_SOUTH };
export const STRIP_BEACH: Land = { name: 'Strip beach', kind: 'sand', far: true, west: STRIP_X.dune, east: STRIP_X.sea, north: STRIP_NORTH, south: STRIP_SOUTH };
/** The canal's causeways: made land across it, carrying a cross street. */
export const STRIP_CROSSINGS: readonly Land[] = CANAL_CROSSINGS.map((z, i) => ({
  name: `Canal causeway ${i + 1}`,
  kind: 'land',
  far: true,
  west: STRIP_X.canalWest,
  east: STRIP_X.canalEast,
  // The first and last hold to the Strip's ends.
  north: Math.max(STRIP_NORTH, z - CROSSING_WIDTH / 2),
  south: Math.min(STRIP_SOUTH, z + CROSSING_WIDTH / 2),
}));

/** Every land the Strip adds to the city (after every other land, so no earlier land's index moves). */
export const STRIP_LANDS: readonly Land[] = [STRIP_BAYSIDE, STRIP_OCEANSIDE, STRIP_BEACH, ...STRIP_CROSSINGS];

const north = STRIP_STREETS[STRIP_STREETS.length - 1]!;
const south = STRIP_STREETS[0]!;
export const STRIP_ROADS: readonly Road[] = [
  { axis: 'ns', at: BAY_ROAD_X, width: STREET, from: north - STREET / 2, to: south + STREET / 2 },
  { axis: 'ns', at: ATLANTIC_AVE_X, width: STREET, from: north - STREET / 2, to: south + STREET / 2 },
  ...STRIP_STREETS.map((z): Road => ({ axis: 'ew', at: z, width: STREET, from: BAY_ROAD_X - STREET / 2, to: CANAL_CROSSINGS.includes(z) ? ATLANTIC_AVE_X + STREET / 2 : BAY_ROAD_X + STREET / 2 })),
];

/**
 * The Strip's towers: condo and hotel slabs along the beach side of Atlantic Avenue, broadside to the street and end-on to
 * the sea as Collins Avenue's are (every flat gets the ocean), with their pool decks between them and the beachwalk.
 * 60 to 130 m, spaced a block apart so they read as a skyline from the bay rather than a wall.
 *
 * They don't break: a destructible tower is cut into chunks storey by storey, and twelve of these would be some 65,000
 * chunks (the whole city today is about 10,500), past the chunk ids' 16 bits and eight times over the room's open-time
 * budget (server rebuilds.test). They stand like the casino, solid, until destruction can load them lazily.
 */
const TOWER_X = 4818;
const TOWER_W = 42;
const TOWER_D = 22;
/**
 * Each tower: its z, roof height and look, south to north. A balcony condo (white or pastel stucco with balconies the
 * length of each floor), a Deco-revival hotel (named, with its sign) or a glass condo, mixed so neighbours differ.
 */
type Look = 'condo' | 'glass' | string;
const TOWERS: readonly (readonly [number, number, Look])[] = [
  [-1130, 74, 'Hotel Solmar'], [-1232, 96, 'condo'], [-1330, 66, 'glass'], [-1430, 118, 'condo'], [-1532, 84, 'Hotel Arenal'], [-1640, 130, 'glass'],
  [-1860, 78, 'condo'], [-1960, 104, 'glass'], [-2060, 70, 'Hotel Coral Reef'], [-2160, 92, 'condo'], [-2262, 112, 'glass'], [-2340, 64, 'condo'],
];
export const STRIP_TOWERS: readonly Footprint[] = TOWERS.map(([z, h, look], i) => ({
  id: `strip-tower-${i + 1}`,
  // The kit's looks (kit-plan.ts styleFor): 'apartments' is the balcony facade, a 'hero' named Hotel the Deco hotel,
  // a tall 'tower' glass.
  kind: look === 'condo' ? 'apartments' : look === 'glass' ? 'tower' : 'hero',
  ...(look !== 'condo' && look !== 'glass' ? { name: look } : {}),
  x: TOWER_X,
  z,
  w: TOWER_W,
  d: TOWER_D,
  h,
  front: 'w',
}));

/**
 * Bay Road's waterfront estates: big Mediterranean and modern villas on the bay side of Bay Road, each facing the road
 * across a front garden, its back lawn running down to the bay's seawall, as Miami Beach's Bayshore and Sunset Islands
 * houses do. Each (z, width along the shore, depth, roof height). Solid like the towers (whole streets of walk-in houses
 * would cost the room's open-time budget too), with the gardens planted by the Strip's dressing.
 */
const ESTATES: readonly (readonly [number, number, number, number])[] = [
  [-1100, 24, 18, 9], [-1152, 20, 16, 8], [-1206, 26, 18, 10], [-1262, 22, 17, 8], [-1318, 28, 19, 10], [-1374, 22, 16, 9],
  [-1430, 24, 18, 8], [-1488, 26, 17, 10], [-1546, 21, 16, 8], [-1602, 27, 19, 9], [-1658, 23, 17, 10], [-1714, 25, 18, 8],
  [-1772, 22, 16, 9], [-1828, 28, 19, 10], [-1886, 24, 17, 8], [-1942, 20, 16, 9], [-1998, 26, 18, 10], [-2054, 23, 17, 8],
  [-2110, 27, 19, 9], [-2166, 22, 16, 8], [-2222, 25, 18, 10], [-2278, 24, 17, 9], [-2332, 21, 16, 8],
];
/** The estates' front faces stand this far back from Bay Road's kerb; their backs leave this much lawn to the bay. */
const ESTATE_X = STRIP_X.bay + 30;
export const STRIP_ESTATES: readonly Footprint[] = ESTATES.map(([z, w, d, h], i) => ({
  id: `strip-estate-${i + 1}`,
  kind: 'house',
  x: ESTATE_X + d / 2,
  z,
  // The footprint's x is across the shore (the house's depth), z along it.
  w: d,
  d: w,
  h,
  front: 'e',
}));

/**
 * Low-rise condos between Bay Road and the canal, a few storeys, their backs to the water: two or three to each block
 * between the cross streets, clear of the streets by a front yard.
 */
const FLATS: readonly (readonly [number, number, number])[] = [
  [-1110, 30, 15], [-1176, 40, 18], [-1240, 30, 12], [-1340, 34, 21], [-1408, 30, 15], [-1470, 36, 12],
  [-1572, 32, 18], [-1640, 38, 15], [-1700, 28, 12], [-1802, 34, 15], [-1870, 30, 21], [-1932, 34, 12],
  [-2030, 32, 18], [-2094, 30, 12], [-2152, 34, 15], [-2250, 30, 15], [-2316, 34, 18],
];
const FLATS_X = (BAY_ROAD_X + STREET / 2 + STRIP_X.canalWest) / 2 + 1;
export const STRIP_FLATS: readonly Footprint[] = FLATS.map(([z, d, h], i) => ({
  id: `strip-flats-${i + 1}`,
  kind: 'apartments',
  x: FLATS_X,
  z,
  w: 32,
  d,
  h,
  front: 'w',
}));

/** Every building the Strip adds (after every other building, so no earlier building's index moves). */
export const STRIP_BUILDINGS: readonly Footprint[] = [...STRIP_TOWERS, ...STRIP_ESTATES, ...STRIP_FLATS];
