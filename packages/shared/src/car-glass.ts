import type { Ray } from './combat';
import { ARMORED_TRUCK_SHAPE, CAR_CLASSES, carClassIndex, CHEETAH, isArmoredTruckId, PICKUP_SHAPE, type VehicleState } from './vehicle';
import { DESTROYER_HELM } from './warship';

/**
 * Car glass, and the people behind it. Every car shares the Cheetah's collision box for driving, but a bullet meets the
 * car it's drawn as: a lower body (doors, bonnet, boot) that stops it, and a glasshouse above the beltline whose panes
 * let it through to whoever sits inside. The glasshouse is a prism: vertical side windows, a windscreen and a rear
 * window sloped between the beltline and the roof, measured off each car model's glass in the fitted car frame
 * (forward -Z, road at y = 0, +X to the car's right; tools measured them the way car-fleet.ts fits the models).
 *
 * Which panes are cracked or gone is the car's state (`VehicleState.glass`, two bits a pane, sent); cracks and shards
 * are the clients'.
 */

export const Pane = { Windscreen: 0, Rear: 1, FrontLeft: 2, RearLeft: 3, FrontRight: 4, RearRight: 5 } as const;
export type Pane = (typeof Pane)[keyof typeof Pane];
export const PANES = 6;
/** A pane's level: 0 whole, 1 holed, 2 spider-webbed, 3 gone. */
/** Spider-webbed: still in the frame (a laminated windscreen after a hard crash). */
export const WEBBED = 2;
export const SHATTERED = 3;
/** Every pane gone (a blown-up car). */
export const ALL_SHATTERED = 0xfff;

export interface CarCabin {
  /** Bottom of the side glass (the beltline) and top of the glass (the roof), m above the road. */
  belt: number;
  roof: number;
  /** Where the windscreen meets the beltline and the roof, along the car (forward negative). */
  frontLow: number;
  frontHigh: number;
  /** Where the rear window meets the beltline and the roof. */
  rearLow: number;
  rearHigh: number;
  /** Half the width across the side windows. */
  halfWidth: number;
  /** Along the car: front side windows ahead of this, rear side windows behind it (the B pillar). */
  split: number;
  /** The driver's hip point, as car-styles.ts sits drivers (the left seat). */
  seat: readonly [number, number, number];
  /** How far behind the front seats the rear row's hips are, m (0 for a two-seater). */
  rearRow: number;
  /** Half the body's width, and the sill height (below it a round passes under the car). */
  bodyHalfWidth: number;
  sill: number;
  /** Half the body's length where it isn't the shared Cheetah box (the cash truck's). */
  bodyHalfLength?: number;
}

const cabin = (belt: number, roof: number, front: [number, number], rear: [number, number], halfWidth: number, bodyHalfWidth: number, seat: [number, number, number], split: number, rearRow = 0): CarCabin => ({
  belt,
  roof,
  frontLow: front[0],
  frontHigh: front[1],
  rearLow: rear[0],
  rearHigh: rear[1],
  halfWidth,
  split,
  seat,
  rearRow,
  bodyHalfWidth,
  sill: 0.18,
});

/**
 * Cabins in CAR_CLASSES order (cheetah, sedan, wagon, compact, pickup, taxi), then the police cruiser. The seats are
 * car-styles.ts's driver hips; the rear rows were measured off cross-sections of
 * the fitted models through the driver's line (the rear cushion and seatback, the hip as far ahead of it as up front).
 */
