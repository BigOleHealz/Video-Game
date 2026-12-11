import { FORT_GATE_SIDE, FORT_HALF_SIDE, FORT_SIDES, FORT_WALKWAY, FORT_APOTHEM, bastionMiddle, fortBastion, fortPoint, fortSide } from './fort-boomer';

/**
 * Fort Boomer's guns (fort-boomer.ts), worked by players: walk up behind one on the gun deck and press the use key to
 * man it, aim with the view, and fire a cannonball (a ballistic round on the rockets' wire, rockets.ts
 * RocketKind.Cannonball) that bursts where it lands. Use again, or walk off, to leave it.
 *
 * Two kinds of gun: on the curtains, guns behind embrasures in the parapet, which traverse a little either way within
 * the embrasure's cheeks; on the bastions' faces, guns raised on their carriages to fire over the parapet (en
 * barbette), which swing further. Each gun's barrel turns on its trunnions, `pivot` metres in from the wall's outer
 * face; the round leaves the muzzle clear of the wall. Pure and shared: the server fires from fortGunMuzzle, and every
 * client draws the barrels at the same aim.
 */
export interface FortGun {
  /** Where the barrel's line meets the wall's outer face at rest (x, z), and the deck it stands on (y). */
  x: number;
  z: number;
  /** The way it faces at rest, from north toward east: its line runs out along (sin, -cos). */
  heading: number;
  /** How far it's raised over the walkway on its carriage (m): 0 at an embrasure, more to fire over the parapet. */
  lift: number;
  /** How far it turns either way from its rest heading (rad), and its lowest and highest elevation (rad, up positive). */
  traverse: number;
  low: number;
  high: number;
}

/** The trunnions: this far in from the wall's outer face (m), the barrel's axis this high over the deck plus its lift. */
export const FORT_GUN_PIVOT = 1.5;
export const FORT_GUN_AXIS = 0.85;
/** Where a cannonball starts: this far along the barrel's line from the trunnions (past the muzzle, clear of the wall). */
export const FORT_GUN_MUZZLE = 2.4;
/** The gunner's spot, behind the carriage, this far in from the wall's outer face (m). */
export const FORT_GUN_STAND = 3.8;
/** How close to a gun's spot (m) the use key mans it, and how far from it (m) its gunner can wander before leaving it. */
export const FORT_GUN_REACH = 1.6;
export const FORT_GUN_SLIP = 2.2;
/** Seconds between shots from one gun (swabbing, loading and running out), in ticks at 30 Hz. */
export const FORT_GUN_RELOAD_TICKS = 4 * 30;

/**
 * Where the guns stand along curtain k (from its middle): either side of the gate on its curtain; on the others, one
 * toward the -along end and one in the middle, clear of the stair's roof well at the +along end. Far enough in from
 * the bastions' flanks that a round fired across at the edge of the arc clears them.
 */
export const curtainGunsAlong = (k: number): readonly number[] => (k === FORT_GATE_SIDE ? [-FORT_HALF_SIDE * 0.3, FORT_HALF_SIDE * 0.3] : [-FORT_HALF_SIDE * 0.3, 0]);

/** Raised over the bastions' parapets: their guns fire en barbette. */
export const BASTION_GUN_LIFT = 0.35;

/** Every gun, curtain by curtain (two each), then bastion by bastion (one on each face). */
export function fortGuns(): FortGun[] {
  const out: FortGun[] = [];
  for (let k = 0; k < FORT_SIDES; k++) {
    for (const along of curtainGunsAlong(k)) {
      const at = fortPoint(k, along, FORT_APOTHEM);
      out.push({ x: at.x, z: at.z, heading: fortSide(k), lift: 0, traverse: 0.25, low: -0.1, high: 0.45 });
    }
  }
  for (let b = 0; b < FORT_SIDES; b++) {
    const line = fortBastion(b);
    const mid = bastionMiddle(line);
    // A gun on each face, 40% of the way out from the flank toward the salient.
    for (const [p, q] of [[line[1]!, line[2]!], [line[3]!, line[2]!]] as const) {
      const [x, z] = [p[0] + (q[0] - p[0]) * 0.4, p[1] + (q[1] - p[1]) * 0.4];
      // The face's outward heading: square to it, away from the bastion's middle. (A heading h points along
      // (sin h, -cos h): square to a line running along (cos t, sin t) when h = t.)
      let heading = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (Math.sin(heading) * (x - mid[0]) - Math.cos(heading) * (z - mid[1]) < 0) heading += Math.PI;
      out.push({ x, z, heading: Math.atan2(Math.sin(heading), Math.cos(heading)), lift: BASTION_GUN_LIFT, traverse: 0.6, low: 0, high: 0.45 });
    }
  }
  return out;
}

/** The guns, worked out once. */
export const FORT_GUNS: readonly FortGun[] = fortGuns();

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Where the gun points for a view of world `yaw` (forward is -z at yaw 0, as rocketDirection) and `pitch`, clamped to
 * its arc: as world yaw and pitch.
 */
export function fortGunAim(gun: FortGun, yaw: number, pitch: number): { yaw: number; pitch: number } {
  // The rest heading as a world yaw: heading h runs along (sin h, -cos h), yaw y along (-sin y, -cos y).
  const rest = -gun.heading;
  return { yaw: wrap(rest + clamp(wrap(yaw - rest), -gun.traverse, gun.traverse)), pitch: clamp(pitch, gun.low, gun.high) };
}

/** The gun's rest aim (level, along its heading). */
export const fortGunRest = (gun: FortGun): { yaw: number; pitch: number } => ({ yaw: wrap(-gun.heading), pitch: 0 });

/** The trunnions' point, which the barrel turns about. */
export function fortGunPivot(gun: FortGun): { x: number; y: number; z: number } {
  const [nx, nz] = [Math.sin(gun.heading), -Math.cos(gun.heading)];
  return { x: gun.x - nx * FORT_GUN_PIVOT, y: FORT_WALKWAY + gun.lift + FORT_GUN_AXIS, z: gun.z - nz * FORT_GUN_PIVOT };
}

/** Where a cannonball leaves the gun at `aim` (fortGunAim's), and its unit direction. */
export function fortGunMuzzle(gun: FortGun, aim: { yaw: number; pitch: number }): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const p = fortGunPivot(gun);
  const c = Math.cos(aim.pitch);
  const [dx, dy, dz] = [-Math.sin(aim.yaw) * c, Math.sin(aim.pitch), -Math.cos(aim.yaw) * c];
  return { x: p.x + dx * FORT_GUN_MUZZLE, y: p.y + dy * FORT_GUN_MUZZLE, z: p.z + dz * FORT_GUN_MUZZLE, dx, dy, dz };
}

/** The gunner's spot behind gun (on the deck). */
export function fortGunStand(gun: FortGun): { x: number; y: number; z: number } {
  const [nx, nz] = [Math.sin(gun.heading), -Math.cos(gun.heading)];
  return { x: gun.x - nx * FORT_GUN_STAND, y: FORT_WALKWAY, z: gun.z - nz * FORT_GUN_STAND };
}

/** The gun whose spot someone at (x, y, z) is within reach of (the nearest), or -1. */
export function fortGunAt(x: number, y: number, z: number, reach = FORT_GUN_REACH): number {
  let best = -1;
  let bestD = reach;
  for (let i = 0; i < FORT_GUNS.length; i++) {
    const s = fortGunStand(FORT_GUNS[i]!);
    if (Math.abs(y - s.y) > 1) continue;
    const d = Math.hypot(x - s.x, z - s.z);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
