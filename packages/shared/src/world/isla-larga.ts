import type { Footprint, Land, Pose, Road } from './block';
import { regionCoast, type FarRegion } from './regions';

/**
 * The geography east of the city that the Isla Larga crossing joins (docs/PLAN.md, "Isla Larga fixed highway"): the
 * airport island south-east of the mainland with its drawbridge, and Isla Larga itself, 4.5 km east, a natural island
 * with beaches all round. The highway and its interchange (viaducts) come in their own module; this is the ground they
 * land on. The full Isla Larga city and the airport's buildings are later features.
 */

// ---------------------------------------------------------------------------------------------------------------
// The airport

/**
 * The airport's origin: the island's north-west corner. Every airport feature (its land, runway, roads, hangars, tower,
 * terminal, lights, vehicles, jet centre) is placed from it, by these constants or by offsets from them, so moving the
 * airport is changing this one point. Never write an absolute airport coordinate elsewhere: measure it from here.
 * (Ported from the brother's fork, docs/PLAN.md "Port the brother's airport...", phase 0.)
 */
export const AIRPORT_ORIGIN = { x: 160, z: 240 } as const;
const AO = AIRPORT_ORIGIN;
/** The airport island: made land, rectangular as an airport platform is, with its runway east-west. 590 x 205 m. */
export const AIRPORT_ISLAND: Land = { name: 'Airport island', kind: 'land', west: AO.x, east: AO.x + 590, north: AO.z, south: AO.z + 205 };
/** The landing at the drawbridge's north end, where the spur from the highway comes down (phase 4). */
export const AIRPORT_LANDING: Land = { name: 'Airport landing', kind: 'land', west: AO.x + 495, east: AO.x + 545, north: AO.z - 118, south: AO.z - 90 };
/** The airport drawbridge: a bascule like the causeway's, 90 m long, from the landing to the island. */
export const AIRPORT_BRIDGE: Land = { name: 'Airport bridge', kind: 'bridge', west: AO.x + 510, east: AO.x + 530, north: AO.z - 90, south: AO.z };

/** The runway, 09/27: its centre line (z), its ends (x) and its width (m). */
export const AIRPORT_RUNWAY = { z: AO.z + 102, west: AO.x + 25, east: AO.x + 565, width: 45 } as const;
/** The spur road's line over the drawbridge (x) and the apron road along the runway's north side (z). */
export const AIRPORT_SPUR_X = AO.x + 520;
export const AIRPORT_APRON_Z = AO.z + 50;
/**
 * The apron road's underpass (mudshark-tunnel.ts APRON_UNDERPASS): west of here the road goes down under the apron,
 * so aircraft taxi from the airline hangars to the runway over it. Just west of the gate shelter, east of the last hangar.
 */
export const AIRPORT_UNDERPASS_EAST = AIRPORT_SPUR_X - 37;
/** Where the underpass turns back on itself in a loop under the west end of the apron (x, its straight run's end). */
export const AIRPORT_UNDERPASS_LOOP_X = AO.x + 80;

export const AIRPORT_LANDS: readonly Land[] = [AIRPORT_LANDING, AIRPORT_BRIDGE, AIRPORT_ISLAND];

export const AIRPORT_ROADS: readonly Road[] = [
  // From the landing over the drawbridge onto the island, to a T at the apron road.
  { axis: 'ns', at: AIRPORT_SPUR_X, width: 10, from: AIRPORT_LANDING.north + 2, to: AIRPORT_APRON_Z + 5, highway: true },
  // The apron road along the runway's north side, from where it comes up out of its underpass (west of here it runs
  // under the apron, mudshark-tunnel.ts APRON_UNDERPASS).
  { axis: 'ew', at: AIRPORT_APRON_Z, width: 10, from: AIRPORT_UNDERPASS_EAST, to: AIRPORT_ISLAND.east - 10, highway: true },
];

// ---------------------------------------------------------------------------------------------------------------
// Isla Larga

/**
 * Isla Larga's coast, from the owner's drawing (islands-proposed-layout.svg) carried 1,207 m west when the crossing was
 * shortened by three quarters of a mile: an irregular island about 250 m across and 320 m long, its west shore at
 * x 4593 where the highway lands. The drawing's corners are the outline; seeded splits (as the far land's coasts)
 * make the shore wander like a real one.
 */
