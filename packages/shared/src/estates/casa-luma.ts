import type { StaticBox } from '../casino/geometry';
import type { Pit } from '../leisure/beach-club';
import type { House, HouseDoor, HouseFurniture, HousePart, HouseRoom, HouseSurface } from './houses';

/**
 * Casa Luma: a contemporary waterfront villa on Lantern Point's south-west corner, the bay on its west and south.
 *
 * A long, low ground floor of vein-cut travertine and floor-to-ceiling glass runs east to west along the lot. Across
 * its east end sits the upper level, a dark bronze-clad volume with a teak soffit, which overhangs the motor court by
 * seven metres to the north and cantilevers fourteen metres south over the infinity pool, ending in the glass-walled
 * master suite. The ground floor's roof west of it is a terrace you reach from the upper lounge.
 *
 * Ground floor, west to east: kitchen and dining, the great room round a backlit onyx fireplace wall, the stair hall
 * with its floating stair up the north wall, the foyer (entered from the motor court) and the walnut study, where the
 * safe is. Outside: a gated drive off the middle street into a round motor court with a reflecting basin, the
 * travertine pool terrace under the cantilever, a swimmable infinity pool (pools.ts) facing the bay, a fire
 * lounge, lawns and palms, and a private teak dock on the west shore (city.ts CASA_DOCK) with a boat at it.
 *
 * Everything solid is a collider (houses.ts houseStatics) so the server, prediction, bullets and the camera agree;
 * the client draws the same parts (client/src/casa-luma-view.ts). Only `import type` from houses.ts here: houses.ts
 * imports this file to build its registry.
 */

/** The lot: the island's south-west corner inside its walls (the bay is past the west and south edges). */
export const CASA_LOT = { west: -70, east: -8.4, north: -429, south: -376 } as const;
/** The ground floor's outer walls. */
export const CASA_GROUND = { west: -62, east: -25, north: -413, south: -398 } as const;
/** The upper level's outer walls: over the ground floor's east end, overhanging north and cantilevering south. */
export const CASA_UPPER = { west: -38, east: -26, north: -420, south: -384 } as const;
/** Heights: the ground floor's ceiling, its roof slab's top (the upper floor and the terrace), the upper ceiling and roof. */
export const CASA_CEILING = 4.2;
export const CASA_UPPER_FLOOR = 4.5;
export const CASA_UPPER_CEILING = 7.6;
export const CASA_ROOF = 7.95;
/** The floating stair up the ground floor's north wall, rising east: 25 risers of 0.18 m on 0.29 m treads. */
export const CASA_STAIR = { west: -38, north: -412.8, south: -411.4, risers: 25, rise: CASA_UPPER_FLOOR / 25, run: 0.29 } as const;
/** The infinity pool's water: its vanishing edge is the south side, facing the bay. */
export const CASA_POOL = { west: -62, east: -30, north: -392, south: -385.5 } as const;
/** The pool's water surface, a few centimetres under the terrace, and its depths (shallow end east, deep end west). */
export const CASA_POOL_SURFACE = -0.06;
export const CASA_POOL_SHALLOW = 1.1;
export const CASA_POOL_DEEP = 2.2;
/** The motor court: a paved round with the reflecting basin and the sculpture in its middle. */
export const CASA_COURT = { x: -17, z: -414, radius: 6.8, basin: 2.6 } as const;
/** The gate in the lot's north wall, on the middle street. */
export const CASA_GATE = { x: -17, half: 3 } as const;
/** The terrace's paving south of the house, round the pool. */
export const CASA_TERRACE = { west: -66, east: -18, north: -398, south: -380.5 } as const;
/** The fire lounge: built-in benches round a fire pit, east of the pool. */
export const CASA_FIRE = { x: -23, z: -390 } as const;
/**
 * Casa Luma's palms (drawn with the island's other palms, client props.ts): an allée either side of the drive, a row
 * along the north lawn, the west lawn by the dock path, and the terrace's corners.
 */
