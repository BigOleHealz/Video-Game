import { curbLamps, landBounds, type BlockLayout, type Footprint, type Land, type Road } from './block';
import { MAINLAND, MAINLAND_BUILDINGS, MAINLAND_LAND, MAINLAND_ROADS, ROAD_WIDTH, SIDEWALK } from './mainland';

/**
 * The causeway and Harbor Key, from reference/map/world-map.json, joined to the mainland.
 *
 * The causeway is a 20 m deck (x -10..10) carrying avenue 0 north from the mainland's edge at z -60 to Harbor Key's
 * south shore at z -152. Its drawbridge stays down until the yacht that needs it exists.
 *
 * Harbor Key (x -61..38, z -280..-152) is a ring of waterfront streets (x -53 and 30, z -160 and -272) with avenue 0
 * up the middle and a cross street at z -216. Its sand beach runs along the east shore out to x 76. From the old
 * game: an Art Deco "South Beach" stretch on the avenue, four timber houses, the two Harbor Key Market halls, Pelican
 * Fuel on the north shore, and the Beach Club on the sand. Courts and the skate park are open ground for now.
 */
export const CAUSEWAY: Land = { name: 'Causeway', kind: 'bridge', west: -10, east: 10, north: -152, south: -60 };
export const HARBOR_KEY: Land = { name: 'Harbor Key', kind: 'land', west: -61, east: 38, north: -280, south: -152 };
export const HARBOR_BEACH: Land = { name: 'Harbor Key beach', kind: 'sand', west: 38, east: 76, north: -280, south: -152 };

export const HARBOR_STREETS_Z = [-272, -216, -160];
export const HARBOR_AVENUES_X = [-53, 30];

const { west, east, north, south } = HARBOR_KEY;

const HARBOR_ROADS: Road[] = [
  ...HARBOR_AVENUES_X.map((at): Road => ({ axis: 'ns', at, width: ROAD_WIDTH, from: north, to: south })),
  ...HARBOR_STREETS_Z.map((at): Road => ({ axis: 'ew', at, width: ROAD_WIDTH, from: west, to: east })),
];

/**
 * Blocks between the sidewalks: columns x -45..-8 and 8..22; rows z -264..-224 and -208..-168. The beach east of the
 * east waterfront street is open sand.
 */
const HARBOR_BUILDINGS: Footprint[] = [
  // North-west: Pelican Fuel's shop with its forecourt on the north shore street, and two timber houses.
  { id: 'pelican-fuel', kind: 'fuel', name: 'Pelican Fuel', x: -40, z: -258, w: 10, d: 8, h: 6 },
  { id: 'house-1', kind: 'house', x: -38, z: -233, w: 12, d: 10, h: 7 },
  { id: 'house-2', kind: 'house', x: -21, z: -233, w: 12, d: 10, h: 7 },
  // South-west: two more houses, and the Deco stretch along the avenue's west side.
  { id: 'house-3', kind: 'house', x: -38, z: -197, w: 12, d: 12, h: 7 },
  { id: 'house-4', kind: 'house', x: -38, z: -178, w: 12, d: 12, h: 7 },
  { id: 'deco-w1', kind: 'storefront', name: 'Ocean Deco', x: -17, z: -198, w: 16, d: 18, h: 12 },
  { id: 'deco-w2', kind: 'storefront', x: -17, z: -177, w: 16, d: 16, h: 14 },
  // East of the avenue: Deco shops to the north, the market halls to the south.
  { id: 'deco-e1', kind: 'storefront', x: 15, z: -253, w: 14, d: 18, h: 12 },
  { id: 'deco-e2', kind: 'storefront', x: 15, z: -233, w: 14, d: 14, h: 10 },
  { id: 'market-1', kind: 'market', name: 'Harbor Key Market', x: 15, z: -198, w: 14, d: 18, h: 8 },
  { id: 'market-2', kind: 'market', x: 15, z: -177, w: 14, d: 16, h: 8 },
  // On the sand.
  { id: 'beach-club', kind: 'beachclub', name: 'Harbor Key Beach Club', x: 52, z: -204, w: 18, d: 22, h: 6 },
];

/** Avenue 0 runs unbroken from Harbor Key's north shore, over the causeway, to the mainland's south edge. */
const AVENUE_0: Road = { axis: 'ns', at: 0, width: ROAD_WIDTH, from: north, to: MAINLAND_LAND.south };

const ROADS: Road[] = [...MAINLAND_ROADS.filter((r) => !(r.axis === 'ns' && r.at === 0)), AVENUE_0, ...HARBOR_ROADS];
const BUILDINGS: Footprint[] = [...MAINLAND_BUILDINGS, ...HARBOR_BUILDINGS];
const LANDS: Land[] = [MAINLAND_LAND, CAUSEWAY, HARBOR_KEY, HARBOR_BEACH];

/** The playable world: the mainland, the causeway and Harbor Key. */
export const CITY: BlockLayout = {
  bounds: landBounds(LANDS),
  lands: LANDS,
  roads: ROADS,
  sidewalk: SIDEWALK,
  buildings: BUILDINGS,
  spawn: MAINLAND.spawn,
  vehicles: MAINLAND.vehicles,
  // Two cruisers moored port side to the mainland's seawall: one off the east promenade (bow north),
  // one off the south shore by the garage (bow east).
  boats: [
    { x: 45.4, z: 30, yaw: 0 },
    { x: 20, z: 78.4, yaw: -Math.PI / 2 },
  ],
  lamps: curbLamps(ROADS, BUILDINGS),
};