const ISLA_SHIFT = -1207;
const ISLA_DRAWN: readonly (readonly [number, number])[] = [
  [5879, -150], [5935, -163], [5982, -150], [6006, -135], [6024, -120], [6038, -85], [6050, -30], [6048, 15], [6037, 55],
  [6028, 110], [6034, 140], [5984, 150], [5920, 154], [5874, 135], [5835, 120], [5823, 90], [5810, 50], [5799, 5],
  [5802, -30], [5818, -75], [5824, -105], [5854, -135],
];

/** Isla Larga's shoreline, closed, counter-clockwise in x/z, about 6 m between points. */
export const ISLA_OUTLINE: readonly (readonly [number, number])[] = regionCoast(
  { outline: ISLA_DRAWN.map(([x, z]) => [x + ISLA_SHIFT, z] as const), rough: 0.06, seed: 0x15_1a } as unknown as FarRegion,
  6,
);

const xs = ISLA_OUTLINE.map((p) => p[0]);
const zs = ISLA_OUTLINE.map((p) => p[1]);

/**
 * Isla Larga as a land: kind 'isle', its ground inside the outline at street level and a beach sloping into the sea
 * all round it (water.ts treats an isle's shore as sand). Its bounds are the outline's box.
 */
export const ISLA_LARGA: Land = {
  name: 'Isla Larga',
  kind: 'isle',
  west: Math.min(...xs),
  east: Math.max(...xs),
  north: Math.min(...zs),
  south: Math.max(...zs),
  outline: ISLA_OUTLINE,
};

/** Where the highway lands on Isla Larga: its west shore on the crossing's centre line. */
export const ISLA_WEST_SHORE = 4593;
/** The crossing's centre line (z), which carries on as Isla Larga's boulevard. */
export const CROSSING_Z = -9;

/**
 * Isla Larga's first streets: the boulevard the highway becomes (2 + 2 lanes) running east across the island, two
 * avenues across it and a street each side, every end a T into another, so traffic loops with no dead end.
 */
/** The boulevard's width and traffic lane (the highway's: isla-highway.ts HIGHWAY_WIDTH and HIGHWAY_LANE_OFFSET). */
const BOULEVARD_WIDTH = 24.2;
const BOULEVARD_LANE = 7.275;
const AV_WEST = 4680;
const AV_EAST = 4775;
const ST_NORTH = -75;
const ST_SOUTH = 60;
export const ISLA_ROADS: readonly Road[] = [
  // The boulevard carries the highway's 2 + 2 lanes and median on: as wide, its traffic in the same outer lanes.
  { axis: 'ew', at: CROSSING_Z, width: BOULEVARD_WIDTH, from: ISLA_WEST_SHORE + 8, to: AV_EAST + 5, laneOffset: BOULEVARD_LANE },
  { axis: 'ns', at: AV_WEST, width: 10, from: ST_NORTH - 5, to: ST_SOUTH + 5 },
  { axis: 'ns', at: AV_EAST, width: 10, from: ST_NORTH - 5, to: ST_SOUTH + 5 },
  { axis: 'ew', at: ST_NORTH, width: 10, from: AV_WEST - 5, to: AV_EAST + 5 },
  { axis: 'ew', at: ST_SOUTH, width: 10, from: AV_WEST - 5, to: AV_EAST + 5 },
];

/**
 * Isla Larga's town (#914): the blocks between the boulevard, the two avenues and the two streets, and the strips west
 * and east of them, built up as a small beach town is: a glass tower at the gateway, shops, a café and low flats
 * along the boulevard and the avenues, and a row of houses on the south street. Every
 * one is a destructible walk-in like the city's. They stand at least 15 m inland of the coast (the beach's dry sand is
 * 9 m wide), so the beach runs unbroken round the island. Listed after every other building, so no earlier building's
 * index among the destructible ones moves.
 */
