import type { BlockLayout, Land } from './block';

/**
 * The two islands east of the city (docs/ISLANDS.md, groups B and C), as bare land: Isla Larga, the second city's
 * ground, and the airport island beyond it. Until the highway's bridges are built they are reached by boat, and
 * nothing stands on them.
 *
 * The bay's plateau and the sea's east wall were widened for them (water.ts SHELF_BOUNDS and BAY_BOUNDS: the plateau's
 * east edge from x 270 to 820, the wall from 452 to 1040). Nothing west of x 270 moved. Their places are what that
 * leaves free:
 * - Isla Larga is x 176..426, z -150..150: 250 x 300 m, about four and a half times the mainland. Its west shore is 133 m off
 *   the mainland's (x 43), far enough that its shelf has run out before the City rubble reef (x 112) and the fenced
 *   pocket rooms south of the mainland (to x 112); its north shore stops short of the East Patch reef (z -212).
 * - The airport island is x 516..721, z -440..150: 205 x 590 m, room for a north-south runway of about 560 m beside
 *   a terminal and hangars. It stands 90 m east of Isla Larga, the shortest gap the elevated bridge spans within its
 *   ramps' grade.
 * - Both keep a shelf's reach and a little more (water.ts LAND_REACH + 10) inside the plateau's edge, so each island's
 *   own shelf is back down to the bay floor before the drop-off, and the reef wall is shaped by no shore. The airport
 *   island stops 99 m short of the east edge, so the debris field's sunken plane (26 m inside it) lies on open floor.
 * - Their south shores are at z 150, so the sea's south wall (z 428) is still about the airspace's margin past the
 *   southernmost land, and stays where it was.
 */
export const ISLA_LARGA: Land = { name: 'Isla Larga', kind: 'land', west: 176, east: 426, north: -150, south: 150 };
export const AIRPORT_ISLAND: Land = { name: 'Airport island', kind: 'land', west: 516, east: 721, north: -440, south: 150 };

/** Every land of the two islands (their beaches and docks join them here as they are built). */
export const ISLA_LANDS: readonly Land[] = [ISLA_LARGA, AIRPORT_ISLAND];

/** Whether a layout has the islands. */
export const hasIsla = (layout: Pick<BlockLayout, 'lands'>): boolean => layout.lands.some((l) => l.name === ISLA_LARGA.name);

/** Where a boat lands a visitor for now: the middle of each island's west shore, a few steps in. */
export const ISLA_LANDING = { x: ISLA_LARGA.west + 6, z: (ISLA_LARGA.north + ISLA_LARGA.south) / 2 } as const;
export const AIRPORT_LANDING = { x: AIRPORT_ISLAND.west + 6, z: (AIRPORT_ISLAND.north + AIRPORT_ISLAND.south) / 2 } as const;
