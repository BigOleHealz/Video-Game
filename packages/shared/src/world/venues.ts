/**
 * What each walk-in shop is on the inside (docs/PLAN.md M6c, "unique interiors"). A table from building id to the venue
 * that fills its street floor: the template that furnishes it (walk-in-venues.ts), the name on its sign, and any change
 * it makes to the building's street front (an open front of roll-up bays, a side with no doors). Pure data: the world,
 * like the layout, the same in every room.
 */

/** A facade by its outward direction: n is -z, e is +x, s is +z, w is -x (the order of kit-plan's `sides`). */
export type Facing = 'n' | 'e' | 's' | 'w';

export type VenueKind = 'beach-bar' | 'bodega' | 'gun-store' | 'pharmacy' | 'surf-shop' | 'mini-mart';

export interface Venue {
  kind: VenueKind;
  /** The street front its template treats as the front (its back wall is opposite). Default: the open front, else south. */
  front?: Facing;
  /** The name on its sign. Placeholders the owner can change here. */
  name: string;
  /** Street fronts that are open bays under roll-up shutters (no glass) instead of storefronts. */
  openFront?: Facing;
  /** Street fronts with no doors: plain wall (for a back bar against it) or shop glass. */
  closed?: { side: Facing; as: 'wall' | 'glass' }[];
  /** Floor finish on the street floor (sRGB): boards for the bar, worn tile for the bodega. */
  floor: number;
  /** Its sign's letter colour (sRGB) and night glow. */
  sign: { paint: number; glow: number };
}

export const VENUES: Readonly<Record<string, Venue>> = {
  // Harbor Key's north market hall, across the waterfront avenue from the Beach Club: the cheap, quiet dive between the
  // club's day party and Club Lucero. Its avenue front is open to the street and the sand.
  'market-1': {
    kind: 'beach-bar',
    name: 'Low Tide',
    openFront: 'e',
    closed: [{ side: 'w', as: 'wall' }],
    floor: 0x9a7350,
    sign: { paint: 0x1f6f78, glow: 3 },
  },
  // The south hall, on the corner of the avenue and the south street: a cluttered corner bodega.
  'market-2': {
    kind: 'bodega',
    name: 'Key Corner Deli',
    closed: [{ side: 'w', as: 'glass' }],
    floor: 0xc9c1b0,
    sign: { paint: 0xd8352a, glow: 3.5 },
  },
  // Ocean Deco, across the avenue from the bank: a gun store with a three-lane range behind the gun wall.
  'deco-w1': {
    kind: 'gun-store',
    name: 'Ocean Deco Arms',
    front: 'n',
    closed: [{ side: 'e', as: 'glass' }, { side: 'w', as: 'glass' }],
    floor: 0x8f8a82,
    sign: { paint: 0x1d1d1f, glow: 2 },
  },
  // Harbor Key's high street: a bright pharmacy.
  'deco-e1': {
    kind: 'pharmacy',
    name: 'Bayside Pharmacy',
    front: 'n',
    floor: 0xe9ecea,
    sign: { paint: 0x2b8a4a, glow: 3.5 },
  },
  // Facing the volleyball court and the beach: a surf and skate shop.
  'deco-e2': {
    kind: 'surf-shop',
    name: 'Offshore Surf Co',
    front: 's',
    floor: 0xc49a6c,
    sign: { paint: 0xe07a2f, glow: 3 },
  },
  // Pelican Fuel's shop: the bodega's corporate cousin, clean and bright.
  'pelican-fuel': {
    kind: 'mini-mart',
    name: 'Pelican Fuel',
    front: 'n',
    floor: 0xdcdcd6,
    sign: { paint: 0x1f5fa8, glow: 3.5 },
  },
};

export const venueOf = (id: string): Venue | null => VENUES[id] ?? null;

/** Index of a facing in kit-plan's `sides()` order. */
export const FACING_SIDE: Readonly<Record<Facing, number>> = { n: 0, e: 1, s: 2, w: 3 };