export const ISLA_BUILDINGS: readonly Footprint[] = [
  // Downtown north of the boulevard (x 4688..4767, z -67..-24): shops and a café on the boulevard, flats behind.
  { id: 'isla-apartments-n1', kind: 'apartments', x: 4698, z: -33.5, w: 14, d: 18, h: 12, destructible: true },
  { id: 'isla-shops-n1', kind: 'storefront', x: 4717, z: -29, w: 20, d: 9, h: 9, destructible: true },
  { id: 'isla-cafe', kind: 'cafe', name: 'Café Arena', x: 4738, z: -30.5, w: 14, d: 12, h: 6, destructible: true },
  { id: 'isla-shops-n2', kind: 'storefront', x: 4758, z: -30.5, w: 14, d: 12, h: 8, destructible: true },
  { id: 'isla-apartments-n2', kind: 'apartments', x: 4706, z: -59.5, w: 22, d: 14, h: 9, destructible: true },
  { id: 'isla-shops-n3', kind: 'storefront', x: 4746, z: -61.5, w: 22, d: 10, h: 7, destructible: true },
  // Downtown south of the boulevard (x 4688..4767, z 6..52).
  { id: 'isla-shops-s1', kind: 'storefront', name: 'Mercado Isla', x: 4703, z: 11.5, w: 26, d: 10, h: 7, destructible: true },
  { id: 'isla-apartments-s1', kind: 'apartments', x: 4733, z: 16, w: 14, d: 18, h: 12, destructible: true },
  { id: 'isla-shops-s2', kind: 'storefront', x: 4756, z: 11.5, w: 18, d: 10, h: 8, destructible: true },
  { id: 'isla-apartments-s2', kind: 'apartments', x: 4705, z: 43.5, w: 22, d: 14, h: 9, destructible: true },
  { id: 'isla-house-s0', kind: 'house', x: 4752, z: 44.5, w: 14, d: 12, h: 7, destructible: true },
  // The west strip, where the highway comes ashore: a glass tower at the gateway, a mart, flats facing the avenue.
  { id: 'isla-tower-w1', kind: 'tower', x: 4650, z: -36, w: 14, d: 18, h: 26, destructible: true },
  { id: 'isla-apartments-w1', kind: 'apartments', x: 4660, z: -62, w: 18, d: 14, h: 12, destructible: true, front: 'e' },
  { id: 'isla-shops-w1', kind: 'storefront', name: 'Isla Mart', x: 4650, z: 13, w: 24, d: 12, h: 7, destructible: true },
  { id: 'isla-apartments-w2', kind: 'apartments', x: 4660, z: 40, w: 18, d: 14, h: 9, destructible: true, front: 'e' },
  // The east strip, between the east avenue and the beach.
  { id: 'isla-apartments-e1', kind: 'apartments', x: 4792, z: -36, w: 14, d: 18, h: 12, destructible: true, front: 'w' },
  { id: 'isla-shops-e1', kind: 'storefront', x: 4792, z: 15, w: 14, d: 16, h: 8, destructible: true, front: 'w' },
  // Houses along the south street's far side, gardens behind them running down to the beach.
  { id: 'isla-house-s1', kind: 'house', x: 4700, z: 81, w: 14, d: 12, h: 7, destructible: true },
  { id: 'isla-house-s2', kind: 'house', x: 4724, z: 81, w: 13, d: 12, h: 7, destructible: true },
  { id: 'isla-house-s3', kind: 'house', x: 4748, z: 81, w: 14, d: 12, h: 7, destructible: true },
];

/**
 * Cars parked along Isla Larga's boulevard (#914), in its outer shoulders between the two avenues: the boulevard
 * carries the highway's 3 m shoulder past its one traffic lane each way, room for a parked car clear of the traffic.
 * Parallel to the kerb, facing the way that side's traffic runs (eastbound on the south side), mostly in front of the
 * shops and the café, with gaps, and at least 10 m from either avenue's kerb so the junctions and their crossings stay
 * open. West of the west avenue the boulevard is still the highway's ramp, with its parapets: no parking there. They
 * exist only while a player is near (server traffic.ts, `isleParking`).
 */
const PARK_INSET = 1.3;
const PARK_SOUTH_Z = CROSSING_Z + BOULEVARD_WIDTH / 2 - PARK_INSET;
const PARK_NORTH_Z = CROSSING_Z - BOULEVARD_WIDTH / 2 + PARK_INSET;
export const ISLA_PARKING: readonly Pose[] = [
  // South kerb, eastbound: Mercado Isla, the flats, the shops by the east avenue.
  ...[4698, 4704.5, 4712, 4729, 4748, 4754.5].map((x) => ({ x, z: PARK_SOUTH_Z, yaw: -Math.PI / 2 })),
  // North kerb, westbound: the flats, the shops, Café Arena, the shops by the east avenue.
  ...[4699, 4711, 4717.5, 4736, 4742.5, 4757].map((x) => ({ x, z: PARK_NORTH_Z, yaw: Math.PI / 2 })),
];

/** Every land the crossing adds to the city (after the city's own, so nothing earlier moves its index). */
export const CROSSING_LANDS: readonly Land[] = [...AIRPORT_LANDS, ISLA_LARGA];
export const CROSSING_ROADS: readonly Road[] = [...AIRPORT_ROADS, ...ISLA_ROADS];
