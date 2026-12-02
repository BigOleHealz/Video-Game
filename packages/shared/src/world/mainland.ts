import { curbLamps, type BlockLayout, type Footprint, type Land, type Road } from './block';

/**
 * The Brickell mainland, from reference/map/world-map.json: three avenues (x -38, 0, 32) and four
 * streets (z -45, -9, 27, 61) inside x -76..43, z -60..76. The causeway to Harbor Key leaves the
 * north edge on avenue 0. The spawn faces the Mangle Café across street 27.
 */
export const ROAD_WIDTH = 10;
export const SIDEWALK = 3;
export const MAINLAND_BOUNDS = { west: -76, east: 43, north: -60, south: 76 };
export const AVENUES_X = [-38, 0, 32];
export const STREETS_Z = [-45, -9, 27, 61];

const { west, north } = MAINLAND_BOUNDS;
const HALF = ROAD_WIDTH / 2;
/**
 * No road runs into the bay. The outer avenues end at the north and south streets' far kerbs (T-junctions), and
 * the streets at avenue 32's far kerb, leaving the east promenade and the south shopfronts to people on foot.
 * Avenue 0 carries on north onto the causeway. West, streets 27 and 61 carry on onto Palma de Sal's quay;
 * streets -45 and -9 end in cul-de-sacs short of the west seawall.
 */
const AVENUE_TOP = STREETS_Z[0]! - HALF;
const AVENUE_FOOT = STREETS_Z[STREETS_Z.length - 1]! + HALF;
const STREET_END = AVENUES_X[AVENUES_X.length - 1]! + HALF;
/** Where the west cul-de-sacs stop: 2 m of pavement to the seawall. */
const CUL_DE_SAC_END = west + 2;
// Lamps keep the spacing they had when the roads ran shore to shore (lampAnchor).
export const MAINLAND_ROADS: Road[] = [
  ...AVENUES_X.map((at): Road => ({ axis: 'ns', at, width: ROAD_WIDTH, from: at === 0 ? north : AVENUE_TOP, to: AVENUE_FOOT, lampAnchor: north + 10 })),
  ...STREETS_Z.map((at, i): Road => (i < 2
    ? { axis: 'ew', at, width: ROAD_WIDTH, from: CUL_DE_SAC_END, to: STREET_END, culDeSac: 'from', lampAnchor: west + 10 }
    : { axis: 'ew', at, width: ROAD_WIDTH, from: west, to: STREET_END })),
];

/**
 * Blocks between the sidewalks: columns x -76..-46, -30..-8, 8..24 (east of avenue 32 is the
 * bayfront promenade); rows z -37..-17, -1..19, 35..53, plus thin strips at the north and south edges.
 */
export const MAINLAND_BUILDINGS: Footprint[] = [
  // West column.
  { id: 'tower-w1', kind: 'tower', x: -67, z: -27, w: 14, d: 18, h: 22, destructible: true },
  { id: 'tower-w2', kind: 'tower', x: -52, z: -27, w: 12, d: 18, h: 28, destructible: true },
  { id: 'club', kind: 'club', name: 'Club Lucero', x: -67, z: 10, w: 14, d: 16, h: 10, open: true, unbreakableGlass: true },
  { id: 'apartments-w', kind: 'apartments', x: -52, z: 9, w: 12, d: 18, h: 18, destructible: true },
  // Between avenues -38 and 0.
  { id: 'hero-maravela', kind: 'hero', name: 'Hotel Maravela', x: -19, z: -27, w: 20, d: 18, h: 42, destructible: true },
  { id: 'apartments-c1', kind: 'apartments', x: -25, z: 9, w: 10, d: 18, h: 24, destructible: true },
  { id: 'tower-c1', kind: 'tower', x: -13, z: 9, w: 10, d: 18, h: 30, destructible: true },
  { id: 'biscayne-tower', kind: 'bank', name: 'Biscayne Mutual Tower', x: -19, z: 40.5, w: 18, d: 11, h: 16 },
  { id: 'shops-c1', kind: 'storefront', x: -19, z: 50, w: 20, d: 6, h: 8, destructible: true },
  // Between avenues 0 and 32. The café stands on its corner with a plaza to the north.
  { id: 'hero-810', kind: 'hero', name: '810 Brickell', x: 16, z: -27, w: 14, d: 18, h: 38, destructible: true },
  { id: 'cafe', kind: 'cafe', name: 'Mangle Café', x: 16, z: 13, w: 14, d: 12, h: 6, destructible: true },
  { id: 'tower-c2', kind: 'tower', x: 16, z: 44, w: 16, d: 16, h: 20, destructible: true },
  // South strip, along the water.
  { id: 'shops-s2', kind: 'storefront', x: -58, z: 72.5, w: 20, d: 7, h: 9, destructible: true },
  { id: 'shops-s1', kind: 'storefront', x: -19, z: 72.5, w: 20, d: 7, h: 8, destructible: true },
  { id: 'garage', kind: 'garage', name: 'Bayfront Motor Works', x: 17, z: 72.5, w: 14, d: 7, h: 7, destructible: true },
];

export const MAINLAND_LAND: Land = { name: 'Brickell mainland', kind: 'land', ...MAINLAND_BOUNDS };

/** The mainland on its own (tests and tools); the game plays on CITY, which joins the islands to it. */
export const MAINLAND: BlockLayout = {
  bounds: MAINLAND_BOUNDS,
  lands: [MAINLAND_LAND],
  roads: MAINLAND_ROADS,
  sidewalk: SIDEWALK,
  buildings: MAINLAND_BUILDINGS,
  // On the east sidewalk of avenue 0, facing up the avenue (-Z) at the café across the street.
  spawn: { x: ROAD_WIDTH / 2 + 1.5, z: 36, yaw: 0 },
  // The Cheetah, parked at the east curb just behind the spawn, nose north.
  vehicles: [{ x: 2.5, z: 46, yaw: 0 }],
  lamps: curbLamps(MAINLAND_ROADS, MAINLAND_BUILDINGS),
};
