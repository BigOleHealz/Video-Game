/**
 * Named places a link can drop a player at: `?at=north-point` quick-joins free roam and a fresh character starts
 * there (the Join's `spot`). For sharing a new place straight to it. Yaw follows the game's convention: forward is
 * (-sin yaw, -cos yaw). Names are lower-case words joined by hyphens, at most MAX_SPOT long.
 */
export interface Spot {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** What's there, for the list on the controls/debug side and the tests. */
  readonly label: string;
}

export const SPOTS: Readonly<Record<string, Spot>> = {
  // Atop the pier walkover, looking east down the steps to the beach and the fishing pier.
  'north-point': { x: 4960, z: -2545, yaw: -Math.PI / 2, label: 'North Point: dunes, walkovers and the fishing pier' },
  // Palm Cay's jetty end of the beach.
  'palm-cay': { x: 1236, z: -358, yaw: 0.6, label: 'Palm Cay' },
};

/** The spot a name picks, or undefined for anything else (an old link, a typo, junk off the wire). */
export const spotOf = (name: string | undefined): Spot | undefined =>
  name && Object.prototype.hasOwnProperty.call(SPOTS, name) ? SPOTS[name] : undefined;