export const CABINS: readonly CarCabin[] = [
  cabin(0.8, 1.06, [-0.9, -0.3], [0.65, 0.62], 0.8, CHEETAH.halfWidth, [-0.37, 0.29, -0.22], 0.23),
  cabin(0.94, 1.29, [-1.16, -0.41], [1.62, 1.06], 0.76, 0.93, [-0.35, 0.43, -0.14], 0.19, 0.85),
  cabin(1.15, 1.6, [-1.05, -0.27], [2.07, 1.7], 0.72, 0.92, [-0.405, 0.69, 0], 0.3, 0.81),
  cabin(0.92, 1.23, [-0.6, 0.05], [1.94, 1.25], 0.74, 0.95, [-0.43, 0.48, 0.39], 0.95),
  // The crew-cab pickup is its own 5.2 m box (PICKUP_SHAPE), so rounds meet its body out to its own bumpers.
  { ...cabin(1.196, 1.594, [-1.446, -0.831], [0.717, 0.683], 0.729, PICKUP_SHAPE.halfWidth, [-0.387, 0.86, -0.569], -0.251), bodyHalfLength: PICKUP_SHAPE.halfLength },
  // The taxi is the police cruiser's car without the push bar: its measurements, scaled 1.017 and 0.037 m forward.
  cabin(0.83, 1.22, [-0.85, -0.25], [1.49, 1.08], 0.7, 0.85, [-0.366, 0.53, -0.144], 0.19, 0.81),
];
export const POLICE_CABIN: CarCabin = cabin(0.82, 1.2, [-0.8, -0.21], [1.5, 1.1], 0.69, 0.84, [-0.36, 0.52, -0.105], 0.22, 0.8);

/**
 * The cash truck: armoured all over, its glass bulletproof. The body is its whole box (sill to the box roof, its own
 * length), and the glasshouse is empty (the beltline above the roof), so every round stops on the truck and nobody
 * inside can be shot. Its cab seat is where car-styles ARMORED_STYLE sits the crew's driver.
 */
export const ARMORED_CABIN: CarCabin = {
  ...cabin(2.4, 2.35, [-1.5, -1.5], [-0.4, -0.4], 0.9, ARMORED_TRUCK_SHAPE.halfWidth, [-0.53, 1.12, -0.55], -1),
  sill: 0.35,
  bodyHalfLength: ARMORED_TRUCK_SHAPE.halfLength,
};

if (CABINS.length !== CAR_CLASSES.length) throw new Error('a cabin per car class');

export function carCabin(v: Pick<VehicleState, 'id' | 'police'>): CarCabin {
  if (isArmoredTruckId(v.id)) return ARMORED_CABIN;
  return v.police ? POLICE_CABIN : CABINS[carClassIndex(v.id)]!;
}

export const paneLevel = (glass: number | undefined, pane: number): number => ((glass ?? 0) >> (pane * 2)) & 3;
export const withPane = (glass: number | undefined, pane: number, level: number): number =>
  ((glass ?? 0) & ~(3 << (pane * 2))) | (Math.max(0, Math.min(SHATTERED, level)) << (pane * 2));
/** The panes that are gone, a bit each (for drawing). */
export function shatteredMask(glass: number | undefined): number {
  let m = 0;
  for (let p = 0; p < PANES; p++) if (paneLevel(glass, p) === SHATTERED) m |= 1 << p;
  return m;
}

/**
 * A hit on a pane: a round holes it, a second spider-webs it, a third (or one heavy round) takes it out.
 * Returns the new glass word.
 */
export const HEAVY_ROUND = 60;
export function hitPane(glass: number | undefined, pane: number, damage: number): number {
  const level = paneLevel(glass, pane);
  return withPane(glass, pane, damage >= HEAVY_ROUND ? SHATTERED : level + 1);
}

/** A point in the car's frame from a world point, for a car at (x, y, z) facing `yaw`. */
export function toCarFrame(pose: { x: number; y: number; z: number; yaw: number }, wx: number, wy: number, wz: number): [number, number, number] {
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  const dx = wx - pose.x;
  const dz = wz - pose.z;
  return [dx * c - dz * s, wy - pose.y, dx * s + dz * c];
}

/** A world point from one in the car's frame. */
export function fromCarFrame(pose: { x: number; y: number; z: number; yaw: number }, lx: number, ly: number, lz: number): [number, number, number] {
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return [pose.x + lx * c + lz * s, pose.y + ly, pose.z - lx * s + lz * c];
}

