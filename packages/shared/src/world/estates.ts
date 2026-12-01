import type { StaticBox } from '../casino/geometry';

/**
 * Lantern Point's estate grounds: lawns, paved drives, clipped hedges, gate piers, pools and topiary round
 * Casa Luma (the south-west block, x -41..-8, z -429..-396). Palazzo Mare's grounds are its own
 * (estates/palazzo-mare.ts), and the north-west block is Lantern Park (world/lantern-park.ts). Everything solid here is
 * also a collider (GROUNDS_STATICS), so the server, the client's prediction and bullets all agree on it.
 *
 * Casa Luma is entered through a gate in the hedge on its street side, on the house's centre line: the gate opens into
 * the court between its wings, with a clear 4 m walk to its front door (estates/houses.ts) at (-25, -419).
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

/** Gate gaps: centre x and half width, on the street-side hedge. */
const LUMA_GATE = { x: -25, half: 2.5 };

/** The street-side hedges sit just inside the sidewalk's inner edge; the side hedges run along the block's edges. */
const hedgeEW = (west: number, east: number, z: number, height = HEDGE_HEIGHT): Hedge => ({ rect: [west, z - HEDGE_THICKNESS / 2, east, z + HEDGE_THICKNESS / 2], height });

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

export const ESTATE_GROUNDS: EstateGrounds = {
  lawns: [
    // Casa Luma: the court between the wings, and the front strip on the south street.
    [-32.6, -419, -17.4, -402],
    [-41, -402, -8, -396],
  ],
  paths: [
    // Casa Luma: a 4 m walk from the gate, through the court between its pools, to the front door (-25, -417.8).
    [LUMA_GATE.x - 2, -419, LUMA_GATE.x + 2, -396],
    [-32.6, -416, -17.4, -405],
  ],
  hedges: [
    // Casa Luma: the street side with the gate gap.
    hedgeEW(-40.6, LUMA_GATE.x - LUMA_GATE.half, -396.4),
    hedgeEW(LUMA_GATE.x + LUMA_GATE.half, -8.4, -396.4),
  ],
  piers: [
    { x: LUMA_GATE.x - LUMA_GATE.half - PIER_SIZE / 2, z: -396.4 },
    { x: LUMA_GATE.x + LUMA_GATE.half + PIER_SIZE / 2, z: -396.4 },
  ],
  pools: [
    // Casa Luma's court: two pools flanking the walk to the door, which stays clear from x -27 to -23, and short of
    // the wings' sliding doors (z -416.4..-414.1 and -406.2..-403.9).
    { rect: [-31.8, -413.6, -27.6, -407.4] },
    { rect: [-22.4, -413.6, -18.2, -407.4] },
  ],
  topiary: [
    // Casa Luma's court corners.
    { x: -31.4, z: -417.8 }, { x: -18.6, z: -417.8 }, { x: -31.4, z: -403.2 }, { x: -18.6, z: -403.2 },
  ],
};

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
