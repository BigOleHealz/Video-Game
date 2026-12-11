import { CROSSING_ROADS } from './isla-larga';
import type { StaticBox } from '../casino/geometry';
import { MIAMI_LANDS } from './miami/lands';
import { curbLamps, landBounds, type BlockLayout, type Footprint, type Land, type Road } from './block';
import { VehicleModel } from '../boat';
import { CITY, HARBOR_KEY, HARBOR_STREETS_Z } from './city';
import { clearOfLuceroDoor } from './club-lucero';
import { ROAD_WIDTH } from './mainland';

/**
 * The military island (M5), west of Harbor Key, as in reference/map/world-map.json: a base with a north-south airstrip
 * on its west half, hangars on an apron, barracks, HQ, a control tower, helipads, a motor pool, a fuel farm and a
 * radome, ringed by a fence with watchtowers. Every room plays on CITY_WITH_BASE (the game server's rooms and the
 * client's world); `?military` only starts the player at the base (BASE_SPAWN). CITY alone is for tests.
 *
 * Harbor Key's middle cross street (z -216) carries on west over the Military Bridge, the same elevated bascule
 * bridge as the causeway (bridge.ts), turned to run east-west: 90 m, the shortest length that keeps its ramps within
 * the causeway's grade. It lands at the base's gate and ends at the spine road, which runs the island's length
 * between the airfield and the accommodation and ends in a turning circle at each end. Traffic never drives in: a
 * road with no way on is pruned from its routes (lanes.ts routableLanes).
 *
 * Island x -256..-151 (105 m, inside the bay's west edge at -260), z -328..-122. The airstrip runs past both ends of
 * the island on two narrow strips of made land along the bay's west edge (AIRFIELD_NORTH and AIRFIELD_SOUTH), which
 * gives it 310 m of runway, enough for a jet with short take-off and landing.
 */
export const MILITARY_ISLAND: Land = { name: 'Military island', kind: 'land', west: -256, east: -151, north: -328, south: -122 };
/** The airfield's made land north of the island, carrying the runway's north end . */
export const AIRFIELD_NORTH: Land = { name: 'Military airfield north', kind: 'land', west: -256, east: -208, north: -387, south: -328 };
/** The airfield's made land south of the island, carrying the runway's south end . */
export const AIRFIELD_SOUTH: Land = { name: 'Military airfield south', kind: 'land', west: -256, east: -208, north: -122, south: -64 };
/** Every land the base stands on. */
export const BASE_LANDS: readonly Land[] = [MILITARY_ISLAND, AIRFIELD_NORTH, AIRFIELD_SOUTH];
export const MILITARY_BRIDGE: Land = { name: 'Military Bridge', kind: 'bridge', west: -151, east: HARBOR_KEY.west, north: -226, south: -206 };

/** The street the bridge carries: Harbor Key's middle cross street. */
export const BASE_ROAD_Z = HARBOR_STREETS_Z[1]!;
/** The spine road's centre line (x). */
export const SPINE_X = -181;

/**
 * The runway, 18/36: 30 m of asphalt (x -250..-220, centre line x -235) running north-south for 310 m, z -382..-72.
 * Each end's first 15 m is a displaced threshold (painted arrows, approach lights), so the landing distance between
 * the thresholds is 280 m and the full length is there for take-off. Runway 36 is landed heading north (from the
 * south end), 18 heading south.
 */
