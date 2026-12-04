import { AIRFIELD_NORTH, AIRFIELD_SOUTH, MILITARY_ISLAND } from './military';
import type { Land } from './block';

/**
 * Stunt ramps: wedges of concrete a car drives up and leaves off the lip, for the stunt jump scoring (server/stunts.ts).
 * A ramp is ground, not a collider: carGround reads its height, and vehicle.ts settle() carries a car off the lip the
 * way it does off a raised drawbridge leaf. Pure data and lookups (no state), shared by the server, the client's
 * prediction and the renderer.
 *
 * Every ramp points along an axis (north, south, east or west) so a ramp's footprint is a plain rectangle.
 */

/** The ramp's grade over its length (rise per metre run), the same for every ramp: about 19 degrees, like a drawbridge leaf. */
export const RAMP_GRADE = 0.34;
/** The foot eases in over this much run (m) so the tyres meet a curve, not a kink. */
export const RAMP_FOOT_EASE = 1.5;
/** Ramp length (m) and width across (m). */
export const RAMP_LENGTH = 8;
export const RAMP_WIDTH = 8;
/** The height of the lip over the ground (m). */
export const RAMP_HEIGHT = RAMP_GRADE * (RAMP_LENGTH - RAMP_FOOT_EASE / 2);

export interface StuntRamp {
  id: string;
  name: string;
  /** The land (by name) the ramp stands on: a room whose layout lacks it has no ramp. */
  land: string;
  /** The centre of the foot, and the unit direction of travel up the ramp (an axis). */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** A jump has to cover at least this far from the lip (m) to count. */
  minDistance: number;
  /** Where a good jump comes down: a landing within `radius` of (x, z) earns the bullseye bonus. */
  landing: { x: number; z: number; radius: number };
}

const NORTH = [0, -1] as const;
const SOUTH = [0, 1] as const;

function ramp(id: string, name: string, land: Land, x: number, z: number, [dx, dz]: readonly [number, number], minDistance: number, ahead: number): StuntRamp {
  // The landing circle is `ahead` metres past the lip, along the way the ramp points.
  const lipX = x + dx * RAMP_LENGTH;
  const lipZ = z + dz * RAMP_LENGTH;
  return { id, name, land: land.name, x, z, dx, dz, minDistance, landing: { x: lipX + dx * ahead, z: lipZ + dz * ahead, radius: 7 } };
}

/**
 * The ramps, all along the base's runway and airfields: the one place with a long, clear, traffic-free run. They stand at
 * the runway's edges (a jet's wings need the middle), so a ramp is a car's jump, and aircraft never meet one.
 */
export const STUNT_RAMPS: readonly StuntRamp[] = [
  ramp('airfield-south', 'Airfield South kicker', AIRFIELD_SOUTH, -251, -100, NORTH, 14, 26),
  ramp('airfield-north', 'Airfield North kicker', AIRFIELD_NORTH, -251, -340, SOUTH, 14, 26),
  ramp('runway-west', 'Runway West kicker', MILITARY_ISLAND, -251, -200, NORTH, 14, 26),
  ramp('runway-east', 'Runway East kicker', MILITARY_ISLAND, -222, -260, SOUTH, 14, 26),
];

/** The ramps a layout has (a room without the base has none). */
export function rampsIn(lands: readonly Land[]): readonly StuntRamp[] {
  return STUNT_RAMPS.filter((r) => lands.some((l) => l.name === r.land));
}

/** Distance up the ramp (s) and across it (t) of a point, from the foot's centre. */
export function rampFrame(r: StuntRamp, x: number, z: number): { s: number; t: number } {
  const px = x - r.x;
  const pz = z - r.z;
  return { s: px * r.dx + pz * r.dz, t: px * -r.dz + pz * r.dx };
}

/** The ramp's surface height at run `s` (m): eased in at the foot, then the constant grade to the lip. */
export function rampHeightAt(s: number): number {
  if (s <= 0) return 0;
  if (s < RAMP_FOOT_EASE) return (RAMP_GRADE * s * s) / (2 * RAMP_FOOT_EASE);
  return RAMP_GRADE * (Math.min(s, RAMP_LENGTH) - RAMP_FOOT_EASE / 2);
}

export interface RampSurface {
  ramp: StuntRamp;
  /** The surface height here (m). */
  h: number;
  /** Rise per metre along the ramp's direction here. */
  grade: number;
}

/** The ramp under (x, z), if any: its height and grade. */
export function rampSurface(ramps: readonly StuntRamp[], x: number, z: number): RampSurface | undefined {
  for (const r of ramps) {
    const { s, t } = rampFrame(r, x, z);
    if (s < 0 || s > RAMP_LENGTH || Math.abs(t) > RAMP_WIDTH / 2) continue;
    return { ramp: r, h: rampHeightAt(s), grade: s < RAMP_FOOT_EASE ? (RAMP_GRADE * s) / RAMP_FOOT_EASE : RAMP_GRADE };
  }
  return undefined;
}

/** How far a point is past the lip along the ramp's direction (m), or negative before it. */
export function pastLip(r: StuntRamp, x: number, z: number): number {
  return rampFrame(r, x, z).s - RAMP_LENGTH;
}
