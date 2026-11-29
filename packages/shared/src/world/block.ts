/**
 * The M1 slice: one Brickell downtown block and the streets around it.
 * Metres, +Y up, origin at the block centre. Ground is flat at y = 0 for the
 * slice; sidewalk curbs are visual only until terrain arrives.
 */
export interface Footprint {
  id: string;
  /** Centre. */
  x: number;
  z: number;
  /** Size along X and Z. */
  w: number;
  d: number;
  /** Roof height. */
  h: number;
}

export interface Road {
  /** 'ns' runs along Z, 'ew' along X. */
  axis: 'ns' | 'ew';
  /** Centre line offset (x for ns, z for ew). */
  at: number;
  width: number;
}

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export interface BlockLayout {
  /** Half-size of the playable square; an invisible wall stands at the edge. */
  extent: number;
  roads: Road[];
  sidewalk: number;
  buildings: Footprint[];
  spawn: Pose;
  vehicles: Pose[];
}

const ROAD = 10;
const SIDEWALK = 3;
const AVENUE_X = 30;
const STREET_Z = 35;

/** Interior edge of the central block (inside the sidewalks). */
const IX = AVENUE_X - ROAD / 2 - SIDEWALK;
const IZ = STREET_Z - ROAD / 2 - SIDEWALK;

export const SLICE_BLOCK: BlockLayout = {
  extent: 90,
  roads: [
    { axis: 'ns', at: -AVENUE_X, width: ROAD },
    { axis: 'ns', at: AVENUE_X, width: ROAD },
    { axis: 'ew', at: -STREET_Z, width: ROAD },
    { axis: 'ew', at: STREET_Z, width: ROAD },
  ],
  sidewalk: SIDEWALK,
  buildings: [
    // The central block: café corner (low), two mid-rises, one tower, an alley between.
    { id: 'cafe', x: IX - 7, z: -IZ + 6, w: 14, d: 12, h: 6 },
    { id: 'midrise-ne', x: IX - 9, z: 2, w: 18, d: 22, h: 21 },
    { id: 'tower', x: IX - 9, z: IZ - 7, w: 18, d: 14, h: 42 },
    { id: 'midrise-w', x: -IX + 9, z: -IZ + 9, w: 18, d: 18, h: 15 },
    { id: 'apartments', x: -IX + 9, z: 8, w: 18, d: 14, h: 24 },
    { id: 'shops-w', x: -IX + 9, z: IZ - 5, w: 18, d: 10, h: 9 },
    // Across the avenues and streets, so the block reads as part of a city.
    { id: 'east-1', x: AVENUE_X + 22, z: -12, w: 24, d: 30, h: 30 },
    { id: 'east-2', x: AVENUE_X + 22, z: 22, w: 24, d: 18, h: 12 },
    { id: 'west-1', x: -AVENUE_X - 22, z: 0, w: 24, d: 50, h: 18 },
    { id: 'north-1', x: 0, z: -STREET_Z - 20, w: 40, d: 20, h: 27 },
    { id: 'south-1', x: -10, z: STREET_Z + 20, w: 30, d: 20, h: 10 },
    { id: 'south-2', x: 18, z: STREET_Z + 20, w: 16, d: 20, h: 36 },
  ],
  // On the east sidewalk outside the café, facing up the avenue (-Z).
  spawn: { x: AVENUE_X - ROAD / 2 - 1.5, z: -6, yaw: 0 },
  // The Cheetah, parked at the east avenue curb, nose north.
  vehicles: [{ x: AVENUE_X - 2.5, z: 4, yaw: 0 }],
};