export const RUNWAY = { west: -250, east: -220, north: -382, south: -72 } as const;
/** The runway's centre line (x). */
export const RUNWAY_X = (RUNWAY.west + RUNWAY.east) / 2;
/** How far each threshold sits in from its end of the runway (m). */
export const RUNWAY_DISPLACED = 15;
/** The landing thresholds (z): where the wheels may first touch, at each end. */
export const THRESHOLDS = { north: RUNWAY.north + RUNWAY_DISPLACED, south: RUNWAY.south - RUNWAY_DISPLACED } as const;
/** Where the runway's ready jet stands (its middle): tail just inside the south end, the whole runway ahead of it. */
export const RUNWAY_LINEUP_Z = RUNWAY.south - 9.5;
/** The apron in front of the hangars, joined to the runway along its west edge. */
export const APRON = { west: -220, east: -208, north: -316, south: -240 } as const;
/** Concrete under the helipads and the control tower, south of the base road. */
export const HELI_APRON = { west: -220, east: -204, north: -210, south: -138 } as const;
/** The motor pool's lot, open to the spine road. */
export const MOTOR_POOL = { west: -205, east: -189, north: -176, south: -136 } as const;
/** The helipads' centres: 16 m concrete squares with the painted H and touchdown circle. */
export const HELIPADS: readonly { x: number; z: number }[] = [{ x: -214, z: -184 }, { x: -214, z: -156 }];
/**
 * The base's aircraft (aircraft.ts): the Apache and the Black Hawk on the two helipads, noses to the runway (west), and
 * one F-35B on the apron facing the runway, clear of the hangar doors (set for a vertical take-off), and one lined up at
 * the runway's south end for a rolling take-off.
 */
export const BASE_AIRCRAFT: readonly { x: number; z: number; yaw: number; model: number; runway?: boolean }[] = [
  { x: HELIPADS[0]!.x, z: HELIPADS[0]!.z, yaw: Math.PI / 2, model: VehicleModel.Apache },
  { x: HELIPADS[1]!.x, z: HELIPADS[1]!.z, yaw: Math.PI / 2, model: VehicleModel.BlackHawk },
  // Its tail stays clear of hangar 2's roof (the hangar's west eave is at -208.3; the jet's box runs 7.8 m either side of x).
  { x: -217, z: -268, yaw: Math.PI / 2, model: VehicleModel.F35B },
  // A second F-35B at the south end of runway 36, nose north up the centre line with its nozzle aft: throttle up and go.
  { x: RUNWAY_X, z: RUNWAY_LINEUP_Z, yaw: 0, model: VehicleModel.F35B, runway: true },
];

/** The perimeter fence stands this far in from the shore. */
export const FENCE_INSET = 1.5;
/** The gate across the base road (x), just inside the fence, with the guard post beside it. */
export const GATE_X = MILITARY_ISLAND.east - FENCE_INSET - 0.5;
/** Watchtowers inside the fence's corners: the airfield's far ends (east of the runway) and the island's east corners. */
export const WATCHTOWERS: readonly { x: number; z: number }[] = [
  { x: -212.5, z: -381 },
  { x: -212.5, z: -70 },
  { x: -155, z: -324 },
  { x: -155, z: -126 },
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
  // Air traffic control: its operations block (the shaft and cab above are the model's own, collided by `towerBoxes`).
  { id: 'base-tower', kind: 'base', name: 'Control Tower', x: -197, z: -200, w: 8.8, d: 8.8, h: 4.1, bespoke: true },
  // The radome and its equipment shelter, between Barracks A and the gate.
  { id: 'base-radome', kind: 'base', name: 'Radome', x: -164, z: -253, w: 9, d: 9, h: 11, bespoke: true },
];

/**
 * The roads of a layout with the island: the city's, with Harbor Key's middle street carried on west over the bridge
 * to the spine road's east kerb, and the spine road.
 */
const ROADS: Road[] = CITY.roads.map((r) => (r.axis === 'ew' && r.at === BASE_ROAD_Z ? { ...r, from: SPINE_X - ROAD_WIDTH / 2 } : r));
ROADS.push(...SPINE_ROADS);

const LANDS: Land[] = [...CITY.lands, MILITARY_BRIDGE, ...BASE_LANDS];
/** Every land a room has: the city's, the base's, and last (so no other index moves) real Miami's, north of the map. */
const ROOM_LANDS: Land[] = [...LANDS, ...MIAMI_LANDS];
const BUILDINGS: Footprint[] = [...CITY.buildings, ...BASE_BUILDINGS];

