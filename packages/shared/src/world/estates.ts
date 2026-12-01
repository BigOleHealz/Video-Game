import type { StaticBox } from '../casino/geometry';

/**
 * Shared estate-grounds furniture for Lantern Point: lawns, paved drives, clipped hedges, gate piers, pools and topiary,
 * drawn by client/estate-grounds.ts and collided as GROUNDS_STATICS. Both mansions now lay out their own grounds in
 * their plans (estates/palazzo-mare.ts and estates/casa-luma.ts), and the north-west block is Lantern Park
 * (world/lantern-park.ts), so the lists are empty; the types and the renderer stay for grounds that aren't a house's.
 * Rects are [west, north, east, south] in world metres.
 */
export type Rect = readonly [west: number, north: number, east: number, south: number];

export interface Pool {
  /** The water, inside a stone coping COPING wide that stands POOL_HEIGHT above the ground. */
  rect: Rect;
}

/** A clipped hedge: its footprint rect and its height. */
export interface Hedge {
  rect: Rect;
  height: number;
}

export const HEDGE_HEIGHT = 1.25;
export const HEDGE_THICKNESS = 0.8;
export const PIER_SIZE = 0.8;
export const PIER_HEIGHT = 2.2;
export const COPING = 0.45;
/** The coping's top: a low wall you walk round, not into. */
export const POOL_HEIGHT = 0.45;

export interface EstateGrounds {
  lawns: Rect[];
  paths: Rect[];
  hedges: Hedge[];
  /** Gate piers: centre points. */
  piers: { x: number; z: number }[];
  pools: Pool[];
  /** Clipped bay cones in stone pots: centre points. */
  topiary: { x: number; z: number }[];
}

export const ESTATE_GROUNDS: EstateGrounds = { lawns: [], paths: [], hedges: [], piers: [], pools: [], topiary: [] };

/** A topiary pot's collider: the pot only (the cone above it is foliage). */
export const TOPIARY_POT = { half: 0.35, height: 0.6 } as const;

const boxOf = ([w, n, e, s]: Rect, height: number): StaticBox => ({ x: (w + e) / 2, y: height / 2, z: (n + s) / 2, hx: (e - w) / 2, hy: height / 2, hz: (s - n) / 2 });

/** Collision for the estate grounds: hedges, gate piers, pools (as low walls) and topiary pots. */
export const GROUNDS_STATICS: readonly StaticBox[] = [
  ...ESTATE_GROUNDS.hedges.map((h) => boxOf(h.rect, h.height)),
  ...ESTATE_GROUNDS.piers.map((p) => ({ x: p.x, y: PIER_HEIGHT / 2, z: p.z, hx: PIER_SIZE / 2, hy: PIER_HEIGHT / 2, hz: PIER_SIZE / 2 })),
  ...ESTATE_GROUNDS.pools.map((p) => boxOf(p.rect, POOL_HEIGHT)),
  ...ESTATE_GROUNDS.topiary.map((t) => ({ x: t.x, y: TOPIARY_POT.height / 2, z: t.z, hx: TOPIARY_POT.half, hy: TOPIARY_POT.height / 2, hz: TOPIARY_POT.half })),
];
