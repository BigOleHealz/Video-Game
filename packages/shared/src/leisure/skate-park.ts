import type { StaticBox } from '../casino/geometry';

/**
 * Harbor Key Skate Park: a concrete pad on the sand at the end of the z -160 street, ported from the old game's
 * skate-park.js. Three fun boxes (a ramp up, a flat top, a ramp down, with short side slopes), a flat bar on the pad
 * and a box rail along the top of the big fun box. The old park sat on a raised slab; here the pad is flush with the
 * sand, so heights are from y = 0.
 *
 * The banks have no colliders. Everyone in the park stands on `skateParkFloor`: walkers are set on it after each
 * step (sim.ts) and riders roll on it (ride.ts). The rails are colliders for walkers; riders meet them through the
 * grind rules instead.
 */
export const SKATE_PARK = { name: 'Harbor Key Skate Park', west: 41.5, east: 49.7, north: -182.5, south: -156.5 } as const;

export interface Bank {
  x: number;
  /** Full width across x. The last SIDE metres each side slope down to the pad. */
  w: number;
  /** [z, rise] points from north to south: up, flat, down. */
  profile: readonly (readonly [number, number])[];
}

/** Width of a fun box's side slopes. */
export const PARK_SIDE = 0.63;
const SIDE = PARK_SIDE;

export const PARK_BANKS: readonly Bank[] = [
  { x: 43.98, w: 3.4, profile: [[-178.4, 0], [-175.8, 0.72], [-172.2, 0.72], [-169.5, 0]] },
  { x: 47.65, w: 2.25, profile: [[-167.65, 0], [-167.15, 0.44], [-166.9, 0.44], [-164.35, 0]] },
  { x: 43.85, w: 3.35, profile: [[-165.4, 0], [-163.2, 0.48], [-162.45, 0.48], [-160.2, 0]] },
];

export interface Rail {
  x: number;
  north: number;
  south: number;
  /** Height of the top of the bar. */
  y: number;
}

/** The rails run north-south. The box rail stands on the big fun box's flat top. */
export const PARK_RAILS: readonly Rail[] = [
  { x: 47.65, north: -175.65, south: -167.2, y: 0.45 },
  { x: 44.62, north: -175.83, south: -172.18, y: 0.72 + 0.29 },
];
/** Half the bar's width. */
export const RAIL_HALF_WIDTH = 0.036;

export function inSkatePark(x: number, z: number): boolean {
  const p = SKATE_PARK;
  return x >= p.west && x <= p.east && z >= p.north && z <= p.south;
}

const unit = (v: number): number => Math.max(0, Math.min(1, v));

/** How far above the pad a fun box's surface is at (x, z). */
export function bankRise(bank: Bank, x: number, z: number): number {
  const edge = (bank.w / 2 - Math.abs(x - bank.x)) / SIDE;
  if (edge <= 0) return 0;
  for (let i = 1; i < bank.profile.length; i++) {
    const [a, low] = bank.profile[i - 1]!;
    const [b, high] = bank.profile[i]!;
    if (z >= a && z <= b) return (low + ((high - low) * (z - a)) / (b - a)) * unit(edge);
  }
  return 0;
}

/** The park's surface height at (x, z), or undefined outside it. */
export function skateParkFloor(x: number, z: number): number | undefined {
  if (!inSkatePark(x, z)) return undefined;
  let top = 0;
  for (const b of PARK_BANKS) top = Math.max(top, bankRise(b, x, z));
  return top;
}

/** The rails' bars and their three legs each, for walkers. */
export const SKATE_STATICS: readonly StaticBox[] = PARK_RAILS.map((r) => {
  const base = skateParkFloor(r.x, (r.north + r.south) / 2) ?? 0;
  return { x: r.x, y: (base + r.y) / 2, z: (r.north + r.south) / 2, hx: RAIL_HALF_WIDTH, hy: (r.y - base) / 2, hz: (r.south - r.north) / 2 };
});

export const RideKind = { Board: 1, Bike: 2 } as const;

/** Where the park's skateboards and bicycles are racked: along the south end, by the street. Ids count from 1. */
export const RIDE_SPOTS: readonly { kind: number; x: number; z: number; yaw: number }[] = [
  { kind: RideKind.Board, x: 42.6, z: -157.6, yaw: 0 },
  { kind: RideKind.Board, x: 43.4, z: -157.6, yaw: 0 },
  { kind: RideKind.Board, x: 44.2, z: -157.6, yaw: 0 },
  { kind: RideKind.Bike, x: 47.2, z: -157.9, yaw: 0 },
  { kind: RideKind.Bike, x: 48.6, z: -157.9, yaw: 0 },
];