export const CASA_PALMS: readonly { x: number; z: number }[] = [
  { x: -21.8, z: -426.5 }, { x: -12.2, z: -426.5 }, { x: -21.8, z: -422.5 }, { x: -12.2, z: -422.5 },
  { x: -60, z: -424.5 }, { x: -50, z: -424.5 }, { x: -40, z: -424.5 }, { x: -30, z: -424.5 },
  { x: -64.5, z: -416 }, { x: -64.5, z: -408 }, { x: -64.5, z: -396 }, { x: -64.5, z: -387 },
  { x: -15.5, z: -400.5 }, { x: -11.5, z: -392 }, { x: -15.5, z: -383.5 }, { x: -11.5, z: -374.5 },
  { x: -27.5, z: -382.8 }, { x: -31, z: -374 },
];
/** The perimeter wall along the street sides. */
export const CASA_WALL_HEIGHT = 1.5;

/** The island's bar stools, along x, 0.4 m south of its overhang. */
export const KITCHEN_STOOLS: readonly number[] = [-58.2, -56.95, -55.7, -54.45];

const QUARTER = Math.PI / 2;
const DOOR = 2.7;
const ENTRY_DOOR = 3.3;

function boxPart(surface: HouseSurface, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, solid = true, face?: HousePart['face']): HousePart {
  const part: HousePart = { surface, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom, top, solid };
  if (face) part.face = face;
  return part;
}

function piece(kind: string, x: number, z: number, yaw: number, w: number, d: number, h: number, y = 0, solid = true): HouseFurniture {
  return { kind, x, z, yaw, w, d, h, y, solid };
}

/** A piece outside the rooms (the terrace, the roof, the court). */
const outdoors = (f: HouseFurniture): HouseFurniture => ({ ...f, outdoor: true });

/** The pool's floor at x: steps down from the east end into the shallow end, then a slope to the deep end. */
export function casaPoolFloor(x: number): number {
  const fromEast = CASA_POOL.east - x;
  // Four treads, each 0.5 m deep, down to the shallow end.
  const treads = 4;
  if (fromEast < treads * 0.5) return CASA_POOL_SURFACE + 0.06 - (Math.floor(fromEast / 0.5) + 1) * ((CASA_POOL_SHALLOW + 0.06) / (treads + 1));
  const shallowEnd = treads * 0.5 + 8;
  if (fromEast < shallowEnd) return -CASA_POOL_SHALLOW;
  // Down in two steps to the deep end, which runs on to the west wall.
  if (fromEast < shallowEnd + 1) return -(CASA_POOL_SHALLOW + (CASA_POOL_DEEP - CASA_POOL_SHALLOW) / 2);
  return -CASA_POOL_DEEP;
}

/** The pool's floor as bands along x (west and east edges and the top of each), for colliders and drawing. */
export function casaPoolBands(): { west: number; east: number; top: number }[] {
  const out: { west: number; east: number; top: number }[] = [];
  const edges: number[] = [CASA_POOL.east];
  for (let i = 1; i <= 4; i++) edges.push(CASA_POOL.east - i * 0.5);
  edges.push(CASA_POOL.east - 10, CASA_POOL.east - 11, CASA_POOL.west);
  for (let i = 0; i < edges.length - 1; i++) {
    const [east, west] = [edges[i]!, edges[i + 1]!];
    out.push({ west, east, top: casaPoolFloor((west + east) / 2) });
  }
  return out;
}

/** The pool's pit, cut out of Lantern Point's ground slab (physics.ts). */
export const CASA_PIT: Pit = { ...CASA_POOL, floor: -CASA_POOL_DEEP };

/** The pool's floor as colliders: bands along x, from a little under the pit's floor up to each band's top. */
export const CASA_POOL_FLOORS: readonly StaticBox[] = casaPoolBands().map((b) => ({
  x: (b.west + b.east) / 2,
  y: (CASA_PIT.floor - 0.5 + b.top) / 2,
  z: (CASA_POOL.north + CASA_POOL.south) / 2,
  hx: (b.east - b.west) / 2,
  hy: (b.top - (CASA_PIT.floor - 0.5)) / 2,
  hz: (CASA_POOL.south - CASA_POOL.north) / 2,
}));

