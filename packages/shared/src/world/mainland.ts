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

const { west, east, north, south } = MAINLAND_BOUNDS;
export const MAINLAND_ROADS: Road[] = [
  ...AVENUES_X.map((at): Road => ({ axis: 'ns', at, width: ROAD_WIDTH, from: north, to: south })),
  ...STREETS_Z.map((at): Road => ({ axis: 'ew', at, width: ROAD_WIDTH, from: west, to: east })),
];

/**
 * Blocks between the sidewalks: columns x -76..-46, -30..-8, 8..24 (east of avenue 32 is the
 * bayfront promenade); rows z -37..-17, -1..19, 35..53, plus thin strips at the north and south edges.
 */
export const MAINLAND_BUILDINGS: Footprint[] = [
  // West column.
  { id: 'tower-w1', kind: 'tower', x: -67, z: -27, w: 14, d: 18, h: 22 },
  { id: 'tower-w2', kind: 'tower', x: -52, z: -27, w: 12, d: 18, h: 28 },
  { id: 'club', kind: 'club', name: 'Club Lucero', x: -67, z: 10, w: 14, d: 16, h: 10 },
  { id: 'apartments-w', kind: 'apartments', x: -52, z: 9, w: 12, d: 18, h: 18 },
  // The tower stands back from the street (z 36..45) to leave the valet forecourt in front of it (z 45..53).
  { id: 'casino', kind: 'casino', name: 'Palma de Sal', x: -62, z: 40.5, w: 24, d: 9, h: 40 },
  // Between avenues -38 and 0.
  { id: 'hero-maravela', kind: 'hero', name: 'Hotel Maravela', x: -19, z: -27, w: 20, d: 18, h: 42 },
  { id: 'apartments-c1', kind: 'apartments', x: -25, z: 9, w: 10, d: 18, h: 24 },
  { id: 'tower-c1', kind: 'tower', x: -13, z: 9, w: 10, d: 18, h: 30 },
  { id: 'bank', kind: 'bank', name: 'Biscayne Mutual Bank', x: -19, z: 40.5, w: 18, d: 11, h: 16 },
  { id: 'shops-c1', kind: 'storefront', x: -19, z: 50, w: 20, d: 6, h: 8 },
  // Between avenues 0 and 32. The café stands on its corner with a plaza to the north.
  { id: 'hero-810', kind: 'hero', name: '810 Brickell', x: 16, z: -27, w: 14, d: 18, h: 38 },
  { id: 'cafe', kind: 'cafe', name: 'Mangle Café', x: 16, z: 13, w: 14, d: 12, h: 6, destructible: true },
  { id: 'tower-c2', kind: 'tower', x: 16, z: 44, w: 16, d: 16, h: 20 },
  // South strip, along the water.
  { id: 'shops-s2', kind: 'storefront', x: -58, z: 72.5, w: 20, d: 7, h: 9 },
  { id: 'shops-s1', kind: 'storefront', x: -19, z: 72.5, w: 20, d: 7, h: 8 },
  { id: 'garage', kind: 'garage', name: 'Bayfront Motor Works', x: 17, z: 72.5, w: 14, d: 7, h: 7 },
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
