import type { StaticBox } from '../casino/geometry';

/**
 * Lantern Point's estate grounds: lawns, paved drives, clipped hedges, gate piers, pools and topiary round
 * Palazzo Mare (the north-east block, x 8..41, z -476..-445) and Casa Luma (the south-west block, x -41..-8,
 * z -429..-396), and the formal garden on the empty north-west block between them. Everything solid here is
 * also a collider (GROUNDS_STATICS), so the server, the client's prediction and bullets all agree on it.
 *
 * Each estate is entered through a gate in the hedge on its street side, on the house's centre line:
 * Palazzo Mare's 4 m drive runs north from the south street to the house; Casa Luma's gate opens into the
 * court between its wings, with a clear 4 m walk to its door. The houses' front doors (estates/houses.ts) are on these
 * lines: Palazzo Mare's at (25, -455), Casa Luma's at (-25, -419). Rects are [west, north, east, south] in world metres.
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
const PALAZZO_GATE = { x: 25, half: 2.5 };
const LUMA_GATE = { x: -25, half: 2.5 };

/** The street-side hedges sit just inside the sidewalk's inner edge; the side hedges run along the block's edges. */
const hedgeEW = (west: number, east: number, z: number, height = HEDGE_HEIGHT): Hedge => ({ rect: [west, z - HEDGE_THICKNESS / 2, east, z + HEDGE_THICKNESS / 2], height });
const hedgeNS = (x: number, north: number, south: number, height = HEDGE_HEIGHT): Hedge => ({ rect: [x - HEDGE_THICKNESS / 2, north, x + HEDGE_THICKNESS / 2, south], height });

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
    // Palazzo Mare: the front garden facing the south street, and the strip behind the house.
    [8, -455, 41, -445],
    [8, -476, 41, -469],
    // The formal garden on the north-west block.
    [-41, -476, -8, -445],
    // Casa Luma: the court between the wings, and the front strip on the south street.
    [-32.6, -419, -17.4, -402],
    [-41, -402, -8, -396],
  ],
  paths: [
    // Palazzo Mare's drive, from the gate to the house.
    [PALAZZO_GATE.x - 2, -455, PALAZZO_GATE.x + 2, -445],
    // The north-west garden's cross paths, meeting at its middle.
    [-26, -476, -23, -445],
    [-41, -462, -8, -459],
    // Casa Luma: a 4 m walk from the gate, through the court between its pools, to the front door (-25, -417.8).
    [LUMA_GATE.x - 2, -419, LUMA_GATE.x + 2, -396],
    [-32.6, -416, -17.4, -405],
  ],
  hedges: [
    // Palazzo Mare: the street side with the gate gap, and both sides of the block.
    hedgeEW(8.4, PALAZZO_GATE.x - PALAZZO_GATE.half, -445.4),
    hedgeEW(PALAZZO_GATE.x + PALAZZO_GATE.half, 40.6, -445.4),
    hedgeNS(8.4, -475.6, -445.8),
    // The east side opens opposite the house's garden door (z -459) onto the avenue's sidewalk.
    hedgeNS(40.6, -475.6, -460.8),
    hedgeNS(40.6, -457.2, -445.8),
    // The north-west garden: a low border round the block, open where the cross paths meet the sidewalks.
    hedgeEW(-40.6, -26.2, -445.4, 0.9),
    hedgeEW(-22.8, -8.4, -445.4, 0.9),
    hedgeEW(-40.6, -26.2, -475.6, 0.9),
    hedgeEW(-22.8, -8.4, -475.6, 0.9),
    hedgeNS(-40.6, -475.2, -462.2, 0.9),
    hedgeNS(-40.6, -458.8, -445.8, 0.9),
    hedgeNS(-8.4, -475.2, -462.2, 0.9),
    hedgeNS(-8.4, -458.8, -445.8, 0.9),
    // Casa Luma: the street side with the gate gap.
    hedgeEW(-40.6, LUMA_GATE.x - LUMA_GATE.half, -396.4),
    hedgeEW(LUMA_GATE.x + LUMA_GATE.half, -8.4, -396.4),
  ],
  piers: [
    { x: PALAZZO_GATE.x - PALAZZO_GATE.half - PIER_SIZE / 2, z: -445.4 },
    { x: PALAZZO_GATE.x + PALAZZO_GATE.half + PIER_SIZE / 2, z: -445.4 },
    { x: LUMA_GATE.x - LUMA_GATE.half - PIER_SIZE / 2, z: -396.4 },
    { x: LUMA_GATE.x + LUMA_GATE.half + PIER_SIZE / 2, z: -396.4 },
  ],
  pools: [
    // Palazzo Mare's twin reflecting pools either side of the drive.
    { rect: [12, -452.5, 20, -448] },
    { rect: [30, -452.5, 38, -448] },
    // Casa Luma's court: two pools flanking the walk to the door, which stays clear from x -27 to -23, and short of
    // the wings' sliding doors (z -416.4..-414.1 and -406.2..-403.9).
    { rect: [-31.8, -413.6, -27.6, -407.4] },
    { rect: [-22.4, -413.6, -18.2, -407.4] },
  ],
  topiary: [
    // Palazzo Mare: a pair either side of the drive at the house, and at the pools' outer corners.
    { x: 21.5, z: -454 }, { x: 28.5, z: -454 }, { x: 11, z: -447 }, { x: 39, z: -447 },
    // The north-west garden: round the crossing.
    { x: -28, z: -464 }, { x: -21, z: -464 }, { x: -28, z: -457 }, { x: -21, z: -457 },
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
