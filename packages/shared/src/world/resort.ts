import type { Footprint, Land } from './block';

/**
 * The Palma de Sal resort quay: ground reclaimed west of the mainland so the casino can be the size the old game made it
 * (about 85 x 76 m with a 96 m tower, against 30 x 18 m before). It joins the mainland along x -76 (z 14..68). It has no roads of its own: traffic stays on the mainland grid, and the
 * forecourt's drive loop is paved by the casino view. The tower, its low wings and the valet forecourt stand on it; the
 * gaming floor is still the pocket room south of the map (casino/geometry.ts).
 */
export const PALMA_QUAY: Land = { name: 'Palma de Sal quay', kind: 'land', west: -156, east: -76, north: 4, south: 92 };

/**
 * Palma de Sal's tower (14.5 x 30 m in the old game, here 32 x 30 so it carries the gold crown and the porte-cochere),
 * the Fan Hall and the Supper Club, which are wings of the tower: they touch it on its north and south sides, share its gold glass, and are open to the casino floor. (The old, smaller casino's block on the mainland is gone: the forecourt looks out over
 * the street to open sky.) The resort faces east, toward the mainland: the tower's east face (x -114) is its front, and the
 * valet forecourt lies between it and the quay's edge.
 */
export const RESORT_BUILDINGS: Footprint[] = [
  { id: 'casino', kind: 'casino', name: 'Palma de Sal', x: -130, z: 44, w: 32, d: 30, h: 96, front: 'e', bespoke: true, unbreakableGlass: true },
  { id: 'casino-fan-hall', kind: 'casino', name: 'Fan Hall', x: -134, z: 17.5, w: 24, d: 23, h: 24, front: 'e', bespoke: true, unbreakableGlass: true },
  { id: 'casino-supper', kind: 'casino', name: 'Supper Club', x: -134, z: 70, w: 24, d: 22, h: 14, front: 'e', bespoke: true, unbreakableGlass: true },
];

/**
 * The tower's shape: one gold glass shaft that turns a quarter-eighth of a revolution (45 degrees) from its base to its
 * top while it narrows, then three crown stages that carry the turn on. The client draws it as a single mesh; the
 * footprint above stays its collision and map shape (the shaft never leaves it by more than a couple of metres, and only
 * high above the ground).
 */
export const RESORT_TOWER = {
  x: -130,
  z: 44,
  height: 96,
  baseSize: 30,
  topSize: 26,
  twist: Math.PI / 4,
  /** Crown stages: height of each, their plate size, and the turn reached at their tops. */
  crown: [
    { h: 15, size: 15, twist: Math.PI * 0.29 },
    { h: 11, size: 8, twist: Math.PI * 0.31 },
  ],
} as const;