/** The fence line: FENCE_INSET in from the shore all round the island and the airfield, open at the gate. */
export const FENCE = {
  west: MILITARY_ISLAND.west + FENCE_INSET,
  east: MILITARY_ISLAND.east - FENCE_INSET,
  /** The island's north and south shores. */
  north: MILITARY_ISLAND.north + FENCE_INSET,
  south: MILITARY_ISLAND.south - FENCE_INSET,
  /** The airfield strips' east shore and their far ends. */
  stripEast: AIRFIELD_NORTH.east - FENCE_INSET,
  farNorth: AIRFIELD_NORTH.north + FENCE_INSET,
  farSouth: AIRFIELD_SOUTH.south - FENCE_INSET,
  /** The gate's opening on the east side (z). */
  gateNorth: BASE_ROAD_Z - ROAD_WIDTH / 2 - 3,
  gateSouth: BASE_ROAD_Z + ROAD_WIDTH / 2 + 3,
  height: 2.4,
} as const;

/**
 * The fence as straight runs [x0, z0, x1, z1], clockwise round the base seen from above (north up) from its north-west
 * corner, so each run's outward side is (dz, -dx) of its direction. The east side is in two, with the gate between.
 */
export const FENCE_RUNS: readonly (readonly [number, number, number, number])[] = [
  [FENCE.west, FENCE.farNorth, FENCE.stripEast, FENCE.farNorth],
  [FENCE.stripEast, FENCE.farNorth, FENCE.stripEast, FENCE.north],
  [FENCE.stripEast, FENCE.north, FENCE.east, FENCE.north],
  [FENCE.east, FENCE.north, FENCE.east, FENCE.gateNorth],
  [FENCE.east, FENCE.gateSouth, FENCE.east, FENCE.south],
  [FENCE.east, FENCE.south, FENCE.stripEast, FENCE.south],
  [FENCE.stripEast, FENCE.south, FENCE.stripEast, FENCE.farSouth],
  [FENCE.stripEast, FENCE.farSouth, FENCE.west, FENCE.farSouth],
  [FENCE.west, FENCE.farSouth, FENCE.west, FENCE.farNorth],
];

/** The guard post: a booth on the island between the inbound lane and the north sidewalk, just inside the gate. */
export const GUARD_BOOTH = { x: GATE_X - 4, z: BASE_ROAD_Z - ROAD_WIDTH / 2 - 1.6, w: 2.7, d: 2.7, h: 2.9 } as const;
/** The watchtowers: steel legs this far apart (centre to centre) under a cabin, this tall overall. */
export const WATCHTOWER_LEGS = 3.2;
export const WATCHTOWER_HEIGHT = 9;
/** The fuel farm, inside a low bund wall, north of Barracks A. */
export const FUEL_TANKS: readonly { x: number; z: number; r: number; h: number }[] = [
  { x: -168, z: -315, r: 3, h: 5.2 },
  { x: -160, z: -315, r: 3, h: 5.2 },
];
export const FUEL_BUND = { west: -172.5, east: -155.5, north: -319.5, south: -310.5, h: 0.8 } as const;
/** The bund wall's thickness (m). */
export const BUND_WALL = 0.3;
/**
 * Step-overs on the bund wall, so nobody gets shut in the fuel farm: two concrete steps up each side of the wall
 * (each under the character's 0.3 m step-up), at the middle of the north and south walls between the tanks and at
 * the south end of the west and east walls. `out` is the outward direction across the wall.
 */
export const BUND_STAIRS: readonly { x: number; z: number; out: readonly [number, number] }[] = [
  { x: -164, z: FUEL_BUND.north + BUND_WALL / 2, out: [0, -1] },
  { x: -164, z: FUEL_BUND.south - BUND_WALL / 2, out: [0, 1] },
  { x: FUEL_BUND.west + BUND_WALL / 2, z: FUEL_BUND.south - 1.4, out: [-1, 0] },
  { x: FUEL_BUND.east - BUND_WALL / 2, z: FUEL_BUND.south - 1.4, out: [1, 0] },
];
const STAIR_WIDTH = 1.4;
const STAIR_TREAD = 0.38;