export function casaLuma(): House {
  const parts: HousePart[] = [];
  const doors: HouseDoor[] = [];
  const add = (p: HousePart) => parts.push(p);
  const G = CASA_GROUND;
  const U = CASA_UPPER;
  const S = CASA_STAIR;

  /**
   * A wall run on a line from `low` to `high` along it, between `bottom` and `top`, split at the given runs: glass
   * (`pane`) by default, or a door (a sliding glass pair with a glass transom over it), or another surface.
   */
  const wall = (alongX: boolean, line: number, low: number, high: number, bottom: number, top: number, side: 1 | -1, runs: [number, number, HouseSurface | 'door', number?][], fill: HouseSurface = 'pane') => {
    let at = low;
    for (const [from, to, surface, height] of [...runs, [high, high, fill] as [number, number, HouseSurface]]) {
      if (from > at + 0.001) addRun(alongX, line, at, from, bottom, top, side, fill);
      if (surface === 'door') {
        const mid = (from + to) / 2;
        const h = height ?? DOOR;
        const door: HouseDoor = { x: alongX ? mid : line, z: alongX ? line : mid, alongX, width: to - from, height: h, side, kind: 'slide' };
        if (bottom > 0) door.bottom = bottom;
        doors.push(door);
        if (top - bottom > h + 0.05) addRun(alongX, line, from, to, bottom + h, top, side, 'pane');
      } else if (to > from) addRun(alongX, line, from, to, bottom, top, side, surface);
      at = Math.max(at, to);
    }
  };
  const thickness = (surface: HouseSurface) => (surface === 'travertine' ? 0.36 : surface === 'bronze' ? 0.3 : surface === 'walnut' ? 0.16 : 0.12);
  const addRun = (alongX: boolean, line: number, a: number, b: number, bottom: number, top: number, side: 1 | -1, surface: HouseSurface) => {
    const t = thickness(surface);
    const [x0, x1, z0, z1] = alongX ? [a, b, line - t / 2, line + t / 2] : [line - t / 2, line + t / 2, a, b];
    add(boxPart(surface, x0, x1, z0, z1, bottom, top, true, { alongX, side }));
  };

  // ---- The ground floor ------------------------------------------------------------------------------------------
  // North: travertine, with a ribbon window over the kitchen counters.
  addRun(true, G.north, G.west, G.east, 0, 1.1, -1, 'travertine');
  addRun(true, G.north, G.west, G.east, 2.25, CASA_CEILING, -1, 'travertine');
  // A solid travertine panel in the ribbon, over the range, for the hood to stand against.
  wall(true, G.north, G.west, G.east, 1.1, 2.25, -1, [[G.west, -61.2, 'travertine'], [-57.7, -55.3, 'travertine'], [-51, G.east, 'travertine']]);
  // South: glass the whole length, sliding onto the terrace from the dining room and the great room.
  wall(true, G.south, G.west, G.east, 0, CASA_CEILING, 1, [
    [-58.2, -55.2, 'door'],
    [-46.4, -42.4, 'door'],
  ]);
  // West: glass, a sliding door out to the lawn and the dock.
  wall(false, G.west, G.north, G.south, 0, CASA_CEILING, -1, [[-407, -404, 'door']]);
  // East: travertine on the motor court, with the tall entrance doors into the foyer.
  wall(false, G.east, G.north, G.south, 0, CASA_CEILING, 1, [[-411.2, -408.2, 'door', ENTRY_DOOR]], 'travertine');
  // The entrance portal: a deep walnut frame standing proud of the travertine round the doors, under a bronze canopy.
  add(boxPart('walnut', G.east, G.east + 0.45, -411.9, -411.25, 0, 3.7));
  add(boxPart('walnut', G.east, G.east + 0.45, -408.15, -407.5, 0, 3.7));
  add(boxPart('walnut', G.east, G.east + 0.45, -411.9, -407.5, 3.4, 3.7));
  add(boxPart('bronze', G.east, G.east + 2.2, -412.6, -406.8, 3.7, 3.82, false));
  // The study: walnut walls off the foyer and the stair hall, a sliding walnut-framed door from the hall.
  addRun(true, -405, -31, G.east - 0.18, 0, CASA_CEILING, -1, 'walnut');
  wall(false, -31, -405, G.south - 0.06, 0, CASA_CEILING, -1, [[-402.1, -400.5, 'door']], 'walnut');
  // The great room's fireplace: a backlit onyx wall standing proud of the travertine, the fire in a slot at its foot.
  add(boxPart('onyx', -47, -41, G.north + 0.18, G.north + 0.42, 0, CASA_CEILING, true, { alongX: true, side: 1 }));
  // A stone hearth ledge across the foot of the wall (the firebox and the TV above it are drawn by the view).
  add(boxPart('travertine', -46.5, -41.5, G.north + 0.42, G.north + 0.98, 0, 0.4));
  add(boxPart('marble', -46.55, -41.45, G.north + 0.42, G.north + 1.02, 0.4, 0.45));
  // The lounge: a cream linen sofa on a walnut plinth facing the fire, two lounge chairs either side, a marble table.
  const seat = (surface: 'linen', x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, solid = false) => add(boxPart(surface, x0, x1, z0, z1, y0, y1, solid));
  add(boxPart('walnut', -46.0, -42.0, -406.15, -404.75, 0, 0.1));
  add(boxPart('linen', -46.0, -42.0, -406.15, -404.75, 0.1, 0.46, true));
  seat('linen', -46.0, -45.7, -406.15, -404.75, 0.46, 0.66); // arms
  seat('linen', -42.3, -42.0, -406.15, -404.75, 0.46, 0.66);
  seat('linen', -45.7, -42.3, -405.15, -404.75, 0.46, 0.92); // back
  for (const x of [-45.7, -44.57, -43.43]) seat('linen', x + 0.01, x + 1.13, -406.13, -405.15, 0.46, 0.56); // seat cushions
  for (const x of [-45.65, -44.55, -43.45]) seat('linen', x, x + 1.1, -405.45, -405.15, 0.56, 0.9); // back cushions
  const chair = (x: number, z: number, faceEast: boolean) => {
    const b0 = faceEast ? x - 0.45 : x + 0.2;
    const b1 = faceEast ? x - 0.2 : x + 0.45;
    add(boxPart('walnut', x - 0.45, x + 0.45, z - 0.45, z + 0.45, 0, 0.1));
    add(boxPart('linen', x - 0.45, x + 0.45, z - 0.45, z + 0.45, 0.1, 0.42, true));
    seat('linen', b0, b1, z - 0.45, z + 0.45, 0.42, 0.88);
    seat('linen', faceEast ? x - 0.2 : x - 0.45, faceEast ? x + 0.45 : x + 0.2, z - 0.43, z + 0.43, 0.42, 0.52);
  };
  chair(-46.9, -408.7, true);
  chair(-41.1, -408.7, false);
  add(boxPart('walnut', -44.7, -43.3, -409.1, -408.1, 0, 0.3, true));
  add(boxPart('marble', -45.0, -43.0, -409.25, -407.95, 0.3, 0.37, true));
  // Floors: travertine throughout, walnut in the study.
  add(boxPart('travertine', G.west + 0.18, G.east - 0.18, G.north + 0.18, -405, 0, 0.02, false));
  add(boxPart('travertine', G.west + 0.18, -31, -405, G.south - 0.06, 0, 0.02, false));
  add(boxPart('walnut', -31, G.east - 0.18, -405, G.south - 0.06, 0, 0.02, false));
  // The kitchen (drawn with its range, sink, appliances and styling by client/src/casa-luma-kitchen.ts): a handle-less
  // walnut counter run under the ribbon window with a marble top and upstand, a tall bank of integrated fridge and wine
  // fridge round the corner, and a waterfall island whose marble top runs down both ends to the floor.
  add(boxPart('walnut', -61.6, -51.4, G.north + 0.18, G.north + 0.85, 0, 0.88));
  add(boxPart('marble', -61.65, -51.35, G.north + 0.18, G.north + 0.9, 0.88, 0.94));
  add(boxPart('marble', -61.65, -51.35, G.north + 0.18, G.north + 0.25, 0.94, 1.1, false));
  add(boxPart('walnut', -51.4, -50.6, G.north + 0.18, -409.6, 0, 2.6));
  add(boxPart('walnut', -58.6, -54.2, -410.2, -408.7, 0, 0.9));
  add(boxPart('marble', -59.0, -53.8, -410.4, -408.4, 0.9, 0.98));
  add(boxPart('marble', -59.0, -58.6, -410.4, -408.4, 0, 0.9));
  add(boxPart('marble', -54.2, -53.8, -410.4, -408.4, 0, 0.9));
  // The kitchen's floor: warm walnut under the island, the travertine carrying on round the dining table.
  add(boxPart('walnut', G.west + 0.18, -50.6, G.north + 0.18, -406.2, 0, 0.025, false));
  // A teak ceiling panel over the kitchen, with its cove light.
  add(boxPart('teak', G.west + 0.18, -50.6, G.north + 0.18, -406.2, CASA_CEILING - 0.07, CASA_CEILING, false));
  // The dining table: a marble slab on two walnut plinths.
  add(boxPart('walnut', -58.4, -57.6, -402.9, -401.9, 0, 0.72));
  add(boxPart('walnut', -55.4, -54.6, -402.9, -401.9, 0, 0.72));
  add(boxPart('marble', -59.2, -53.8, -403.0, -401.8, 0.72, 0.77));
  // The floating stair: each tread a solid block to its height (the client draws thin cantilevered treads).
  for (let i = 1; i < S.risers; i++) {
    const x0 = S.west + (i - 1) * S.run;
    add(boxPart('stair', x0, x0 + S.run, S.north, S.south, 0, i * S.rise));
  }
  const stairTop = S.west + (S.risers - 1) * S.run;
  // A glass balustrade along the stair's open side, from the third tread up.
  add(boxPart('pane', S.west + 2 * S.run, stairTop, S.south - 0.02, S.south + 0.02, 0.5, CASA_CEILING, true, { alongX: true, side: 1 }));

  // ---- The roof slab: the upper floor and the terrace, with the stairwell cut out of it ---------------------------
  const slab = (w: number, e: number, n: number, s: number) => add(boxPart('slab', w, e, n, s, CASA_CEILING, CASA_UPPER_FLOOR));
  slab(G.west - 0.4, S.west, G.north - 0.4, G.south + 0.4);
  slab(stairTop, G.east + 0.2, G.north - 0.4, G.south + 0.4);
  slab(S.west, stairTop, G.north - 0.4, S.north);
  slab(S.west, stairTop, S.south, G.south + 0.4);
  // The upper level's floor where it overhangs the court and cantilevers over the pool (teak soffit underneath).
  slab(U.west, U.east, U.north, G.north - 0.4);
  slab(U.west, U.east, G.south + 0.4, U.south);
  add(boxPart('teak', U.west + 0.05, U.east - 0.05, U.north + 0.05, G.north - 0.4, CASA_CEILING - 0.04, CASA_CEILING, false));
  add(boxPart('teak', U.west + 0.05, U.east - 0.05, G.south + 0.4, U.south - 0.05, CASA_CEILING - 0.04, CASA_CEILING, false));
  // The stairwell's guard: glass round the open side up top.
  add(boxPart('pane', S.west, stairTop, S.south - 0.02, S.south + 0.02, CASA_UPPER_FLOOR, CASA_UPPER_FLOOR + 1.05, true, { alongX: true, side: 1 }));
  // And along its north edge, where the lounge's floor meets the void (nothing there before: a step north was a fall).
  add(boxPart('pane', S.west, stairTop, S.north - 0.02, S.north + 0.02, CASA_UPPER_FLOOR, CASA_UPPER_FLOOR + 1.05, true, { alongX: true, side: -1 }));
  // The terrace: glass balustrades round the ground floor's roof west of the upper level, on a travertine coping.
  const rail = CASA_UPPER_FLOOR + 1.1;
  add(boxPart('pane', G.west - 0.3, U.west, G.north - 0.32, G.north - 0.28, CASA_UPPER_FLOOR, rail, true, { alongX: true, side: -1 }));
  add(boxPart('pane', G.west - 0.3, U.west, G.south + 0.28, G.south + 0.32, CASA_UPPER_FLOOR, rail, true, { alongX: true, side: 1 }));
  add(boxPart('pane', G.west - 0.32, G.west - 0.28, G.north - 0.3, G.south + 0.3, CASA_UPPER_FLOOR, rail, true, { alongX: false, side: -1 }));
  add(boxPart('travertine', G.west + 0.2, U.west - 0.1, G.north + 0.2, G.south - 0.2, CASA_UPPER_FLOOR, CASA_UPPER_FLOOR + 0.02, false));

  // ---- The upper level ---------------------------------------------------------------------------------------------
  const u0 = CASA_UPPER_FLOOR;
  const u1 = CASA_UPPER_CEILING;
  // West: bronze, with sliding doors out onto the terrace, and glass round the master suite at the south end.
  wall(false, U.west, U.north, U.south, u0, u1, -1, [
    [U.north, -410.2, 'bronze'],
    [-410.2, -407.6, 'door'],
    [-407.6, -398, 'bronze'],
  ]);
  wall(false, U.east, U.north, U.south, u0, u1, 1, [[U.north, -398, 'bronze']]);
  // North: glass over the motor court; south: the master suite's glass end over the pool.
  wall(true, U.north, U.west, U.east, u0, u1, -1, []);
  wall(true, U.south, U.west, U.east, u0, u1, 1, []);
  // The suite's walnut partition with a doorway, and the dressing room's.
  wall(true, -400, U.west + 0.15, U.east - 0.15, u0, u1, 1, [[-36.6, -34.8, 'door']], 'walnut');
  // Floors upstairs: walnut.
  // The walnut stops at the stairwell's edge (a plate laid across it read, from the stair, as a solid ceiling).
  const stairEnd = S.west + (S.risers - 1) * S.run;
  add(boxPart('walnut', U.west + 0.15, U.east - 0.15, U.north + 0.06, S.north, u0, u0 + 0.02, false));
  add(boxPart('walnut', U.west + 0.15, U.east - 0.15, S.south, U.south - 0.06, u0, u0 + 0.02, false));
  add(boxPart('walnut', stairEnd, U.east - 0.15, S.north, S.south, u0, u0 + 0.02, false));
  // The roof: a thin floating plate proud of the walls all round.
  add(boxPart('roof', U.west - 0.6, U.east + 0.6, U.north - 0.6, U.south + 0.6, u1, CASA_ROOF));

  // ---- The grounds -------------------------------------------------------------------------------------------------
  const L = CASA_LOT;
  const wallTop = CASA_WALL_HEIGHT;
  // The perimeter: a travertine wall along the street sides, the gate opening in it on the middle street.
  add(boxPart('travertine', L.west, CASA_GATE.x - CASA_GATE.half - 0.5, L.north, L.north + 0.5, 0, wallTop, true, { alongX: true, side: -1 }));
  add(boxPart('travertine', CASA_GATE.x + CASA_GATE.half + 0.5, L.east, L.north, L.north + 0.5, 0, wallTop, true, { alongX: true, side: -1 }));
  add(boxPart('travertine', L.east - 0.5, L.east, L.north + 0.5, -370.3, 0, wallTop, true, { alongX: false, side: 1 }));
  // Clipped hedges inside the street walls, a green mass over them seen from the street.
  const H = 2.1;
  add(boxPart('hedge', L.west + 4, CASA_GATE.x - CASA_GATE.half - 0.5, L.north + 0.5, L.north + 1.5, 0, H));
  add(boxPart('hedge', CASA_GATE.x + CASA_GATE.half + 0.5, L.east - 0.5, L.north + 0.5, L.north + 1.5, 0, H));
  add(boxPart('hedge', L.east - 1.5, L.east - 0.5, L.north + 1.5, -404.5, 0, H));
  add(boxPart('hedge', L.east - 1.5, L.east - 0.5, -397, -371, 0, H));
  // The gate piers, taller, in bronze-capped travertine.
  for (const s of [-1, 1]) {
    const x = CASA_GATE.x + s * (CASA_GATE.half + 0.25);
    add(boxPart('travertine', x - 0.45, x + 0.45, L.north - 0.1, L.north + 0.6, 0, 2.6));
    add(boxPart('bronze', x - 0.5, x + 0.5, L.north - 0.15, L.north + 0.65, 2.6, 2.7, false));
  }
  // The motor court's reflecting basin: a low travertine rim (collider as a square round it) with the sculpture inside.
  const C = CASA_COURT;
  add(boxPart('basin', C.x - C.basin, C.x + C.basin, C.z - C.basin, C.z + C.basin, 0, 0.55));
  // The fire lounge: travertine benches on three sides, open to the pool.
  const F = CASA_FIRE;
  add(boxPart('travertine', F.x - 3.8, F.x + 3.8, F.z - 4.3, F.z - 3.6, 0, 0.42));
  add(boxPart('travertine', F.x - 3.8, F.x - 3.1, F.z - 3.6, F.z + 3.4, 0, 0.42));
  add(boxPart('travertine', F.x + 3.1, F.x + 3.8, F.z - 3.6, F.z + 3.4, 0, 0.42));
  // The pool's coping: travertine flush with the terrace on three sides; the south edge is the knife-edge weir.
  const P = CASA_POOL;
  add(boxPart('coping', P.west - 0.5, P.east + 0.5, P.north - 0.5, P.north, 0, 0.03, false));
  add(boxPart('coping', P.west - 0.5, P.west, P.north, P.south, 0, 0.03, false));
  add(boxPart('coping', P.east, P.east + 0.5, P.north, P.south, 0, 0.03, false));
  add(boxPart('weir', P.west - 0.5, P.east + 0.5, P.south, P.south + 0.35, -0.18, -0.03, false));
  add(boxPart('water', P.west, P.east, P.north, P.south + 0.12, CASA_POOL_SURFACE - 0.01, CASA_POOL_SURFACE, false));

  // ---- Furniture ---------------------------------------------------------------------------------------------------
  const ceil = CASA_CEILING;
  const furniture: HouseFurniture[] = [
    // Dining: ten chairs round the marble table, a pair of pendants over it.
    ...[-58.4, -56.5, -54.6].flatMap((x) => [piece('casa/dining-chair', x, -403.6, 0, 0.58, 0.6, 1.03), piece('casa/dining-chair', x, -401.2, Math.PI, 0.58, 0.6, 1.03)]),
    piece('casa/dining-chair', -59.8, -402.4, QUARTER, 0.58, 0.6, 1.03),
    piece('casa/dining-chair', -53.2, -402.4, -QUARTER, 0.58, 0.6, 1.03),
    piece('estate/pendant-globe', -57.5, -402.4, 0, 0.43, 0.43, 0.95, ceil - 0.95, false),
    piece('estate/pendant-globe', -55.5, -402.4, 0, 0.43, 0.43, 0.95, ceil - 0.95, false),
    // The kitchen island's stools (drawn by casa-luma-kitchen.ts: no model of their own) and a tall plant at the glass.
    ...KITCHEN_STOOLS.map((x) => piece('casa/stool', x, -407.95, 0, 0.45, 0.45, 0.72)),
    piece('estate/plant-potted', -61.2, -409.4, 0, 0.6, 0.6, 1.7),
    // The great room: the lounge round the fire (parts above); a plant in each corner.
    piece('estate/plant-potted', -49.4, -411.4, 0, 0.6, 0.6, 1.4),
    piece('estate/plant-potted', -39.2, -399.4, 0, 0.6, 0.6, 1.4),
    // The stair hall: a sculpture vase on a side table under the stair's top, a plant.
    piece('casa/side-table', -36.5, -400.2, 0, 0.38, 0.38, 0.76),
    piece('casa/vase', -36.5, -400.2, 0, 0.14, 0.14, 0.5, 0.76, false),
    // The foyer: a bench of planters either side of the doors, a pendant.
    piece('estate/plant-potted', -26.2, -412.2, 0, 0.6, 0.6, 1.4),
    piece('estate/plant-potted', -26.2, -406.0, 0, 0.6, 0.6, 1.4),
    piece('estate/pendant-globe', -28.5, -409.5, 0, 0.43, 0.43, 0.95, ceil - 0.95, false),
    // The study: lounge chairs by the glass, a leather ottoman; the desk is part of the room (parts above).
    piece('estate/armchair-modern', -29.8, -398.8, Math.PI, 0.82, 0.99, 1.02),
    piece('estate/ottoman-leather', -28.2, -398.8, 0, 0.88, 0.62, 0.45),
    // Upstairs: the lounge over the court, the master suite at the cantilever's end.
    piece('casa/sofa', -32, -417.6, 0, 2.74, 0.92, 1.0, u0),
    piece('casa/coffee-table', -32, -415.4, 0, 1.2, 1.2, 0.37, u0),
    piece('estate/armchair-modern', -35.6, -415.4, QUARTER, 0.82, 0.99, 1.02, u0),
    // The bed's nightstands, each with a vase, and a sofa and plant facing the view at the glass end.
    piece('casa/side-table', -34.65, -399.3, 0, 0.38, 0.38, 0.55, u0),
    piece('casa/side-table', -29.35, -399.3, 0, 0.38, 0.38, 0.55, u0),
    piece('casa/vase', -34.65, -399.3, 0, 0.12, 0.12, 0.38, u0 + 0.55, false),
    piece('casa/sofa', -32, -389.6, 0, 2.74, 0.92, 1.0, u0),
    piece('estate/plant-potted', -27.2, -385.4, 0, 0.6, 0.6, 1.4, u0),
    piece('estate/plant-potted', -36.8, -385.4, 0, 0.6, 0.6, 1.4, u0),
    piece('estate/lounge-chair-mid-century', -35, -386.4, Math.PI, 1.01, 1.19, 1.0, u0),
    piece('estate/lounge-chair-mid-century', -29, -386.4, Math.PI, 1.01, 1.19, 1.0, u0),
    piece('estate/plant-potted', -37.2, -419.2, 0, 0.6, 0.6, 1.4, u0),
    // The roof terrace: planters along the balustrade.
    ...[-60, -52, -44].map((x) => outdoors(piece('casa/planter', x, G.north + 0.55, 0, 1.26, 0.46, 0.45, u0))),
    // Outside: the fire pit in the lounge, planters by the entrance.
    outdoors(piece('casa/fire-pit', F.x, F.z, 0, 1.44, 1.44, 0.39)),
    outdoors(piece('estate/plant-potted', -23.9, -412.6, 0, 0.6, 0.6, 1.5)),
    outdoors(piece('estate/plant-potted', -23.9, -406.8, 0, 0.6, 0.6, 1.5)),
  ];
  // The study's desk (walnut on a bronze frame), its chair, and the bookshelves along its north wall.
  add(boxPart('walnut', -29.6, -27.6, -403.3, -402.3, 0.72, 0.77));
  add(boxPart('bronze', -29.55, -29.45, -403.25, -402.35, 0, 0.72));
  add(boxPart('bronze', -27.75, -27.65, -403.25, -402.35, 0, 0.72));
  add(boxPart('walnut', -30.8, -25.4, -404.92, -404.5, 0, 2.6));
  furniture.push(piece('estate/armchair-modern', -28.6, -404.0, 0, 0.82, 0.99, 1.02));

  // The master bed (a low upholstered platform and a tall headboard on the walnut partition), drawn and collided as parts.
  add(boxPart('walnut', -33.2, -30.8, -399.8, -397.4, u0, u0 + 0.32));
  add(boxPart('linen', -33.1, -30.9, -399.75, -397.5, u0 + 0.32, u0 + 0.58));
  add(boxPart('leather', -34.2, -29.8, -399.92, -399.75, u0, u0 + 1.4));
  // Pillows against the headboard, a throw across the foot, and a leather bench at the end of the bed.
  add(boxPart('linen', -32.95, -32.1, -399.7, -399.25, u0 + 0.58, u0 + 0.74, false));
  add(boxPart('linen', -31.9, -31.05, -399.7, -399.25, u0 + 0.58, u0 + 0.74, false));
  add(boxPart('leather', -33.12, -30.88, -398.3, -397.7, u0 + 0.58, u0 + 0.6, false));
  add(boxPart('leather', -33, -31, -397, -396.5, u0, u0 + 0.45));
  // Built-in loungers on the terrace by the pool: teak frames with linen cushions.
  for (const x of [-60, -56.5, -53, -49.5]) {
    add(boxPart('teak', x - 0.38, x + 0.38, -396.2, -394.2, 0, 0.3));
    add(boxPart('linen', x - 0.36, x + 0.36, -396.15, -394.25, 0.3, 0.38, false));
  }

  const safe = { x: G.east - 0.18, z: -401.5, facing: -QUARTER, pad: { x: G.east - 1.15, z: -401.5 } };
  const rooms: HouseRoom[] = [
    // The ground floor (the study, the hall and the rest share one ceiling height).
    {
      west: G.west, east: G.east, north: G.north, south: G.south, ceiling: CASA_CEILING,
      // The stairwell and the hall at its foot: the camera may rise through the void to the upper ceiling.
      well: { west: S.west - 4, east: S.west + (S.risers - 1) * S.run + 0.6, north: G.north, south: S.south + 1.2, ceiling: CASA_UPPER_CEILING },
    },
    // The upper level: the stairwell rises into its north half.
    { west: U.west, east: U.east, north: U.north, south: U.south, ceiling: CASA_UPPER_CEILING, floor: CASA_UPPER_FLOOR },
  ];
  return {
    id: 'casa',
    buildings: ['estate-casa-luma'],
    parts,
    doors,
    furniture,
    rooms,
    safe,
    lights: [
      { x: -44, y: 3.4, z: -405.5 },
      { x: -56.4, y: 2.7, z: -409.2 },
      { x: -28, y: 3.4, z: -401.5 },
      { x: -32, y: 6.9, z: -392 },
      { x: -32, y: 6.9, z: -414 },
      { x: -28, y: 3.4, z: -409.5 },
    ],
    bounds: { west: G.west - 1, east: G.east + 1, north: U.north - 1, south: U.south + 1, top: CASA_ROOF + 0.5 },
  };
}