/**
 * Which pane a point on (or near) the glasshouse is on: the face of the prism it's nearest. Null below the beltline
 * (lights and body share some models' glass material) or above the roof. The client sorts its glass vertices with
 * this, so a pane the server says is gone is the glass that's drawn there.
 */
export function paneAt(c: CarCabin, x: number, y: number, z: number): Pane | null {
  if (y < c.belt - 0.06 || y > c.roof + 0.08) return null;
  const f = frontPlane(c);
  const r = rearPlane(c);
  const dFront = Math.abs(f.ny * y + f.nz * z - f.d);
  const dRear = Math.abs(r.ny * y + r.nz * z - r.d);
  const dSide = c.halfWidth - Math.abs(x);
  const side = Math.abs(dSide);
  if (dFront <= dRear && dFront < side) return Pane.Windscreen;
  if (dRear < side) return Pane.Rear;
  const front = z < c.split;
  return x < 0 ? (front ? Pane.FrontLeft : Pane.RearLeft) : front ? Pane.FrontRight : Pane.RearRight;
}

interface Plane2 {
  ny: number;
  nz: number;
  d: number;
}

/** The windscreen's plane in (y, z): outward normal forward and up. */
function frontPlane(c: CarCabin): Plane2 {
  const dy = c.roof - c.belt;
  const dz = c.frontHigh - c.frontLow;
  const l = Math.hypot(dy, dz);
  const ny = dz / l;
  const nz = -dy / l;
  return { ny, nz, d: ny * c.belt + nz * c.frontLow };
}

/** The rear window's plane: outward normal back and up. */
function rearPlane(c: CarCabin): Plane2 {
  const dy = c.roof - c.belt;
  const dz = c.rearHigh - c.rearLow;
  const l = Math.hypot(dy, dz);
  const ny = -dz / l;
  const nz = dy / l;
  return { ny, nz, d: ny * c.belt + nz * c.rearLow };
}

/** Faces of the glasshouse, in the order clip() tries them. */
const Face = { Belt: 0, Roof: 1, Left: 2, Right: 3, Front: 4, Rear: 5 } as const;

/** The span [t0, t1] a ray spends inside a convex solid given as planes n·p <= d, and the faces it enters and leaves by. */
function clip(planes: readonly (readonly [number, number, number, number])[], o: readonly number[], d: readonly number[], max: number): { t0: number; t1: number; enter: number; leave: number } | null {
  let t0 = 0;
  let t1 = max;
  let enter = -1;
  let leave = -1;
  for (let i = 0; i < planes.length; i++) {
    const [nx, ny, nz, pd] = planes[i]!;
    const denom = nx * d[0]! + ny * d[1]! + nz * d[2]!;
    const num = pd - (nx * o[0]! + ny * o[1]! + nz * o[2]!);
    if (Math.abs(denom) < 1e-9) {
      if (num < 0) return null;
      continue;
    }
    const t = num / denom;
    if (denom < 0) {
      if (t > t0) {
        t0 = t;
        enter = i;
      }
    } else if (t < t1) {
      t1 = t;
      leave = i;
    }
    if (t0 > t1) return null;
  }
  return { t0, t1, enter, leave };
}

function cabinPlanes(c: CarCabin): [number, number, number, number][] {
  const f = frontPlane(c);
  const r = rearPlane(c);
  return [
    [0, -1, 0, -c.belt],
    [0, 1, 0, c.roof],
    [-1, 0, 0, c.halfWidth],
    [1, 0, 0, c.halfWidth],
    [0, f.ny, f.nz, f.d],
    [0, r.ny, r.nz, r.d],
  ];
}

function bodyPlanes(c: CarCabin): [number, number, number, number][] {
  return [
    [0, -1, 0, -c.sill],
    [0, 1, 0, c.belt],
    [-1, 0, 0, c.bodyHalfWidth],
    [1, 0, 0, c.bodyHalfWidth],
    [0, 0, -1, c.bodyHalfLength ?? CHEETAH.halfLength],
    [0, 0, 1, c.bodyHalfLength ?? CHEETAH.halfLength],
  ];
}

