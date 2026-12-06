import type { StaticBox } from '../casino/geometry';

// The fish stall's plan. A leaf module on purpose: physics.ts and map.ts need it, and fish-market.ts pulls in spearfish, combat and
// physics, so importing that from physics.ts is a cycle whose module-load order changes which constants are defined.


/**
 * The stall on the East Quay jetty head's north edge (the head runs x 85..97.5, z -428..-423; the rental shack is at its
 * east end). The counter faces south, onto the deck; the fishmonger stands behind it.
 */
export const FISH_STALL = {
  west: 86,
  east: 90.6,
  /** The counter's back and front faces (z), and its top. */
  counterBack: -426.9,
  counterFront: -426.2,
  counterTop: 1.0,
  /** The head's north edge. */
  edge: -428,
  /** The end boards that close off the space behind the counter. */
  board: 0.1,
  height: 1.1,
} as const;
/** Where the fishmonger stands (facing +z, south, onto the deck) and the customer's side of the counter. */
export const FISHMONGER = { x: 88.3, z: -427.45, yaw: 0 } as const;
export const FISH_STALL_ZONE = { x0: FISH_STALL.west, x1: FISH_STALL.east, z0: FISH_STALL.counterFront, z1: -424.4 } as const;
export const fishStallAt = (x: number, z: number): boolean => x >= FISH_STALL_ZONE.x0 && x <= FISH_STALL_ZONE.x1 && z >= FISH_STALL_ZONE.z0 && z <= FISH_STALL_ZONE.z1;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/**
 * The counter, the two end boards and the back wall (in that order: the view builds the first three from these). Solid
 * for everyone: server, prediction, bullets and the camera, which without the wall swung round behind it and showed
 * the whole screen as the wall's back (#962).
 */
export function fishStallStatics(): StaticBox[] {
  const s = FISH_STALL;
  return [
    box(s.west, s.east, 0, s.counterTop, s.counterBack, s.counterFront),
    box(s.west - s.board, s.west, 0, s.height, s.edge, s.counterFront),
    box(s.east, s.east + s.board, 0, s.height, s.edge, s.counterFront),
    box(s.west, s.east, 0, FISH_STALL_WALL.height, s.edge, s.edge + FISH_STALL_WALL.thick),
  ];
}

/** The stall's back wall along the head's north edge (the view draws it this tall and thick). */
export const FISH_STALL_WALL = { height: 3.3, thick: 0.1 } as const;