/** The bund's four walls and its step-overs, as boxes: the server's collision and the client's concrete. */
export function bundBoxes(): StaticBox[] {
  const b = FUEL_BUND;
  const t = BUND_WALL;
  const out: StaticBox[] = [
    box(b.west, b.east, 0, b.h, b.north, b.north + t),
    box(b.west, b.east, 0, b.h, b.south - t, b.south),
    box(b.west, b.west + t, 0, b.h, b.north, b.south),
    box(b.east - t, b.east, 0, b.h, b.north, b.south),
  ];
  for (const s of BUND_STAIRS) {
    for (const side of [1, -1]) {
      // Two steps (h/3 and 2h/3 high) against each face of the wall; the wall top is the third.
      for (let k = 1; k <= 2; k++) {
        const near = t / 2 + (2 - k) * STAIR_TREAD;
        const far = t / 2 + (3 - k) * STAIR_TREAD;
        const [a0, a1] = [near * side, far * side].sort((p, q) => p - q) as [number, number];
        const y = (b.h * k) / 3;
        out.push(s.out[0] !== 0 ? box(s.x + a0, s.x + a1, 0, y, s.z - STAIR_WIDTH / 2, s.z + STAIR_WIDTH / 2) : box(s.x - STAIR_WIDTH / 2, s.x + STAIR_WIDTH / 2, 0, y, s.z + a0, s.z + a1));
      }
    }
  }
  return out;
}
/** The radio mast beside the radome. */
export const RADIO_MAST = { x: -157.5, z: -245, h: 30, w: 1.4 } as const;
/** The flagpole on HQ's forecourt, by the spine road. */
export const FLAGPOLE = { x: -172.5, z: -194, h: 12 } as const;
/** The windsock beside the runway, off the control tower. */
export const WINDSOCK = { x: -216, z: -214, h: 6 } as const;
/** The motor pool's open canopy: steel columns along its long sides under a flat roof. */
export const MOTOR_CANOPY = { west: -204, east: -190, north: -174, south: -144, h: 5, columns: 4 } as const;
/**
 * The motor pool's vehicles: three Humvees nose-out in the canopy's east bays (every other 4 m bay, so a driver's
 * door has room), facing the spine road, the HIMARS in the bay between the first two, and the tank on the open lot
 * south of the canopy, facing the road too.
 */
export const MOTOR_POOL_VEHICLES: readonly { x: number; z: number; yaw: number; model: number }[] = [
  ...[-171, -163, -155].map((z) => ({ x: MOTOR_CANOPY.east - 3.75, z, yaw: -Math.PI / 2, model: VehicleModel.Humvee })),
  { x: -197, z: -139.5, yaw: -Math.PI / 2, model: VehicleModel.Tank },
  // The HIMARS across the canopy's middle bay between the Humvees, nose to the road: it drives straight out between them.
  { x: -197.5, z: -167, yaw: -Math.PI / 2, model: VehicleModel.Himars },
];
/** Floodlight masts lighting the apron, the pads, the motor pool and the gate. */
export const FLOODLIGHTS: readonly { x: number; z: number; yaw: number }[] = [
  { x: -207, z: -318, yaw: Math.PI / 2 },
  { x: -207, z: -278, yaw: Math.PI / 2 },
  { x: -207, z: -238, yaw: Math.PI / 2 },
  { x: -205, z: -170, yaw: Math.PI / 2 },
  { x: -205, z: -142, yaw: 0 },
  { x: -189, z: -160, yaw: Math.PI / 2 },
  { x: -158, z: -226, yaw: Math.PI },
  { x: -158, z: -206, yaw: Math.PI },
];
export const FLOODLIGHT_HEIGHT = 12;
/** Jersey barriers either side of the gate lane, funnelling traffic past the booth. */
export const BARRIERS: readonly { x: number; z: number; yaw: number }[] = [
  { x: GATE_X + 6, z: BASE_ROAD_Z - ROAD_WIDTH / 2 - 0.6, yaw: 0 },
  { x: GATE_X + 9.5, z: BASE_ROAD_Z - ROAD_WIDTH / 2 - 0.6, yaw: 0 },
  { x: GATE_X + 6, z: BASE_ROAD_Z + ROAD_WIDTH / 2 + 0.6, yaw: 0 },
  { x: GATE_X + 9.5, z: BASE_ROAD_Z + ROAD_WIDTH / 2 + 0.6, yaw: 0 },
];
/** A jersey barrier's size: 3.2 m long, 0.6 m wide at the foot, 0.81 m tall. */
export const BARRIER_SIZE = { length: 3.2, width: 0.6, height: 0.81 } as const;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/** The hangars' roof: eave height and the arch's height at `t` (-1..1 across the span) for a crown of `crown`. */
export const HANGAR_EAVE = 8;
export const archY = (eave: number, crown: number, t: number): number => eave + (crown - eave) * (1 - t * t);

