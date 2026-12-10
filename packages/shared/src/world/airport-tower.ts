import type { StaticBox } from '../casino/geometry';
import { AIRPORT_ISLAND, AIRPORT_ORIGIN } from './isla-larga';

/**
 * The airport's control tower: a concrete shaft on a low base building, on the apron between the hangars and the
 * terminal's end, with a glazed cab leaning out over the top and a mast above it. Plan (metres, x east, z south): the
 * shaft is 8 m square 428 m east and 24 m south of the airport's origin (west of the terminal), 30 m high; the cab on
 * top is 13 m across and 5 m high, its floor a walkway ring that oversails the shaft; the base building is 20 x 14 m and 5 m high around the shaft's foot.
 *
 * It can be climbed: a door in the base building's south side leads to a door in the shaft, and inside the shaft a
 * stair winds up round a solid core, a flight along each wall and a landing in each corner, to a hatch in the cab's
 * floor. Every solid is a collider (airportTowerStatics), so the server, prediction and bullets agree on it: the
 * base's walls and roof, the shaft's walls, the core, every tread and landing, the cab's floor, glazing and roof. The
 * client draws the same parts (client airport-tower-view.ts).
 */
export const AIRPORT_TOWER = {
  x: AIRPORT_ORIGIN.x + 428,
  z: AIRPORT_ISLAND.north + 24,
  /** The shaft's half-width and its top (the cab's floor). */
  shaft: 4,
  shaftTop: 30,
  /** The cab's half-width at its floor, and its roof's height. */
  cab: 6.5,
  cabTop: 35.6,
  /** The base building's half-sizes and height. */
  baseX: 10,
  baseZ: 7,
  baseTop: 5,
  /** The mast's top (drawn; too thin to collide). */
  mastTop: 44,
  /** Wall thicknesses: the shaft's and the base building's; the base's roof slab, and the cab's floor and roof. */
  shaftWall: 0.4,
  baseWall: 0.3,
  slab: 0.3,
  /** The base building's door: in its south side, its centre this far along x from the tower's centre. */
  baseDoorX: -6,
  baseDoorWidth: 1.8,
  /** Both doors' head. */
  doorHead: 2.3,
  /** The cab's glazing as colliders: how far out its faces stand from the centre (the drawn glass leans out past them). */
  glass: 5.3,
} as const;

/**
 * The stair inside the shaft: a lane TOWER_STAIR_LANE wide round the core, along each wall a flight of TOWER_STAIR_TREADS treads
 * and then a corner landing (TOWER_STAIR_TREADS + 1 risers), TOWER_STAIR_SIDES flights in all from the floor to the cab. It starts
 * in the south-west corner by the shaft's door, runs east along the south wall, north up the east wall, west along the
 * north wall and south down the west wall, round and round, and comes out in the north-west corner through the hatch.
 */
export const TOWER_STAIR_LANE = 1.5;
export const TOWER_STAIR_TREADS = 14;
export const TOWER_STAIR_SIDES = 11;
const TOWER_STAIR_THICK = 0.3;
/** The shaft's inside half-width. */
const INNER = AIRPORT_TOWER.shaft - AIRPORT_TOWER.shaftWall;
/** The core's half-width: the shaft's inside less the lane. */
export const TOWER_STAIR_CORE = INNER - TOWER_STAIR_LANE;
/** Each riser's height: from the floor to the cab's floor in TOWER_STAIR_SIDES flights. */
export const TOWER_STAIR_RISE = AIRPORT_TOWER.shaftTop / (TOWER_STAIR_SIDES * (TOWER_STAIR_TREADS + 1));

/** The hatch in the cab's floor over the stair's last flight and landing (relative to the tower's centre). */
export const TOWER_HATCH = { x0: -INNER, x1: TOWER_STAIR_CORE, z0: -INNER, z1: -TOWER_STAIR_CORE } as const;

/** The shaft's door in its south wall (x relative to the tower's centre), onto the stair's first corner. */
export const SHAFT_DOOR = { x0: -INNER + 0.1, x1: -TOWER_STAIR_CORE - 0.1 } as const;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

export interface StairStep extends StaticBox {
  /** The tread's top. */
  top: number;
  /** A corner landing rather than a tread. */
  landing: boolean;
}

/** The stair's treads and landings, from the bottom up (world coordinates). */
export function towerStair(): StairStep[] {
  const t = AIRPORT_TOWER;
  const c = TOWER_STAIR_CORE;
  const run = (2 * c) / TOWER_STAIR_TREADS;
  const out: StairStep[] = [];
  // Each flight in its own frame, `u` along it from -c to +c and `v` across its lane from the core to the wall, turned
  // onto its wall: [x0, x1, z0, z1] relative to the tower's centre.
  const place = (side: number, u0: number, u1: number, v0: number, v1: number): [number, number, number, number] => {
    switch (side % 4) {
      case 0: return [u0, u1, v0, v1]; // along the south wall, going east
      case 1: return [v0, v1, -u1, -u0]; // up the east wall, going north
      case 2: return [-u1, -u0, -v1, -v0]; // along the north wall, going west
      default: return [-v1, -v0, u0, u1]; // down the west wall, going south
    }
  };
  for (let side = 0; side < TOWER_STAIR_SIDES; side++) {
    for (let k = 0; k <= TOWER_STAIR_TREADS; k++) {
      const top = (side * (TOWER_STAIR_TREADS + 1) + k + 1) * TOWER_STAIR_RISE;
      const landing = k === TOWER_STAIR_TREADS;
      const [u0, u1] = landing ? [c, INNER] : [-c + k * run, -c + (k + 1) * run];
      const [x0, x1, z0, z1] = place(side, u0, u1, c, INNER);
      out.push({ ...box(t.x + x0, t.x + x1, Math.max(0, top - TOWER_STAIR_THICK), top, t.z + z0, t.z + z1), top, landing });
    }
  }
  return out;
}

