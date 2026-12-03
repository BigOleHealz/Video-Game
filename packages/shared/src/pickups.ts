import { TICK_HZ } from './constants';
import { Weapon, type Armory } from './combat';
import { AVENUES_X, ROAD_WIDTH, SIDEWALK } from './world/mainland';
import { HELIPADS, MOTOR_POOL } from './world/military';

/** A weapon lying on the ground, picked up by walking over it. */
export interface WeaponPickup {
  /** Stable for placed pickups (their index + 1); dropped ones count up from DROPPED_PICKUP_BASE. */
  id: number;
  /** Index into WEAPONS. */
  weapon: number;
  x: number;
  y: number;
  z: number;
}

/** Walking this close (ground distance, centre to pickup) takes it. */
export const WEAPON_PICKUP_RADIUS = 1.1;
/** A placed pickup comes back this long after it was taken. */
export const PICKUP_RESPAWN_TICKS = 30 * TICK_HZ;
/** A weapon dropped by someone who died lies there this long. */
export const DROPPED_PICKUP_TICKS = 60 * TICK_HZ;
export const DROPPED_PICKUP_BASE = 1000;
export const MAX_PICKUPS_PER_SNAPSHOT = 64;

/** Middle of the sidewalk beside an avenue: `side` +1 is its east sidewalk, -1 its west. */
const sidewalk = (avenue: number, side: 1 | -1): number => AVENUES_X[avenue]! + side * (ROAD_WIDTH / 2 + SIDEWALK / 2);

/**
 * Where weapons lie on the mainland, on sidewalks clear of lamps and doors. The bat is a few
 * steps south of the spawn row (players spawn at z 36 to 44.4), so a new player finds one; the
 * sword and the rifle take a walk.
 */
export const PICKUP_SPOTS: readonly Omit<WeaponPickup, 'id'>[] = [
  { weapon: Weapon.Bat, x: sidewalk(1, 1), y: 0, z: 47.5 },
  { weapon: Weapon.Sword, x: sidewalk(0, 1), y: 0, z: 2 },
  { weapon: Weapon.Rifle, x: sidewalk(2, -1), y: 0, z: -24 },
];

/**
 * Guns on the map, placed only under the street armory (combat.ts), where nobody starts with one: a sidearm a short
 * walk from the spawn, a carbine further up avenue 0, a second sidearm on avenue 2's far sidewalk, and a shotgun on
 * avenue 1's east sidewalk.
 */
export const STREET_GUN_SPOTS: readonly Omit<WeaponPickup, 'id'>[] = [
  { weapon: Weapon.Sidearm, x: sidewalk(0, -1), y: 0, z: 18 },
  { weapon: Weapon.Carbine, x: sidewalk(1, -1), y: 0, z: -30 },
  { weapon: Weapon.Sidearm, x: sidewalk(2, 1), y: 0, z: 10 },
  { weapon: Weapon.Shotgun, x: sidewalk(1, 1), y: 0, z: -12 },
  // One rocket launcher, at the far end of the third street: worth the walk.
  { weapon: Weapon.Launcher, x: sidewalk(2, -1), y: 0, z: -34 },
  // A flamethrower on the first street's far sidewalk.
  { weapon: Weapon.Flamethrower, x: sidewalk(0, 1), y: 0, z: -26 },
];

/**
 * The military base's weapons (rooms with the island only, under either armory: nobody starts with them). Two Stinger
 * lock-on launchers: one at the motor pool's south-east corner by the tank, one on the helipad apron between the pads;
 * and a mortar beside each.
 */
export const BASE_PICKUP_SPOTS: readonly Omit<WeaponPickup, 'id'>[] = [
  { weapon: Weapon.Stinger, x: MOTOR_POOL.east - 2, y: 0, z: MOTOR_POOL.south - 2 },
  { weapon: Weapon.Stinger, x: HELIPADS[0]!.x + 9, y: 0, z: (HELIPADS[0]!.z + HELIPADS[1]!.z) / 2 },
  // Two portable mortars out in the open (a mortar won't fire under cover, and every bearing must be clear from where
  // it lies: server mortar.test.ts): east of the motor pool's canopy, and west of the helipads, behind the Apache.
  { weapon: Weapon.Mortar, x: MOTOR_POOL.east + 6, y: 0, z: (MOTOR_POOL.north + MOTOR_POOL.south) / 2 },
  { weapon: Weapon.Mortar, x: HELIPADS[0]!.x - 8, y: 0, z: (HELIPADS[0]!.z + HELIPADS[1]!.z) / 2 },
];

/**
 * Every placed pickup under an armory, in id order (id = index + 1): the melee and rifle spots, then street guns, then
 * (with the military base) the base's launchers.
 */
export function pickupSpots(armory: Armory, base = false): readonly Omit<WeaponPickup, 'id'>[] {
  // Zombie Survival earns its guns: nothing lies about for free, the base's launchers included.
  if (armory === 'zombies') return [];
  const spots = armory === 'street' ? [...PICKUP_SPOTS, ...STREET_GUN_SPOTS] : PICKUP_SPOTS;
  return base ? [...spots, ...BASE_PICKUP_SPOTS] : spots;
}