/** The control tower model's scale (it stands 90.17 units tall, set to the footprint's 26 m) and yaw. */
export const CONTROL_TOWER_SCALE = 26 / 90.17;
export const CONTROL_TOWER_YAW = Math.PI / 4;
/** The model's parts, in its own units (x, z half-sizes before the yaw; y from, to): shaft, fins under the cab, the cab. */
export const CONTROL_TOWER_MODEL = {
  shaft: { hx: 6.52, hz: 5.0, y1: 61.6 },
  fins: { h: 11.5, y0: 57.4, y1: 72.1 },
  cab: { h: 9.33, y0: 72.1, y1: 79.8 },
} as const;

/** The control tower above its operations block: the shaft and the cab, turned with the model (the block is its footprint). */
export function towerBoxes(): StaticBox[] {
  const t = BASE_BUILDINGS.find((b) => b.id === 'base-tower')!;
  const s = CONTROL_TOWER_SCALE;
  const m = CONTROL_TOWER_MODEL;
  const at = (hx: number, hz: number, y0: number, y1: number): StaticBox => ({ x: t.x, y: ((y0 + y1) / 2) * s, z: t.z, hx: hx * s, hy: ((y1 - y0) / 2) * s, hz: hz * s, ry: CONTROL_TOWER_YAW });
  return [at(m.shaft.hx, m.shaft.hz, 0, m.shaft.y1), at(m.fins.h, m.fins.h, m.fins.y0, m.fins.y1), at(m.cab.h, m.cab.h, m.fins.y1, m.cab.y1)];
}

/** A hangar's solid: the walls up to the eave and the barrel roof's arch in slices, so the corners above the curve are open air. */
export function hangarBoxes(b: Footprint): StaticBox[] {
  const out: StaticBox[] = [box(b.x - b.w / 2 - 0.15, b.x + b.w / 2 + 0.15, 0, 0.5, b.z - b.d / 2 - 0.15, b.z + b.d / 2 + 0.15), box(b.x - b.w / 2, b.x + b.w / 2, 0, HANGAR_EAVE, b.z - b.d / 2, b.z + b.d / 2)];
  const slices = 16;
  for (let i = 0; i < slices; i++) {
    const [ta, tb] = [-1 + (2 * i) / slices, -1 + (2 * (i + 1)) / slices];
    // The slice's top is the arch's higher end (the one nearer the crown), so the roof is always covered.
    const top = archY(HANGAR_EAVE, b.h, Math.abs(ta) < Math.abs(tb) ? ta : tb);
    const [za, zb] = [b.z + (ta * b.d) / 2, b.z + (tb * b.d) / 2];
    out.push(box(b.x - b.w / 2 - 0.3, b.x + b.w / 2 + 0.3, HANGAR_EAVE, top, za, zb));
  }
  return out;
}