const CABIN_PLANES = new Map<CarCabin, [number, number, number, number][]>();
const BODY_PLANES = new Map<CarCabin, [number, number, number, number][]>();
const planesOf = (c: CarCabin, body: boolean): [number, number, number, number][] => {
  const cache = body ? BODY_PLANES : CABIN_PLANES;
  let p = cache.get(c);
  if (!p) cache.set(c, (p = body ? bodyPlanes(c) : cabinPlanes(c)));
  return p;
};

/** The pane a face of the glasshouse is, at a point on it (side windows split at the B pillar). Null for the belt and roof. */
function paneOfFace(c: CarCabin, face: number, z: number): Pane | null {
  switch (face) {
    case Face.Front:
      return Pane.Windscreen;
    case Face.Rear:
      return Pane.Rear;
    case Face.Left:
      return z < c.split ? Pane.FrontLeft : Pane.RearLeft;
    case Face.Right:
      return z < c.split ? Pane.FrontRight : Pane.RearRight;
    default:
      return null;
  }
}

/** Head and torso of whoever sits in the driver's seat, from the hip point (the seated pose reclines about 33 degrees). */
export const SEATED_HEAD: readonly [number, number, number] = [0, 0.64, 0.2];
export const SEATED_HEAD_RADIUS = 0.15;
/** The torso, as spheres up the reclined spine. */
export const SEATED_TORSO: readonly (readonly [number, number, number])[] = [
  [0, 0.14, 0.06],
  [0, 0.3, 0.1],
  [0, 0.45, 0.15],
];
export const SEATED_TORSO_RADIUS = 0.19;

/** Where a ray (car frame) first meets a sphere, or null. */
function sphereT(o: readonly number[], d: readonly number[], cx: number, cy: number, cz: number, r: number): number | null {
  const ox = o[0]! - cx;
  const oy = o[1]! - cy;
  const oz = o[2]! - cz;
  const b = ox * d[0]! + oy * d[1]! + oz * d[2]!;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : cc <= 0 ? 0 : null;
}

/**
 * A car seat's hip point from the driver's (seat 0): 1 is the front passenger (mirrored across the car), 2 the rear
 * seat behind the driver and 3 the one behind the passenger, `rearRow` back (the cabin's, seats.ts).
 */
export function carSeatHip(driver: readonly [number, number, number], seat: number, rearRow: number): [number, number, number] {
  const right = seat % 2 === 1;
  return [right ? -driver[0] : driver[0], driver[1], seat >= 2 ? driver[2] + rearRow : driver[2]];
}

/**
 * How much smaller than full size whoever sits in a seat of `c` is drawn: the client shrinks a body until the top of
 * its head is a few centimetres under the headliner (seated-pose.ts `fitToRoof`), so the head and torso the server
 * aims at are where they are drawn. 1 when the head clears.
 */
function seatedScale(c: CarCabin): number {
  // Never below the client's floor (fitToRoof's 0.8): a very low roof leaves the head near the headliner instead.
  return Math.min(1, Math.max(SEATED_FLOOR, (c.roof - HEAD_CLEARANCE - c.seat[1]) / SEATED_HEAD[1]));
}

/** The smallest a seated body is drawn (client seated-pose.ts fitToRoof). */
const SEATED_FLOOR = 0.8;

/** The head's centre under the roof, at the lowest: its top (0.2 m over the centre) 4 cm under the headliner. */
const HEAD_CLEARANCE = 0.24;

/** Where the head of whoever sits in seat `seat` is, car frame: `SEATED_HEAD` over the hip, at the size it is drawn. */
export function cabinHead(c: CarCabin, seat = 0): [number, number, number] {
  const [sx, sy, sz] = seat ? carSeatHip(c.seat, seat, c.rearRow) : c.seat;
  const k = seatedScale(c);
  return [sx + SEATED_HEAD[0] * k, sy + SEATED_HEAD[1] * k, sz + SEATED_HEAD[2] * k];
}

