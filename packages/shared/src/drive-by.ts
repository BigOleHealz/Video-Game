import { aircraftSpec, isAircraft } from './aircraft';
import { boatSpec, isBoat } from './boat';
import { isHumvee, isTank } from './armor';
import { isBus } from './bus';
import { isBaggageTruck } from './baggage-truck';
import { isHimars } from './himars';
import { cabinExit, cabinHead, carCabin, fromCarFrame, Pane, seatWindow } from './car-glass';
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
export function driveByRay(x: number, y: number, z: number, v: Pick<VehicleState, 'model' | 'yaw'> & Partial<Pick<VehicleState, 'id' | 'police' | 'x' | 'y' | 'z'>>, yaw: number, pitch: number, seat?: number): Ray {
  const eye = seat !== undefined ? driveByEye(v, seat) : null;
  if (eye) return aimRay(eye[0], eye[1] - AIM_HEIGHT, eye[2], yaw, pitch, AIM_HEIGHT, false, driveByShoulder(v, seat ?? 0, yaw));
  return aimRay(x, y + vehicleEye(v) - AIM_HEIGHT, z, yaw, pitch, AIM_HEIGHT, false, 0);
}

/** How far over a seated shooter's head (its middle) their drive-by aim (and the camera's orbit point) rides, m. */
export const DRIVE_BY_EYE_LIFT = 0.12;
/** The aim's point never comes nearer the car's roof than this, m: the camera sits under the headliner. */
export const DRIVE_BY_ROOF_CLEAR = 0.1;
/**
 * How far right of the shooter's head (across the aim) a seated drive-by's line and the camera's orbit point sit, m:
 * over the shoulder, as on foot (SHOULDER_OFFSET), so the arm and gun reaching along the aim aren't hidden behind the
 * shooter's own head, and the crosshair stays on the round's line at every range (#778).
 */
export const DRIVE_BY_SHOULDER = 0.5;

/**
 * The seated aim's sideways offset (m, + to the right of the aim, as aimRay's `shoulder`): always toward the cabin's
 * front and middle, the way with room for the camera and the arm in view. Out of the shooter's own window that's toward
 * the bonnet, through the windscreen it's toward the middle of the car, back through the rear glass the middle again.
 * It eases through nothing between (the camera then sits right behind the shooter's head, which is hidden).
 */
export function driveByShoulder(v: Pick<VehicleState, 'yaw'>, seat: number, yaw: number): number {
  const turn = wrap(yaw - (v.yaw ?? 0));
  // +1 for a left-hand seat (the driver's, in every car here: seats.ts), -1 for a right-hand one.
  const side = seat % 2 === 0 ? 1 : -1;
  const lean = Math.sin(turn) + Math.cos(turn) * side;
  return DRIVE_BY_SHOULDER * Math.max(-1, Math.min(1, lean / DRIVE_BY_SHOULDER_EASE));
}
/** How far through `driveByShoulder`'s lean (sin + cos) the offset takes to come to full. */
const DRIVE_BY_SHOULDER_EASE = 0.5;

/**
 * Where a drive-by from seat `seat` of a car is aimed from (#778): at the top of the shooter's own head, under the
 * roof, so the camera can come in close behind them (their arm and gun out of the window in view) with the crosshair on the round's line. Null
 * for boats and the like (and without the car's pose), which keep the vehicle's centre (vehicleEye).
 */
export function driveByEye(v: Pick<VehicleState, 'model'> & Partial<Pick<VehicleState, 'id' | 'police' | 'x' | 'y' | 'z' | 'yaw'>>, seat: number): [number, number, number] | null {
  if (!hasWindow(v) || v.id === undefined || v.x === undefined || v.y === undefined || v.z === undefined || v.yaw === undefined) return null;
  const pose = { id: v.id, police: v.police ?? false, x: v.x, y: v.y, z: v.z, yaw: v.yaw };
  const c = carCabin(pose);
  const [hx, hy, hz] = cabinHead(c, seat);
  return fromCarFrame(pose, hx, Math.min(hy + DRIVE_BY_EYE_LIFT, c.roof - DRIVE_BY_ROOF_CLEAR), hz);
}

/** Cars whose window is the sill the arm rests on; boats, Humvees and the rest throw from the shoulder. */
const hasWindow = (v: Pick<VehicleState, 'model'>): boolean => !isBoat(v) && !isAircraft(v) && !isTank(v) && !isHumvee(v) && !isHimars(v) && !isBus(v) && !isBaggageTruck(v);

/**
 * Rear seats can't fire forward: the front seats and whoever sits in them fill this cone either side of the bonnet (rad).
 */
export const REAR_SEAT_BLIND = 0.5;

/** What a drive-by round from a seat does on its way out of its own car: refused, or out (breaking `pane`, if any). */
export interface DriveByExit {
  /** No shot along this aim from this seat (a seat-mate or the seats in front in the way). */
  blocked: boolean;
  /** The car's own pane the round goes through, shattered by it (null: the open window, or no glass). */
  pane: Pane | null;
}

const CLEAR: DriveByExit = { blocked: false, pane: null };
const BLOCKED: DriveByExit = { blocked: true, pane: null };

/**
 * Each seat's aim arc (#778). The seat's own side window is rolled down with the arm out of it, so a round out of that
 * side goes, whatever its pitch, and breaks nothing. Any other way it leaves the glasshouse by the pane it crosses,
 * which it shatters: the windscreen ahead, the rear window behind, a far-side window across the cabin. A round through a
 * seat-mate (`occupied`, seat indices) is refused, as is, from the rear row, anything forward into the front seats. Boats and the like have no glass: always out.
 */
export function driveByExit(
  v: Pick<VehicleState, 'id' | 'police' | 'model' | 'yaw'>, seat: number, yaw: number, pitch: number, occupied: readonly number[] = [],
): DriveByExit {
  if (!hasWindow(v)) return CLEAR;
  const turn = wrap(yaw - v.yaw);
  if (seat >= 2 && Math.abs(turn) < REAR_SEAT_BLIND) return BLOCKED;
  // Out of their own side (+ turn is to the left; even seats sit on the left).
  const ownSide = turn > 0 === (seat % 2 === 0);
  // Which pane is the level line's from the head: the round's own line starts at the camera's orbit point (driveByRay),
  // so its pitch says little about where the arm and gun are inside the cabin. Out through the roof, or from a head
  // below the beltline (a low supercar), it's the side the aim points to.
  const exit = cabinExit(carCabin(v), v, seat, [-Math.sin(yaw), 0, -Math.cos(yaw)], occupied);
  if (exit?.blocker !== undefined) return BLOCKED;
  const pane = exit?.pane ?? (ownSide ? null : seatWindow(seat ^ 1));
  if (pane === null || pane === seatWindow(seat)) return CLEAR;
  return { blocked: false, pane };
}

/** The car's own pane a drive-by round from `seat` breaks along this aim, or null (see {@link driveByExit}). */
export function driveByGlass(v: Pick<VehicleState, 'id' | 'police' | 'model' | 'yaw'>, seat: number, yaw: number, pitch: number): Pane | null {
  return driveByExit(v, seat, yaw, pitch).pane;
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