/** The barracks' entrance canopy (west face): a slab on two posts. Matches `entrance` in base-view.ts. */
export const BARRACKS_ENTRANCE = { width: 3.2, canopyY: 3.0, depth: 2.4 } as const;
/** HQ's portico: a slab on four columns, on the west face. Matches the HQ block in base-view.ts. */
export const HQ_PORTICO = { depth: 2.6, half: 4.6, floorY: 6.6, slabY: 7.1, columnX: 2.1, columnZ: [1.4, 4.1], columnR: 0.3 } as const;

/** A building's own extras the footprint doesn't hold: canopies, columns and the like. */
function buildingExtras(b: Footprint): StaticBox[] {
  const x0 = b.x - b.w / 2;
  if (b.id.startsWith('base-barracks')) {
    const e = BARRACKS_ENTRANCE;
    return [
      box(x0 - e.depth, x0, e.canopyY, e.canopyY + 0.3, b.z - e.width / 2 - 1, b.z + e.width / 2 + 1),
      ...[-1, 1].map((k) => box(x0 - e.depth + 0.25, x0 - e.depth + 0.45, 0, e.canopyY, b.z + k * (e.width / 2 + 0.6) - 0.1, b.z + k * (e.width / 2 + 0.6) + 0.1)),
    ];
  }
  if (b.id === 'base-hq') {
    const p = HQ_PORTICO;
    return [
      box(x0 - p.depth, x0, p.floorY, p.slabY, b.z - p.half, b.z + p.half),
      ...p.columnZ.flatMap((z) => [-1, 1].map((k) => box(x0 - p.columnX - p.columnR, x0 - p.columnX + p.columnR, 0, p.floorY, b.z + k * z - p.columnR, b.z + k * z + p.columnR))),
    ];
  }
  return [];
}

/** The radome: a drum under a geodesic ball (round colliders, added by physics). */
export const RADOME_SHAPE = { drumR: 3.6, drumH: 3.2, ballR: 4.1, ballY: 3.2 + 3.6 } as const;

/** The gate canopy over both lanes: four columns and a deep fascia slab. Matches the checkpoint in base-view.ts. */
export const CHECKPOINT = {
  west: GATE_X - 12,
  east: GATE_X,
  north: BASE_ROAD_Z - ROAD_WIDTH / 2 - 2.5,
  south: BASE_ROAD_Z + ROAD_WIDTH / 2 + 2.5,
  columnH: 5.6,
  roofY: 7.2,
} as const;

/** The solids of the base's buildings (physics collides these, not the footprint boxes, which stay for the map). */
export function buildingBoxes(): StaticBox[] {
  return BASE_BUILDINGS.flatMap((b): StaticBox[] => {
    if (b.id.startsWith('base-hangar')) return hangarBoxes(b);
    if (b.id === 'base-radome') return []; // round: see RADOME_SHAPE
    const solid = box(b.x - b.w / 2, b.x + b.w / 2, 0, b.h, b.z - b.d / 2, b.z + b.d / 2);
    return [solid, ...(b.id === 'base-tower' ? towerBoxes() : buildingExtras(b))];
  });
}

/**
 * Shipping containers (ISO 20 ft: 6.06 x 2.44 x 2.59 m) stored on the strip north of Hangar 1, one stacked on another:
 * the clutter every working base has. Drawn by base-view.ts; collided as boxes.
 */
export const CONTAINER_SIZE = { length: 6.06, width: 2.44, height: 2.59 } as const;
export const CONTAINERS: readonly { x: number; z: number; tier: number; colour: number }[] = [
  { x: -203, z: -321.5, tier: 0, colour: 0x5a6243 },
  { x: -196.4, z: -321.5, tier: 0, colour: 0x9c8562 },
  { x: -203, z: -321.5, tier: 1, colour: 0x7f4a35 },
  { x: -196.4, z: -318.6, tier: 0, colour: 0x4d5b66 },
];
/**
 * HESCO-style blast walls (wire-mesh cages of sand, 1.1 m square and 1.4 m high) round the fuel farm's open north and
 * east sides, between its bund and the fence. Each run is [x0, z0, x1, z1] along its middle.
 */