/** The first point a ray (car frame) meets whoever sits in seat `seat` within [from, to]: head or torso. */
export function occupantT(c: CarCabin, o: readonly number[], d: readonly number[], from: number, to: number, seat = 0): { t: number; head: boolean } | null {
  const [sx, sy, sz] = seat ? carSeatHip(c.seat, seat, c.rearRow) : c.seat;
  const k = seatedScale(c);
  const [hx, hy, hz] = cabinHead(c, seat);
  const head = sphereT(o, d, hx, hy, hz, SEATED_HEAD_RADIUS * k);
  let body: number | null = null;
  for (const [x, y, z] of SEATED_TORSO) {
    const t = sphereT(o, d, sx + x * k, sy + y * k, sz + z * k, SEATED_TORSO_RADIUS * k);
    if (t !== null && (body === null || t < body)) body = t;
  }
  const best = head !== null && (body === null || head <= body) ? { t: head, head: true } : body !== null ? { t: body, head: false } : null;
  return best && best.t >= from - 1e-6 && best.t <= to ? best : null;
}

export interface CarTrace {
  /** Distance along the ray to where it meets the car. */
  t: number;
  /** What it meets first: the body (doors, bonnet, boot), the roof, or a pane of glass. */
  part: 'body' | 'roof' | 'glass';
  pane?: Pane;
  /** Through the glass: where the round leaves the glasshouse, and by which pane (none when it goes into the body or the roof). */
  out?: number;
  outPane?: Pane;
  /** Through the glass: the occupant it meets first (and their seat, 0 the driver's), if anyone sits in its way. */
  occupant?: { t: number; head: boolean; seat: number };
}

/** Only the driver's seat taken. */
const DRIVER_ONLY: readonly number[] = [0];
const NOBODY: readonly number[] = [];

/**
 * A ray against a car at `pose` drawn with `cabin`, within `max`. `occupied` is the seats someone sits in (seats.ts,
 * 0 the driver's), or true for just the driver. Null if the ray misses the car (or starts inside it).
 */
export function traceCar(ray: Ray, pose: { x: number; y: number; z: number; yaw: number }, c: CarCabin, max: number, occupied: boolean | readonly number[]): CarTrace | null {
  const seats = occupied === true ? DRIVER_ONLY : occupied === false ? NOBODY : occupied;
  // Cheap reject: the ray's closest approach to the car's middle.
  const mx = pose.x - ray.ox;
  const my = pose.y + 0.7 - ray.oy;
  const mz = pose.z - ray.oz;
  const along = mx * ray.dx + my * ray.dy + mz * ray.dz;
  if (along < -3.6 || along > max + 3.6) return null;
  const miss = mx * mx + my * my + mz * mz - along * along;
  if (miss > 3.6 * 3.6) return null;
  const o = toCarFrame(pose, ray.ox, ray.oy, ray.oz);
  const cs = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  const d = [ray.dx * cs - ray.dz * sn, ray.dy, ray.dx * sn + ray.dz * cs];
  const body = clip(planesOf(c, true), o, d, max);
  const glass = clip(planesOf(c, false), o, d, max);
  const bodyT = body && body.enter >= 0 ? body.t0 : Infinity;
  const glassT = glass && glass.enter >= 0 ? glass.t0 : Infinity;
  if (bodyT === Infinity && glassT === Infinity) return null;
  if (bodyT <= glassT) return { t: bodyT, part: 'body' };
  const g = glass!;
  const z = o[2]! + d[2]! * g.t0;
  const pane = paneOfFace(c, g.enter, z);
  if (pane === null) return { t: g.t0, part: g.enter === Face.Roof ? 'roof' : 'body' };
  const hit: CarTrace = { t: g.t0, part: 'glass', pane, out: g.t1 };
  const outPane = g.t1 < max ? paneOfFace(c, g.leave, o[2]! + d[2]! * g.t1) : null;
  if (outPane !== null) hit.outPane = outPane;
  if (seats.length) {
    // Down through the beltline is still inside the car: the occupants' laps and chests sit below it, behind the doors.
    const to = g.leave === Face.Belt && body ? Math.max(g.t1, body.t1) : g.t1;
    for (const seat of seats) {
      const who = occupantT(c, o, d, g.t0, to, seat);
      if (who && (!hit.occupant || who.t < hit.occupant.t)) hit.occupant = { ...who, seat };
    }
  }
  return hit;
}

