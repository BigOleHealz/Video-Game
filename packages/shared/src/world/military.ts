import { curbLamps, landBounds, type BlockLayout, type Footprint, type Land, type Road } from './block';
import { CITY, HARBOR_KEY, HARBOR_STREETS_Z } from './city';
import { ROAD_WIDTH } from './mainland';

/**
 * The military island (M5), west of Harbor Key, as in reference/map/world-map.json: a base with a north-south airstrip
 * on its west half, hangars on an apron, barracks, HQ, a control tower, helipads, a motor pool, a fuel farm and a
 * radome, ringed by a fence with watchtowers. Only rooms that ask for it have it (the `military` mode, `?military`):
 * the default rooms play on CITY unchanged.
 *
 * Harbor Key's middle cross street (z -216) carries on west over the Military Bridge, the same elevated bascule
 * bridge as the causeway (bridge.ts), turned to run east-west: 90 m, the shortest length that keeps its ramps within
 * the causeway's grade. It lands at the base's gate and ends at the spine road, which runs the island's length
 * between the airfield and the accommodation and ends in a turning circle at each end. Traffic never drives in: a
 * road with no way on is pruned from its routes (lanes.ts routableLanes).
 *
 * Island x -250..-151 (99 m, inside the bay's west edge at -260), z -328..-122.
 */
export const MILITARY_ISLAND: Land = { name: 'Military island', kind: 'land', west: -250, east: -151, north: -328, south: -122 };
export const MILITARY_BRIDGE: Land = { name: 'Military Bridge', kind: 'bridge', west: -151, east: HARBOR_KEY.west, north: -226, south: -206 };

/** The street the bridge carries: Harbor Key's middle cross street. */
export const BASE_ROAD_Z = HARBOR_STREETS_Z[1]!;
/** The spine road's centre line (x). */
export const SPINE_X = -181;

/** The airstrip: 20 m of asphalt, x -244..-224, with 6 m of grass at each end before the fence. */
export const RUNWAY = { west: -244, east: -224, north: -318, south: -132 } as const;
/** The apron in front of the hangars, joined to the runway's north half by the taxiway. */
export const APRON = { west: -224, east: -208, north: -316, south: -240 } as const;
/** Concrete under the helipads and the control tower, south of the base road. */
export const HELI_APRON = { west: -224, east: -204, north: -210, south: -138 } as const;
/** The motor pool's lot, open to the spine road. */
export const MOTOR_POOL = { west: -205, east: -189, north: -176, south: -136 } as const;
/** The helipads' centres: 16 m concrete squares with the painted H and touchdown circle. */
export const HELIPADS: readonly { x: number; z: number }[] = [{ x: -214, z: -184 }, { x: -214, z: -156 }];
/** The perimeter fence stands this far in from the shore. */
export const FENCE_INSET = 1.5;
/** The gate across the base road (x), just inside the fence, with the guard post beside it. */
export const GATE_X = MILITARY_ISLAND.east - FENCE_INSET - 0.5;
/** Watchtowers inside each corner and halfway along the west shore. */
export const WATCHTOWERS: readonly { x: number; z: number }[] = [
  { x: -246, z: -324 },
  { x: -155, z: -324 },
  { x: -246, z: -126 },
  { x: -155, z: -126 },
  { x: -246, z: -225 },
];

/**
 * The spine road, in two halves that meet at the base road's crossing, each ending in a turning circle (a road has
 * only one): north to the hangars and Barracks A, south to HQ, the motor pool and Barracks B.
 */
const SPINE_ROADS: Road[] = [
  { axis: 'ns', at: SPINE_X, width: ROAD_WIDTH, from: -322, to: BASE_ROAD_Z + ROAD_WIDTH / 2, culDeSac: 'from' },
  { axis: 'ns', at: SPINE_X, width: ROAD_WIDTH, from: BASE_ROAD_Z - ROAD_WIDTH / 2, to: -128, culDeSac: 'to' },
];

/** The base's buildings. Drawn by base-view.ts (bespoke); collision and the map use the footprints. */
export const BASE_BUILDINGS: Footprint[] = [
  // Two portal-frame hangars on the apron's east side, their doors facing west onto it.
  { id: 'base-hangar-1', kind: 'base', name: 'Hangar 1', x: -199, z: -298, w: 18, d: 32, h: 12.5, front: 'w', bespoke: true },
  { id: 'base-hangar-2', kind: 'base', name: 'Hangar 2', x: -199, z: -258, w: 18, d: 32, h: 12.5, front: 'w', bespoke: true },
  // Accommodation and headquarters along the east side of the spine road.
  { id: 'base-barracks-a', kind: 'base', name: 'Barracks A', x: -163, z: -287, w: 14, d: 30, h: 10.6, front: 'w', bespoke: true },
  { id: 'base-hq', kind: 'base', name: 'Headquarters', x: -163, z: -194, w: 14, d: 24, h: 7.6, front: 'w', bespoke: true },
  { id: 'base-barracks-b', kind: 'base', name: 'Barracks B', x: -163, z: -153, w: 14, d: 34, h: 10.6, front: 'w', bespoke: true },
  // Air traffic control: its base block (the shaft and cab above are the model's own, on the box's footprint).
  { id: 'base-tower', kind: 'base', name: 'Control Tower', x: -197, z: -200, w: 7, d: 7, h: 24, bespoke: true },
  // The radome and its equipment shelter, between Barracks A and the gate.
  { id: 'base-radome', kind: 'base', name: 'Radome', x: -164, z: -253, w: 9, d: 9, h: 11, bespoke: true },
];

/**
 * The roads of a layout with the island: the city's, with Harbor Key's middle street carried on west over the bridge
 * to the spine road's east kerb, and the spine road.
 */
const ROADS: Road[] = CITY.roads.map((r) => (r.axis === 'ew' && r.at === BASE_ROAD_Z ? { ...r, from: SPINE_X - ROAD_WIDTH / 2 } : r));
ROADS.push(...SPINE_ROADS);

const LANDS: Land[] = [...CITY.lands, MILITARY_BRIDGE, MILITARY_ISLAND];
const BUILDINGS: Footprint[] = [...CITY.buildings, ...BASE_BUILDINGS];

/** Whether a layout has the military island. */
export const hasBase = (layout: Pick<BlockLayout, 'lands'>): boolean => layout.lands.some((l) => l.name === MILITARY_ISLAND.name);

/**
 * The city with the military island. Everything the city has keeps its place and its index (buildings, boats,
 * lands), so ids that count by index (glass panes, boat ids) match the default rooms'; the base's are added after.
 */
export const CITY_WITH_BASE: BlockLayout = {
  ...CITY,
  bounds: landBounds(LANDS),
  lands: LANDS,
  roads: ROADS,
  buildings: BUILDINGS,
  // The city's lamps, and the street lamps along the base road's new length and the spine road (curbLamps keeps
  // them off the bridges and building fronts).
  lamps: [...CITY.lamps, ...curbLamps(ROADS, BUILDINGS).filter((l) => l.x < HARBOR_KEY.west - 2 && !CITY.lamps.some((c) => Math.hypot(c.x - l.x, c.z - l.z) < 1))],
};