export const HESCO_SIZE = { width: 1.1, height: 1.4 } as const;
export const HESCO_RUNS: readonly (readonly [number, number, number, number])[] = [
  [-173, -322.6, -158, -322.6],
  [-153.4, -319, -153.4, -309.5],
];

/** What the base stands that people and cars meet, besides the buildings' footprints. */
export const BASE_STATICS: readonly StaticBox[] = [
  ...FENCE_RUNS.map(([x0, z0, x1, z1]) => box(Math.min(x0, x1) - 0.08, Math.max(x0, x1) + 0.08, 0, FENCE.height + 0.4, Math.min(z0, z1) - 0.08, Math.max(z0, z1) + 0.08)),
  box(GUARD_BOOTH.x - GUARD_BOOTH.w / 2, GUARD_BOOTH.x + GUARD_BOOTH.w / 2, 0, GUARD_BOOTH.h, GUARD_BOOTH.z - GUARD_BOOTH.d / 2, GUARD_BOOTH.z + GUARD_BOOTH.d / 2),
  ...WATCHTOWERS.flatMap((t) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    const [x, z] = [t.x + (sx * WATCHTOWER_LEGS) / 2, t.z + (sz * WATCHTOWER_LEGS) / 2];
    return box(x - 0.2, x + 0.2, 0, WATCHTOWER_HEIGHT - 2.6, z - 0.2, z + 0.2);
  }))),
  ...WATCHTOWERS.map((t) => box(t.x - 1.9, t.x + 1.9, WATCHTOWER_HEIGHT - 2.6, WATCHTOWER_HEIGHT, t.z - 1.9, t.z + 1.9)),
  ...buildingBoxes(),
  ...[CHECKPOINT.west + 0.5, CHECKPOINT.east - 0.5].flatMap((x) => [CHECKPOINT.north + 0.4, CHECKPOINT.south - 0.4].map((z) => box(x - 0.18, x + 0.18, 0, CHECKPOINT.columnH, z - 0.18, z + 0.18))),
  box(CHECKPOINT.west, CHECKPOINT.east, CHECKPOINT.columnH, CHECKPOINT.roofY, CHECKPOINT.north, CHECKPOINT.south),
  // The tanks and the radome are round: physics adds them as cylinders (FUEL_TANKS, RADOME_SHAPE).
  ...bundBoxes(),
  // The mast tapers (legs 0.7 m from the axis at the foot, 0.28 m at the top): three steps.
  ...[1, 0.72, 0.5].map((k, i) => box(RADIO_MAST.x - (RADIO_MAST.w / 2) * k, RADIO_MAST.x + (RADIO_MAST.w / 2) * k, (i * RADIO_MAST.h) / 3, ((i + 1) * RADIO_MAST.h) / 3, RADIO_MAST.z - (RADIO_MAST.w / 2) * k, RADIO_MAST.z + (RADIO_MAST.w / 2) * k)),
  box(FLAGPOLE.x - 0.1, FLAGPOLE.x + 0.1, 0, FLAGPOLE.h, FLAGPOLE.z - 0.1, FLAGPOLE.z + 0.1),
  box(WINDSOCK.x - 0.08, WINDSOCK.x + 0.08, 0, WINDSOCK.h, WINDSOCK.z - 0.08, WINDSOCK.z + 0.08),
  ...[MOTOR_CANOPY.west + 0.3, MOTOR_CANOPY.east - 0.3].flatMap((x) => Array.from({ length: MOTOR_CANOPY.columns }, (_, i) => {
    const z = MOTOR_CANOPY.north + 0.3 + (i * (MOTOR_CANOPY.south - MOTOR_CANOPY.north - 0.6)) / (MOTOR_CANOPY.columns - 1);
    return box(x - 0.15, x + 0.15, 0, MOTOR_CANOPY.h, z - 0.15, z + 0.15);
  })),
  box(MOTOR_CANOPY.west, MOTOR_CANOPY.east, MOTOR_CANOPY.h, MOTOR_CANOPY.h + 0.5, MOTOR_CANOPY.north, MOTOR_CANOPY.south),
  ...FLOODLIGHTS.map((f) => box(f.x - 0.2, f.x + 0.2, 0, FLOODLIGHT_HEIGHT, f.z - 0.2, f.z + 0.2)),
  ...BARRIERS.map((b) => box(b.x - BARRIER_SIZE.length / 2, b.x + BARRIER_SIZE.length / 2, 0, BARRIER_SIZE.height, b.z - BARRIER_SIZE.width / 2, b.z + BARRIER_SIZE.width / 2)),
  ...CONTAINERS.map((c) => box(c.x - CONTAINER_SIZE.length / 2, c.x + CONTAINER_SIZE.length / 2, c.tier * CONTAINER_SIZE.height, (c.tier + 1) * CONTAINER_SIZE.height, c.z - CONTAINER_SIZE.width / 2, c.z + CONTAINER_SIZE.width / 2)),
  ...HESCO_RUNS.map(([x0, z0, x1, z1]) => box(Math.min(x0, x1) - HESCO_SIZE.width / 2, Math.max(x0, x1) + HESCO_SIZE.width / 2, 0, HESCO_SIZE.height, Math.min(z0, z1) - HESCO_SIZE.width / 2, Math.max(z0, z1) + HESCO_SIZE.width / 2)),
];