/**
 * The pane a round fired from seat `seat` of a car at `pose` leaves the glasshouse by, along the world direction `dir`
 * (from the occupant's head). Null when it leaves through the roof or the belt, or the seat is outside the glasshouse.
 */
export function exitPane(c: CarCabin, pose: { x: number; y: number; z: number; yaw: number }, seat: number, dir: readonly [number, number, number]): Pane | null {
  return cabinExit(c, pose, seat, dir)?.pane ?? null;
}

/** The side window beside seat `seat` (0 the driver's, 1 the front passenger's, 2 and 3 the rear row's, seats.ts). */
export function seatWindow(seat: number): Pane {
  const right = seat % 2 === 1;
  if (seat >= 2) return right ? Pane.RearRight : Pane.RearLeft;
  return right ? Pane.FrontRight : Pane.FrontLeft;
}

/**
 * The way out of the glasshouse from the head of whoever sits in seat `seat`, along the world direction `dir`: the
 * pane it leaves by (null through the roof or down into the doors and dash), how far that is, and who else sitting in
 * `others` (seat indices) is in the way first. Null when the head is outside the glasshouse.
 */
export function cabinExit(
  c: CarCabin, pose: { yaw: number }, seat: number, dir: readonly [number, number, number], others: readonly number[] = NOBODY,
): { pane: Pane | null; t: number; blocker?: number } | null {
  const o = cabinHead(c, seat);
  const cs = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  const d = [dir[0] * cs - dir[2] * sn, dir[1], dir[0] * sn + dir[2] * cs];
  const g = clip(planesOf(c, false), o, d, 12);
  if (!g || g.leave < 0) return null;
  const out: { pane: Pane | null; t: number; blocker?: number } = { pane: paneOfFace(c, g.leave, o[2]! + d[2]! * g.t1), t: g.t1 };
  for (const s of others) {
    if (s === seat) continue;
    // From a little way off the head, so a seat-mate's sphere touching ours doesn't count.
    if (occupantT(c, o, d, 0.12, g.t1, s)) {
      out.blocker = s;
      break;
    }
  }
  return out;
}

/**
 * Where a boat's helmsman is, in the hull's frame (the waterline amidships, bow along -Z, as marine.ts draws it): a
 * seated hip (`seat`), a straddling hip leaning over the bars (`straddle`), or the feet of someone standing at a
 * console (`stand`). The same points client vehicle-seat.ts seats them at.
 */
export interface BoatRider {
  kind: 'seat' | 'straddle' | 'stand';
  at: readonly [number, number, number];
}

export const BOAT_RIDERS: Readonly<Record<number, BoatRider>> = {
  // VehicleModel: Paloma 1 (flybridge chair), JetSki 2, Speedboat 3 (helm seat to starboard), Rib 4 (console).
  1: { kind: 'seat', at: [-0.05, 2.5, 1.3] },
  2: { kind: 'straddle', at: [0, 0.62, 0.3] },
  3: { kind: 'seat', at: [0.5, 0.55, 0.6] },
  4: { kind: 'stand', at: [0, -0.1, 1.45] },
  // The destroyer's helmsman, inside the bridge (warship.ts).
  12: { kind: 'stand', at: DESTROYER_HELM },
};
/** A patrol boat is drawn as the police RHIB: its helmsman stands to port of the console. */
export const POLICE_BOAT_RIDER: BoatRider = { kind: 'stand', at: [-0.29, 0.18, 1.85] };

