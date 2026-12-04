import type { PhysicsWorld } from './physics';
import { rockTopY } from './drop-off-rocks';
import { wreckFloorY } from './shipwreck';
import { seabedY, WATER_LEVEL } from './water';

/**
 * The submarine (docs/PLAN.md, "Submarine and diver scooter"): a three-seat submersible with a clear dome, hired at the
 * East Quay jetty head. It's a boat (boat.ts: `VehicleModel.Sub`, so it shares seats, hire, damage, snapshots and the
 * pilot's prediction) that can also go down: the pilot's rise and dive buttons set a vertical speed, and let go it holds
 * its depth (neutral buoyancy). Its thrusters turn it on the spot. `y` is its waterline mark (WATER_LEVEL afloat, lower
 * submerged), and its vertical speed rides in `pitchRate` (a boat's is otherwise always 0) on the snapshot's grid.
 *
 * It's too big for the wreck, the Arches' tunnel or the caves on purpose: anything over it it can't pass under, and a
 * floor that steps up more than SUB_STEP stops it like a wall. It rides up gentler slopes.
 */

/**
 * The model is drawn this much bigger than the 6.4 m Atlantic Explorer it came as, so a seated pilot (a full-size body)
 * fits inside the bow dome with their feet on its floor: at 1x the dome was 1.4 m across and the legs hung out under it.
 * Every hull measure here, in boat.ts's SUB and in the client's seats, lamps and drawing is the model's times this.
 */
export const SUB_SCALE = 1.5;
/** From its waterline mark down to the keel, and up to the top of the dome (m). Afloat, its deck and hatch tower are out. */
export const SUB_KEEL = 1.6 * SUB_SCALE;
export const SUB_TOP = 1 * SUB_SCALE;
/**
 * The bow dome's inside, in the hull frame (the waterline mark amidships, bow -Z): its centre and radius. The pilot sits
 * in it a little behind and below the middle, feet on its floor, head clear of its top, looking out through the glass.
 */
export const SUB_DOME = { y: -0.675, z: -3.15, radius: 1.0 } as const;
/** Where the pilot's hip goes, and the floor and toe line their feet rest on, in the hull frame. */
export const SUB_PILOT_HIP: readonly [number, number, number] = [0, SUB_DOME.y - 0.2, SUB_DOME.z + 0.3];
export const SUB_PILOT_FLOOR = SUB_DOME.y - 0.78;
export const SUB_PILOT_TOES = SUB_DOME.z - 0.3;
/** Fastest climb and dive (m/s), and how quickly the ballast gets there (m/s²). */
export const SUB_DIVE_SPEED = 2.5;
export const SUB_DIVE_ACCEL = 1.6;
/** Turning on the thrusters (rad/s): full at a standstill, a little less flat out. */
export const SUB_TURN = 0.75;
/** A floor this much higher than under the keel (m) it climbs onto as it goes; more stops it. */
export const SUB_STEP = 0.45;
/** Never quite on the bottom: this much water under the keel (m). */
export const SUB_CLEARANCE = 0.15;
/** Bow up toward a climb, at full climb and full speed (rad). */
export const SUB_PLANE = 0.3;
/** Deeper than this under its waterline mark it counts as submerged: no wake, no swell, the water drawn over it (m). */
export const SUB_SUBMERGED = 0.6;
/** Hire: a fee kept and a deposit returned at the berth, as the jet skis but dearer. */
export const SUB_FEE = 250;
export const SUB_DEPOSIT = 500;

/** Rise (+1, Space) and dive (-1, C) from the pilot's buttons. */
export const subRise = (rise: boolean, dive: boolean): number => (rise ? 1 : 0) - (dive ? 1 : 0);

/** Where the hull's bottom is checked against the floor: bow, stern, amidships and the four quarters, as (ahead, right) shares. */
export const SUB_PROBES: readonly (readonly [number, number])[] = [[0, 0], [0.9, 0], [-0.9, 0], [0.55, 0.8], [0.55, -0.8], [-0.55, 0.8], [-0.55, -0.8]];

/**
 * The highest floor at (x, z) a hull would sit on: the seabed, a drop-off rock, the top of the wreck's steel or the
 * Arches' stone (all of it: the sub never goes under any of them).
 */
export function subFloorAt(physics: Pick<PhysicsWorld, 'lands' | 'archFloorY'>, x: number, z: number): number {
  return Math.max(seabedY(physics.lands, x, z), rockTopY(physics.lands, x, z), wreckFloorY(x, z, 1e4, 0), physics.archFloorY(x, z, 1e4, 0));
}

/** The highest floor under a hull of half extents (halfWidth, halfLength) at (x, z) heading `yaw`. */
export function subFloor(physics: Pick<PhysicsWorld, 'lands' | 'archFloorY'>, x: number, z: number, yaw: number, halfWidth: number, halfLength: number): number {
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
  let top = -Infinity;
  for (const [a, b] of SUB_PROBES) top = Math.max(top, subFloorAt(physics, x + fx * a * halfLength + rx * b * halfWidth, z + fz * a * halfLength + rz * b * halfWidth));
  return top;
}

/** The lowest its waterline mark can go over a floor at `floor`. */
export const subLowest = (floor: number): number => floor + SUB_KEEL + SUB_CLEARANCE;

/** Under the water (deeper than SUB_SUBMERGED): no wake or swell, the sea drawn over it. */
export const subSubmerged = (v: { y: number }): boolean => v.y < WATER_LEVEL - SUB_SUBMERGED;

/** How deep its keel is under the surface (m), for the HUD's depth gauge. */
export const subDepth = (v: { y: number }): number => Math.max(0, WATER_LEVEL - v.y);
