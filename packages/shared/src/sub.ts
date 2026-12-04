/**
 * The research submersible (docs/PLAN.md, "Submarine"): a six-person science sub, a pilot in the bow dome and five
 * passengers behind, so a whole crew dives together. This file is its shape: the numbers the client's model is built
 * from (client/src/sub-model.ts, authored in code), and that its handling, collision and seats will use.
 *
 * The sub's own frame: +Y up, -Z ahead (as a vehicle at yaw 0 points north), +X to starboard. The origin is the middle
 * of the pressure hull's axis.
 */

/** The pressure hull: a steel cylinder along Z, closed aft by a dished head and forward by the acrylic dome. */
export const SUB_HULL = {
  /** Outside radius of the cylinder and of the dome (m). */
  radius: 1.2,
  /** Where the cylinder runs along Z: the dome's flange to the aft head's seam. */
  bow: -1.9,
  stern: 2.3,
  /** How far the aft head bulges past its seam. */
  sternDish: 0.55,
  /** Wall thickness: the inside is this much smaller all round. */
  wall: 0.06,
  /** The cabin's deck, a flat floor inside the cylinder (y). */
  deck: -0.62,
} as const;

/** The box round everything outside: skids, pods, thrusters, lights and mast. Collision takes its capsule from this. */
export const SUB_SIZE = {
  halfWidth: 1.95,
  /** Ahead of the origin to the sample basket's lip, and astern to the thruster guards. */
  ahead: 3.9,
  astern: 3.65,
  /** Down to the skids' soles and up to the mast's tip. */
  below: 1.78,
  above: 2.75,
} as const;

/** The hatch on top, where everyone climbs in and locks out: the middle of its lid. */
export const SUB_HATCH = { x: 0, y: 1.95, z: -0.1, radius: 0.4 } as const;

export interface SubSeat {
  /** Where the occupant's hips rest. */
  x: number;
  y: number;
  z: number;
  /** Seat 0 drives. */
  pilot?: boolean;
}

/** Seated hips sit this far over the deck. */
const SEAT_HEIGHT = 0.42;
const SEAT_Y = SUB_HULL.deck + SEAT_HEIGHT;

/**
 * Six seats, all facing ahead: the pilot alone in the dome, two rows of two behind with an aisle between, and one
 * centre seat aft under the hatch trunk's ladder. In wire order: seat 0 is the pilot's.
 */
export const SUB_SEATS: readonly SubSeat[] = [
  { x: 0, y: SEAT_Y, z: -1.75, pilot: true },
  { x: -0.52, y: SEAT_Y, z: -0.7 },
  { x: 0.52, y: SEAT_Y, z: -0.7 },
  { x: -0.52, y: SEAT_Y, z: 0.3 },
  { x: 0.52, y: SEAT_Y, z: 0.3 },
  { x: 0, y: SEAT_Y, z: 1.35 },
];

/** A seated head is about this far over the hips, and needs this much room round it. */
export const SUB_SEATED_HEAD = 0.78;
export const SUB_HEAD_ROOM = 0.14;

/** True when a point is inside the cabin: within the cylinder's inner wall (or the dome's, ahead of the flange), above the deck. */
export function insideSubCabin(x: number, y: number, z: number): boolean {
  const r = SUB_HULL.radius - SUB_HULL.wall;
  if (y < SUB_HULL.deck) return false;
  if (z > SUB_HULL.stern) return false;
  if (z >= SUB_HULL.bow) return Math.hypot(x, y) <= r;
  return Math.hypot(x, y, z - SUB_HULL.bow) <= r;
}

/** The pilot's eye, looking out through the dome (the dome view's camera). */
export const SUB_PILOT_EYE = { x: 0, y: SEAT_Y + SUB_SEATED_HEAD - 0.08, z: SUB_SEATS[0]!.z - 0.1 } as const;

/**
 * As a vehicle the sub is a boat (boat.ts SUB): its vehicle origin is at the waterline when she floats, with the hull's
 * axis this far under it, so the dome's crown and the hatch stand clear of the water at the berth.
 */
export const SUB_FLOAT = 0.55;
/** Rising and diving on ballast and the vertical thrusters, m/s. */
export const SUB_VERTICAL = 2.5;
/** Bow-up or bow-down at full speed while changing depth, rad (about 20 degrees). */
export const SUB_PITCH = 0.35;
/**
 * Her origin this far under the waterline (m), she is clear of every keel: surface traffic passes over her, and she
 * steers by the seabed and the shore instead of the hulls round her.
 */
export const SUB_DEEP = 3;
/** She keeps this much water under the skids, and climbs a rise in the bottom no higher than SUB_STEP in one move. */
export const SUB_CLEARANCE = 0.12;
export const SUB_STEP = 0.8;
/** A swimmer boards within this height of the hatch (m): from the jetty or the water when she floats, alongside her when she's down. */
export const SUB_HATCH_REACH = 3.2;