export function boatRider(v: Pick<VehicleState, 'model' | 'police'>): BoatRider {
  if (v.police) return POLICE_BOAT_RIDER;
  return BOAT_RIDERS[v.model ?? 1] ?? BOAT_RIDERS[1]!;
}

/** Head and torso about a straddling hip: upright and leaning a little over the bars (forward is -Z). */
const STRADDLE_HEAD: readonly [number, number, number] = [0, 0.66, -0.14];
const STRADDLE_TORSO: readonly (readonly [number, number, number])[] = [
  [0, 0.14, 0],
  [0, 0.31, -0.04],
  [0, 0.47, -0.09],
];
/** Standing at a console, from the feet. */
const STAND_HEAD: readonly [number, number, number] = [0, 1.62, 0];
const STAND_TORSO: readonly (readonly [number, number, number])[] = [
  [0, 0.55, 0],
  [0, 0.9, 0],
  [0, 1.22, 0],
];

/**
 * A hull as cover, in its own frame: an open tub from the keel up to the gunwale (`top`), `halfWidth` either side and
 * `halfLength` fore and aft. A round that comes in through its sides, ends or bottom is stopped by the hull; one that
 * drops in over the gunwale (or is fired from aboard) is in the open cockpit.
 */
export interface HullCover {
  halfWidth: number;
  halfLength: number;
  keel: number;
  top: number;
}

/** Faces of a hull's tub, in the order clip() tries them: its top is open. */
const HULL_TOP = 1;
function hullPlanes(h: HullCover): [number, number, number, number][] {
  return [
    [0, -1, 0, -h.keel],
    [0, 1, 0, h.top],
    [-1, 0, 0, h.halfWidth],
    [1, 0, 0, h.halfWidth],
    [0, 0, -1, h.halfLength],
    [0, 0, 1, h.halfLength],
  ];
}

/** Where a ray (vehicle frame) goes into a hull through its sides, ends or bottom, or Infinity if it doesn't. */
function hullT(h: HullCover, o: readonly number[], d: readonly number[], max: number): number {
  const span = clip(hullPlanes(h), o, d, max);
  return span && span.enter >= 0 && span.enter !== HULL_TOP ? span.t0 : Infinity;
}

/**
 * Where a ray first meets the helmsman (or a passenger) of a boat at `pose`, within `max`: head or body. With `hull`,
 * the parts of them below the gunwale are behind it: a round into the hull's side before it reaches them doesn't.
 */
export function traceRider(ray: Ray, pose: { x: number; y: number; z: number; yaw: number }, rider: BoatRider, max: number, hull?: HullCover): { t: number; head: boolean } | null {
  const o = toCarFrame(pose, ray.ox, ray.oy, ray.oz);
  const cs = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  const d = [ray.dx * cs - ray.dz * sn, ray.dy, ray.dx * sn + ray.dz * cs];
  // Past the point a round goes into the hull's side, nothing aboard is hit.
  const limit = hull ? Math.min(max, hullT(hull, o, d, max)) : max;
  const [ax, ay, az] = rider.at;
  const headAt = rider.kind === 'seat' ? SEATED_HEAD : rider.kind === 'straddle' ? STRADDLE_HEAD : STAND_HEAD;
  const torso = rider.kind === 'seat' ? SEATED_TORSO : rider.kind === 'straddle' ? STRADDLE_TORSO : STAND_TORSO;
  const head = sphereT(o, d, ax + headAt[0], ay + headAt[1], az + headAt[2], SEATED_HEAD_RADIUS);
  let body: number | null = null;
  for (const [x, y, z] of torso) {
    const t = sphereT(o, d, ax + x, ay + y, az + z, SEATED_TORSO_RADIUS);
    if (t !== null && (body === null || t < body)) body = t;
  }
  const best = head !== null && (body === null || head <= body) ? { t: head, head: true } : body !== null ? { t: body, head: false } : null;
  return best && best.t <= limit ? best : null;
}