/**
 * The tower's solids, in a fixed order: the base building (walls round its door, then its roof round the shaft), the
 * shaft's walls (round its door), the cab (floor round the hatch, the hatch's rail, glazing, roof), the core, then the
 * stair from the bottom up.
 */
export function airportTowerStatics(): StaticBox[] {
  const t = AIRPORT_TOWER;
  const { x, z } = t;
  const out: StaticBox[] = [];
  // The base building: four walls, the south one round its door, and its roof slab round the shaft.
  const [bw, be, bn, bs, bt, w] = [x - t.baseX, x + t.baseX, z - t.baseZ, z + t.baseZ, t.baseTop, t.baseWall];
  const [d0, d1] = [x + t.baseDoorX - t.baseDoorWidth / 2, x + t.baseDoorX + t.baseDoorWidth / 2];
  out.push(box(bw, be, 0, bt, bn, bn + w), box(bw, bw + w, 0, bt, bn + w, bs - w), box(be - w, be, 0, bt, bn + w, bs - w));
  out.push(box(bw, d0, 0, bt, bs - w, bs), box(d1, be, 0, bt, bs - w, bs), box(d0, d1, t.doorHead, bt, bs - w, bs));
  const s = t.shaft;
  const roof = (x0: number, x1: number, z0: number, z1: number) => box(x0, x1, bt - t.slab, bt, z0, z1);
  out.push(roof(bw + w, be - w, bn + w, z - s), roof(bw + w, be - w, z + s, bs - w), roof(bw + w, x - s, z - s, z + s), roof(x + s, be - w, z - s, z + s));
  // The shaft: four walls from the ground to the cab's floor, the south one round its door at the foot of the stair.
  const sw = t.shaftWall;
  const top = t.shaftTop - t.slab;
  const [sd0, sd1] = [x + SHAFT_DOOR.x0, x + SHAFT_DOOR.x1];
  out.push(box(x - s, x + s, 0, top, z - s, z - s + sw), box(x - s, x - s + sw, 0, top, z - s + sw, z + s - sw), box(x + s - sw, x + s, 0, top, z - s + sw, z + s - sw));
  out.push(box(x - s, sd0, 0, top, z + s - sw, z + s), box(sd1, x + s, 0, top, z + s - sw, z + s), box(sd0, sd1, t.doorHead, top, z + s - sw, z + s));
  // The cab: its floor round the hatch; a rail along the hatch's edges over the drop, leaving the way off the top
  // landing open; the glazing (a face on each side and a block across each corner); the roof.
  const [c, h] = [t.cab, TOWER_HATCH];
  const floor = (x0: number, x1: number, z0: number, z1: number) => box(x + x0, x + x1, top, t.shaftTop, z + z0, z + z1);
  out.push(floor(-c, c, h.z1, c), floor(-c, c, -c, h.z0), floor(-c, h.x0, h.z0, h.z1), floor(h.x1, c, h.z0, h.z1));
  out.push(box(x + h.x1, x + h.x1 + 0.08, t.shaftTop, t.shaftTop + 1, z + h.z0, z + h.z1));
  out.push(box(x - TOWER_STAIR_CORE, x + h.x1 + 0.08, t.shaftTop, t.shaftTop + 1, z + h.z1, z + h.z1 + 0.08));
  const [g, gt, ceiling] = [t.glass, 0.1, t.cabTop - t.slab];
  const flat = g * Math.tan(Math.PI / 8) * 1.7;
  out.push(box(x - flat, x + flat, t.shaftTop, ceiling, z - g - gt, z - g), box(x - flat, x + flat, t.shaftTop, ceiling, z + g, z + g + gt));
  out.push(box(x - g - gt, x - g, t.shaftTop, ceiling, z - flat, z + flat), box(x + g, x + g + gt, t.shaftTop, ceiling, z - flat, z + flat));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [ax0, ax1] = sx > 0 ? [flat, g + gt] : [-g - gt, -flat];
    const [az0, az1] = sz > 0 ? [flat, g + gt] : [-g - gt, -flat];
    out.push(box(x + ax0, x + ax1, t.shaftTop, ceiling, z + az0, z + az1));
  }
  out.push(box(x - c, x + c, ceiling, t.cabTop, z - c, z + c));
  // The core the stair winds round, and the stair.
  out.push(box(x - TOWER_STAIR_CORE, x + TOWER_STAIR_CORE, 0, top, z - TOWER_STAIR_CORE, z + TOWER_STAIR_CORE));
  for (const step of towerStair()) out.push({ x: step.x, y: step.y, z: step.z, hx: step.hx, hy: step.hy, hz: step.hz });
  return out;
}
