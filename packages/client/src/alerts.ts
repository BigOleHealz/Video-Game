/**
 * Who sees an alert. Every banner or toast about something in the world says which kind it is, so a new feature can't
 * pop up for a player on the far side of the map by accident (#787, #775):
 * - `global`: everyone in the room (a room-wide mode event, a server restart).
 * - `personal`: about the receiving player only (their own bounty, their sale). Always shown; the server only sends it to them.
 * - `local`: happens at a place; shown only while the player is within `radius` metres of it.
 * Map pins and ongoing chips may stay map-wide on purpose: only the pop-up is local.
 */
export type AlertScope = { scope: 'global' } | { scope: 'personal' } | { scope: 'local'; x: number; z: number; radius: number };

/** Radii (m) for the events that have a place, from the owner's first guesses in #787. */
export const ALERT_RADIUS = {
  /** A smuggling drop's zone (a plane over the sea, so wide). */
  drop: 300,
  /** The armored cash truck. */
  truck: 200,
  /** A bounty's last known area (it is a coarse cell). */
  bounty: 400,
  /** A race's start line. */
  race: 100,
} as const;

/** In a vehicle (or a boat, or the air) a player covers ground faster, so the radius is a little larger. */
export const FAST_ALERT_SCALE = 1.5;

export const alertGlobal: AlertScope = { scope: 'global' };
export const alertPersonal: AlertScope = { scope: 'personal' };
export const alertAt = (x: number, z: number, radius: number): AlertScope => ({ scope: 'local', x, z, radius });

/** Whether a player at (px, pz) sees `alert`. `fast`: they are in a vehicle, boat or aircraft. A player with no position yet sees only global and personal ones. */
export function alertVisible(alert: AlertScope, at: { x: number; z: number } | null, fast = false): boolean {
  if (alert.scope !== 'local') return true;
  if (!at) return false;
  return Math.hypot(alert.x - at.x, alert.z - at.z) <= alert.radius * (fast ? FAST_ALERT_SCALE : 1);
}
