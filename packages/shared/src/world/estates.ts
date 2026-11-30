import type { StaticBox } from '../casino/geometry';

/**
 * Lantern Point's estate grounds: lawns, paved drives, clipped hedges, gate piers, pools and topiary round
 * Palazzo Mare (the north-east block, x 8..41, z -458..-427) and Casa Luma (the south-west block, x -41..-8,
 * z -411..-378), and the formal garden on the empty north-west block between them. Everything solid here is
 * also a collider (GROUNDS_STATICS), so the server, the client's prediction and bullets all agree on it.
 *
 * Each estate is entered through a gate in the hedge on its street side, on the house's centre line:
 * Palazzo Mare's 4 m drive runs north from the south street to the house; Casa Luma's gate opens into the
 * court between its wings, with a clear 4 m walk to its door. The estate heists' doors (estateDoors) are on these
 * lines: Palazzo Mare's at (25, -435.8), Casa Luma's at (-25, -399.8). Rects are [west, north, east, south] in world metres.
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
    [8, -437, 41, -427],
    [8, -458, 41, -451],
    // The formal garden on the north-west block.
    [-41, -458, -8, -427],
    // Casa Luma: the court between the wings, and the front strip on the south street.
    [-32.6, -401, -17.4, -384],
    [-41, -384, -8, -378],
  ],
  paths: [
    // Palazzo Mare's drive, from the gate to the house.
    [PALAZZO_GATE.x - 2, -437, PALAZZO_GATE.x + 2, -427],
    // The north-west garden's cross paths, meeting at its middle.
    [-26, -458, -23, -427],
    [-41, -444, -8, -441],
    // Casa Luma: a 4 m walk from the gate, through the court between its pools, to the front door (-25, -399.8).
    [LUMA_GATE.x - 2, -401, LUMA_GATE.x + 2, -378],
    [-32.6, -398, -17.4, -387],
  ],
  hedges: [
    // Palazzo Mare: the street side with the gate gap, and both sides of the block.
    hedgeEW(8.4, PALAZZO_GATE.x - PALAZZO_GATE.half, -427.4),
    hedgeEW(PALAZZO_GATE.x + PALAZZO_GATE.half, 40.6, -427.4),
    hedgeNS(8.4, -457.6, -427.8),
    hedgeNS(40.6, -457.6, -427.8),
    // The north-west garden: a low border round the block, open where the cross paths meet the sidewalks.
    hedgeEW(-40.6, -26.2, -427.4, 0.9),
    hedgeEW(-22.8, -8.4, -427.4, 0.9),
    hedgeEW(-40.6, -26.2, -457.6, 0.9),
    hedgeEW(-22.8, -8.4, -457.6, 0.9),
    hedgeNS(-40.6, -457.2, -444.2, 0.9),
    hedgeNS(-40.6, -440.8, -427.8, 0.9),
    hedgeNS(-8.4, -457.2, -444.2, 0.9),
    hedgeNS(-8.4, -440.8, -427.8, 0.9),
    // Casa Luma: the street side with the gate gap.
    hedgeEW(-40.6, LUMA_GATE.x - LUMA_GATE.half, -378.4),
    hedgeEW(LUMA_GATE.x + LUMA_GATE.half, -8.4, -378.4),
  ],
  piers: [
    { x: PALAZZO_GATE.x - PALAZZO_GATE.half - PIER_SIZE / 2, z: -427.4 },
    { x: PALAZZO_GATE.x + PALAZZO_GATE.half + PIER_SIZE / 2, z: -427.4 },
    { x: LUMA_GATE.x - LUMA_GATE.half - PIER_SIZE / 2, z: -378.4 },
    { x: LUMA_GATE.x + LUMA_GATE.half + PIER_SIZE / 2, z: -378.4 },
  ],
  pools: [
    // Palazzo Mare's twin reflecting pools either side of the drive.
    { rect: [12, -434.5, 20, -430] },
    { rect: [30, -434.5, 38, -430] },
    // Casa Luma's court: two pools flanking the walk to the door, which stays clear from x -27 to -23.
    { rect: [-31.8, -397, -27.6, -388] },
    { rect: [-22.4, -397, -18.2, -388] },
  ],
  topiary: [
    // Palazzo Mare: a pair either side of the drive at the house, and at the pools' outer corners.
    { x: 21.5, z: -436 }, { x: 28.5, z: -436 }, { x: 11, z: -429 }, { x: 39, z: -429 },
    // The north-west garden: round the crossing.
    { x: -28, z: -446 }, { x: -21, z: -446 }, { x: -28, z: -439 }, { x: -21, z: -439 },
    // Casa Luma's court corners.
    { x: -31.4, z: -399.8 }, { x: -18.6, z: -399.8 }, { x: -31.4, z: -385.2 }, { x: -18.6, z: -385.2 },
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
