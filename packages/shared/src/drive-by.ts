import { aircraftSpec, isAircraft } from './aircraft';
import { boatSpec, isBoat } from './boat';
import { isHumvee, isTank } from './armor';
import { isHimars } from './himars';
import { AIM_HEIGHT, aimRay, type Ray, Weapon } from './combat';
import type { VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';

/**
 * Shooting from the driver's seat: aiming (right mouse, or SCOPE on touch) at the wheel of a car or a boat brings the
 * sidearm out of the window, and the trigger fires it. Only the sidearm: a long gun doesn't come out of a car window.
 */
export const DRIVE_BY_WEAPON = Weapon.Sidearm;

/**
 * The cone straight ahead (either side of the bow or bonnet, rad) a driver can't shoot into: that's their own
 * windscreen. About 23 degrees each way; everything else, out of a side window or back over the shoulder, is open.
 */
export const DRIVE_BY_BLIND = 0.4;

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

/** Whether a driver facing `vehicleYaw` can shoot along `aimYaw`: anywhere but through their own windscreen. */
export const driveByClear = (vehicleYaw: number, aimYaw: number): boolean => Math.abs(wrap(aimYaw - vehicleYaw)) >= DRIVE_BY_BLIND;

/**
 * A drive-by shot's ray from a driver at (x, y, z) (their position follows the vehicle), or null inside the blind cone.
 * The same line as on foot, from the height the camera aims over, so the crosshair is where the round goes.
 */
export function driveByRay(x: number, y: number, z: number, v: Pick<VehicleState, 'model' | 'yaw'>, yaw: number, pitch: number): Ray | null {
  if (!driveByClear(v.yaw, yaw)) return null;
  return aimRay(x, y + vehicleEye(v) - AIM_HEIGHT, z, yaw, pitch);
}
