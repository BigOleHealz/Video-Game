import { DECK_A_TOP, HOUSE, sectionToWorld, STRONGBOX, WRECK_SECTIONS, type WreckSection } from '../shipwreck';
import { estateAt, ESTATES } from './geometry';

/**
 * Every safe cracked with the dial (estates/rules.ts), in wire order: the estates' wall safes, then the captain's strongbox
 * on the shipwreck's bridge. Each has a pad to work it from, the place its clicks come from, what it pays, whether a run of
 * wrong numbers trips an alarm (a house's does; the wreck's old dial just jams), and the space the cracker must stay in.
 */
export interface SafeSite {
  index: number;
  name: string;
  /** Where the dial is (its clicks come from here). */
  x: number;
  y: number;
  z: number;
  pad: { x: number; z: number };
  reach: number;
  cash: number;
  alarm: boolean;
  /** Whether feet at (x, y, z) are at this safe (on its pad and its floor): Use there works the dial. */
  at(x: number, z: number, y: number): boolean;
  /** Whether feet at (x, y, z) are still in the safe's room: leaving it loses the numbers found. */
  within(x: number, z: number, y: number): boolean;
}

const estateSites: SafeSite[] = ESTATES.map((e) => ({
  index: e.index,
  name: e.name,
  x: e.safe.x,
  y: 0.5,
  z: e.safe.z,
  pad: e.safe.pad,
  reach: e.safe.reach,
  cash: e.cash,
  alarm: true,
  // The safes are on the ground floor: someone on the storey above the pad isn't at it.
  at: (x, z, y) => y <= 1 && estateAt(x, z) === e && Math.hypot(x - e.safe.pad.x, z - e.safe.pad.z) <= e.safe.reach,
  within: (x, z) => estateAt(x, z) === e,
}));

/** The strongbox's section, and a point in its frame to the world. */
const stern = WRECK_SECTIONS[1] as WreckSection;
const local = (x: number, z: number) => {
  const dx = x - stern.x;
  const dz = z - stern.z;
  return { u: dx * Math.cos(stern.yaw) - dz * Math.sin(stern.yaw), v: dx * Math.sin(stern.yaw) + dz * Math.cos(stern.yaw) };
};
const boxMid = sectionToWorld(stern, (STRONGBOX.u0 + STRONGBOX.u1) / 2, STRONGBOX.v1, STRONGBOX.y0 + 0.5);
const strongboxPad = sectionToWorld(stern, (STRONGBOX.u0 + STRONGBOX.u1) / 2, STRONGBOX.v1 + 0.8, DECK_A_TOP);
const bridgeFloor = stern.y + DECK_A_TOP;

export const WRECK_STRONGBOX: SafeSite = {
  index: ESTATES.length,
  name: "The captain's strongbox",
  x: boxMid.x,
  y: boxMid.y,
  z: boxMid.z,
  pad: { x: strongboxPad.x, z: strongboxPad.z },
  reach: 1.3,
  cash: 1500,
  alarm: false,
  // A diver drifts: at it within a body's height of the bridge floor.
  at: (x, z, y) => y > bridgeFloor - 0.5 && y < bridgeFloor + 1.6 && Math.hypot(x - strongboxPad.x, z - strongboxPad.z) <= 1.3,
  // Still on the bridge (its walls, floor to roof).
  within: (x, z, y) => {
    const { u, v } = local(x, z);
    return u > HOUSE.u0 && u < HOUSE.u1 && Math.abs(v) < HOUSE.v1 + 0.5 && y > bridgeFloor - 1 && y < bridgeFloor + 3;
  },
};

export const SAFE_SITES: readonly SafeSite[] = [...estateSites, WRECK_STRONGBOX];

/** The safe whose pad feet at (x, y, z) stand on, or null. */
export function safeSiteAt(x: number, z: number, y: number): SafeSite | null {
  return SAFE_SITES.find((s) => s.at(x, z, y)) ?? null;
}
