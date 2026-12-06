import { aircraftSpec, isAircraft } from './aircraft';
import { boatSpec, isBoat } from './boat';
import { isHumvee, isTank } from './armor';
import { isHimars } from './himars';
import { carCabin, exitPane, fromCarFrame, Pane } from './car-glass';
import { AIM_HEIGHT, aimRay, type Ray, Weapon, weaponBit } from './combat';
import { THROW_FORWARD } from './throwables';
import type { VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';

/**
 * Shooting from the driver's seat: aiming (right mouse, or SCOPE on touch) at the wheel of a car or a boat brings the
 * sidearm out of the window, and the trigger fires it. Only the sidearm: a long gun doesn't come out of a car window.
 */
export const DRIVE_BY_WEAPON = Weapon.Sidearm;

/**
 * What comes out of a window: the sidearm, and the two throwables (a grenade or Molotov lobbed from the sill). Whatever
 * of these is in hand when aiming at the wheel; anything else (a long gun, a bat) falls back to the sidearm.
 */
export const DRIVE_BY_WEAPONS: readonly number[] = [Weapon.Sidearm, Weapon.Grenade, Weapon.Molotov];

/** The weapon a driver aiming out of the window holds: the one in hand if it's one-handed, else the sidearm; null with none to hand. */
export function driveByWeapon(inHand: number, owned: number): number | null {
  if (DRIVE_BY_WEAPONS.includes(inHand) && owned & weaponBit(inHand)) return inHand;
  return owned & weaponBit(DRIVE_BY_WEAPON) ? DRIVE_BY_WEAPON : null;
}

/**
 * The cone straight ahead (either side of the bow, rad) a driver can't *throw* into: a grenade or Molotov lobbed out of
 * the side window would hit the windscreen pillar. Bullets have no such cone (#778): a shooter can fire forward through
 * their own windscreen (which shatters, see {@link driveByGlass}), across the cabin out of the far window, and back
 * through the rear glass.
 */
export const DRIVE_BY_THROW_BLIND = 0.4;

/**
 * The height (m above the player's position) the camera's aim point rides at the wheel: a car's roofline, a hull's
 * deck plus a standing eye. The client puts its camera target here, so the crosshair lies on driveByRay's line, the
 * way it lies on aimRay's on foot.
 */
export function vehicleEye(v: Pick<VehicleState, 'model'>): number {
  if (isAircraft(v)) return aircraftSpec(v).eye;
  // A tank's camera rides over its turret, a Humvee's over its tall roof.
  if (isTank(v)) return 3.1;
  if (isHumvee(v)) return 1.7;
  // The HIMARS's view rides over its cab and pod.
  if (isHimars(v)) return 3.2;
  if (!isBoat(v)) return 1.2;
  const spec = boatSpec(v);
  return spec.centre - WATER_LEVEL + spec.halfHeight + 1.3;
}

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Whether a throw can leave along `aimYaw` for a vehicle facing `vehicleYaw`: anywhere but the cone ahead. */
export const driveByClear = (vehicleYaw: number, aimYaw: number): boolean => Math.abs(wrap(aimYaw - vehicleYaw)) >= DRIVE_BY_THROW_BLIND;

/**
 * A drive-by shot's ray from a driver at (x, y, z) (their position follows the vehicle), along any heading.
 * The camera line itself: from the point the camera orbits (over the vehicle's centre, at `vehicleEye`), with no
 * shoulder offset (the on-foot camera sits 0.55 m to the right, the vehicle camera doesn't), so the crosshair is where
 * the round goes at every range, not only far away.
 */
export function driveByRay(x: number, y: number, z: number, v: Pick<VehicleState, 'model' | 'yaw'>, yaw: number, pitch: number): Ray {
  return aimRay(x, y + vehicleEye(v) - AIM_HEIGHT, z, yaw, pitch, AIM_HEIGHT, false, 0);
}

/** Cars whose window is the sill the arm rests on; boats, Humvees and the rest throw from the shoulder. */
const hasWindow = (v: Pick<VehicleState, 'model'>): boolean => !isBoat(v) && !isAircraft(v) && !isTank(v) && !isHumvee(v) && !isHimars(v);

/**
 * The car's own glass a drive-by round goes through: the windscreen (forward) or the rear window (back), by the pane
 * the aim leaves the seat's glasshouse by. The side windows are rolled down (the arm rests on the sill), so a round out
 * of those breaks nothing. Null for boats and the like, or a round out through the roof.
 */
export function driveByGlass(v: Pick<VehicleState, 'id' | 'police' | 'model' | 'x' | 'y' | 'z' | 'yaw'>, seat: number, yaw: number, pitch: number): Pane | null {
  if (!hasWindow(v)) return null;
  const cp = Math.cos(pitch);
  const pane = exitPane(carCabin(v), v, seat, [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp]);
  return pane === Pane.Windscreen || pane === Pane.Rear ? pane : null;
}

/** Which side of the car an aim `yaw` points out of: 1 the left window, -1 the right (the driver's own is the car-style's seat side). */
export const driveBySide = (vehicleYaw: number, aimYaw: number): 1 | -1 => (wrap(aimYaw - vehicleYaw) > 0 ? 1 : -1);

/**
 * Where a throw leaves the hand from a vehicle: out over the sill of the side window the aim points out of (the arm
 * resting on the door, just past the body), a little way along the aim. Null inside the windscreen's blind cone. Boats
 * and the like have no window: the hand's usual point over the shoulder.
 */
export function driveByThrowFrom(
  x: number, y: number, z: number, v: Pick<VehicleState, 'id' | 'police' | 'model' | 'yaw' | 'x' | 'y' | 'z'>, yaw: number, pitch: number,
): { x: number; y: number; z: number } | null {
  if (!driveByClear(v.yaw, yaw)) return null;
  const ray = driveByRay(x, y, z, v, yaw, pitch);
  if (!hasWindow(v)) return { x: ray.ox + ray.dx * THROW_FORWARD, y: ray.oy + ray.dy * THROW_FORWARD, z: ray.oz + ray.dz * THROW_FORWARD };
  const c = carCabin(v);
  const side = driveBySide(v.yaw, yaw);
  // Car frame: -x is the left. The hand is a hand's width past the door, on the sill; a low cabin (the Cheetah) puts it low.
  const [wx, wy, wz] = fromCarFrame(v, -side * (c.bodyHalfWidth + 0.14), c.belt + 0.12, c.seat[2] - 0.3);
  return { x: wx + ray.dx * 0.3, y: wy + Math.max(0, ray.dy) * 0.3, z: wz + ray.dz * 0.3 };
}