/**
 * Where `?military` starts a player (the `military` quick join): on the spine road beside the motor pool, facing west
 * across it to the Humvees, the helipads and the runway beyond.
 */
export const BASE_SPAWN = { x: SPINE_X + 2, z: -166, yaw: Math.PI / 2 } as const;

/** Whether (x, z) is on the military island (within `pad` of its shore). */
export const onBase = (x: number, z: number, pad = 0): boolean =>
  BASE_LANDS.some((l) => x > l.west - pad && x < l.east + pad && z > l.north - pad && z < l.south + pad);

/** Whether a layout has the military island. */
export const hasBase = (layout: Pick<BlockLayout, 'lands'>): boolean => layout.lands.some((l) => l.name === MILITARY_ISLAND.name);

/**
 * The city with the military island. Everything the city has keeps its place and its index (buildings, boats,
 * lands), so ids that count by index (glass panes, boat ids) match the default rooms'; the base's are added after.
 */
export const CITY_WITH_BASE: BlockLayout = {
  ...CITY,
  // The box the map fits its whole view to: the city and the base. Miami, 3 to 10 km north, has a map image of its own (MI3),
  // and aircraft keep to the sea's walls (aircraft.ts), not to this box.
  bounds: landBounds(LANDS),
  lands: ROOM_LANDS,
  roads: ROADS,
  buildings: BUILDINGS,
  // The city's cars keep their ids (1 up); the motor pool's follow.
  vehicles: [...CITY.vehicles, ...MOTOR_POOL_VEHICLES],
  aircraft: [...BASE_AIRCRAFT],
  // The city's lamps, and the street lamps along the base road's new length and the spine road (curbLamps keeps
  // them off the bridges and building fronts).
  // (Lit from the roads west of the crossing's: the islands' far streets don't cut lamps out of the base's.)
  lamps: [...CITY.lamps, ...clearOfLuceroDoor(curbLamps(ROADS.filter((r) => !CROSSING_ROADS.includes(r)), BUILDINGS)).filter((l) => l.x < HARBOR_KEY.west - 2 && !CITY.lamps.some((c) => Math.hypot(c.x - l.x, c.z - l.z) < 1))],
};
