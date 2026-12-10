import { AIRLINE_HANGAR, AIRPORT_HANGARS, hangarRoofStep } from './airport-hangars';
import { hasAirport } from './airport';
import type { Land } from './block';
import { TERMINAL } from './airport-terminal';
import { RUNG_HALF, RUNG_PITCH } from '../dive';

/**
 * Fixed ladders up the outside of buildings, onto their roofs: walking into one's foot squarely (or Use beside it)
 * climbs it, and Use at its top on the roof climbs back down (ledge.ts, LedgeKind.Ladder). Each stands on a wall's
 * outside face, `x, z` the middle of its foot on that face, `nx, nz` the way out from the wall (a unit vector along x
 * or z), from `foot` (the ground) to `top` (the roof's edge, where the climber steps off).
 *
 * So far: one up each airline hangar's east wall, near its front, onto the roof's lowest step (airport-hangars.ts), and
 * one up the terminal's north wall near its west end, onto its flat roof (airport-terminal.ts), the hall's back, away
 * from the entrance and the gates.
 */
export interface BuildingLadder {
  x: number;
  z: number;
  nx: number;
  nz: number;
  foot: number;
  top: number;
}

/** The ladders' rung spacing and half-width (the high-dive's, so the climb's gait fits them), and how far their rails stand past the roof's edge (handholds). */
export const BUILDING_RUNG_PITCH = RUNG_PITCH;
export const BUILDING_LADDER_HALF = RUNG_HALF;
export const BUILDING_LADDER_RAILS = 1.0;
/** How far out from the wall's face the climber's feet are on the ladder. */
export const LADDER_STAND_OFF = 0.45;

/** Every building ladder in the layout. */
export function buildingLadders(lands: readonly Land[]): BuildingLadder[] {
  const out: BuildingLadder[] = [];
  if (hasAirport({ lands })) {
    const { width, south } = AIRLINE_HANGAR;
    for (const h of AIRPORT_HANGARS) out.push({ x: h.x + width / 2, z: south - 3, nx: 1, nz: 0, foot: 0, top: hangarRoofStep(0) });
    out.push({ x: TERMINAL.west + 4, z: TERMINAL.north, nx: 0, nz: -1, foot: 0, top: TERMINAL.height + TERMINAL.roof });
  }
  return out;
}
