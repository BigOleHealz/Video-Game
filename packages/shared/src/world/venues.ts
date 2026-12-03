/**
 * What each walk-in shop is on the inside (docs/PLAN.md M6c, "unique interiors"). A table from building id to the venue
 * that fills its street floor: the template that furnishes it (walk-in-venues.ts), the name on its sign, and any change
 * it makes to the building's street front (an open front of roll-up bays, a side with no doors). Pure data: the world,
 * like the layout, the same in every room.
 */

/** A facade by its outward direction: n is -z, e is +x, s is +z, w is -x (the order of kit-plan's `sides`). */
export type Facing = 'n' | 'e' | 's' | 'w';

export type VenueKind = 'beach-bar' | 'bodega' | 'gun-store' | 'pharmacy' | 'surf-shop' | 'mini-mart' | 'barber' | 'pawn' | 'fish-market' | 'laundromat' | 'diner' | 'auto-repair' | 'boat-yard';

export interface Venue {
  kind: VenueKind;
  /** The street front its template treats as the front (its back wall is opposite). Default: the open front, else south. */
  front?: Facing;
  /** Two venues side by side behind one front (split by a party wall across the middle of the long axis), toward a = 0 first. */
  halves?: [VenueKind, VenueKind];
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
  // The mainland strip with two street doors: a barber in the west half, a pawn shop in the east.
  'shops-c1': {
    kind: 'barber',
    halves: ['barber', 'pawn'],
    name: 'Sal’s Cuts & Pawn',
    front: 's',
    floor: 0xd8d0c0,
    sign: { paint: 0x26476e, glow: 3 },
  },
  // On the mainland waterfront by the moored cruisers: a fish market and bait shop.
  'shops-s1': {
    kind: 'fish-market',
    name: 'Dockside Fish & Bait',
    front: 'n',
    floor: 0xb9c2c4,
    sign: { paint: 0x2f6d9a, glow: 3 },
  },
  // Further along the waterfront strip, flats above: a laundromat.
  'shops-s2': {
    kind: 'laundromat',
    name: 'Suds Laundromat',
    front: 'n',
    floor: 0xe4e0d6,
    sign: { paint: 0x8b4fb0, glow: 3.5 },
  },
  // The Mangle Café, by the spawn: a Cuban diner with a walk-up coffee window (a ventanita) on the avenue.
  cafe: {
    kind: 'diner',
    name: 'Mangle Café',
    front: 's',
    floor: 0xb8664a,
    sign: { paint: 0x2f7f73, glow: 1.5 },
  },
  // Bayfront Motor Works, on the mainland: a two-bay repair shop, one car up on the lift, one with its hood open.
  garage: {
    kind: 'auto-repair',
    name: 'Bayfront Motor Works',
    front: 'n',
    floor: 0xa8987e,
    sign: { paint: 0xb3392f, glow: 2.5 },
  },
  // Lantern Point's yacht club service shed: a RIB up on a cradle, outboards on stands.
  'lantern-service': {
    kind: 'boat-yard',
    name: 'Lantern Yacht Club Service',
    front: 'w',
    floor: 0xa89a84,
    sign: { paint: 0x1f4f7a, glow: 2.5 },
  },
};

export const venueOf = (id: string): Venue | null => VENUES[id] ?? null;

/** Index of a facing in kit-plan's `sides()` order. */
export const FACING_SIDE: Readonly<Record<Facing, number>> = { n: 0, e: 1, s: 2, w: 3 };

/**
 * Who lives in each house: its street-floor rooms in order (walk-in.ts lays them out in a row, two rows in a deep house),
 * the household's palette, and what it adds to each room (walk-in.ts groupsFor).
 */
export type HouseholdKind = 'beach-family' | 'retirees' | 'surfers' | 'grow-house' | 'modern' | 'retro';

export interface Household {
  kind: HouseholdKind;
  rooms: readonly ('living' | 'kitchen' | 'bedroom')[];
  /** Upholstery and bedding (sRGB), picked from per room. */
  fabric: readonly number[];
  /** Woodwork (sRGB). */
  wood: readonly number[];
  /** Kitchen cabinet paint (sRGB). */
  paint: number;
  /** The street floor's finish (sRGB). */
  floor: number;
}

export const HOUSEHOLDS: Readonly<Record<string, Household>> = {
  // A young family: bright colours, bunk beds and toys, a boogie board by the door.
  'house-1': { kind: 'beach-family', rooms: ['living', 'kitchen', 'bedroom'], fabric: [0x3d7dd9, 0xf2c14e, 0x5aa65a, 0xe58a3a], wood: [0xc9a77c, 0xd8bc92], paint: 0x9fd0d6, floor: 0xc9a77c },
  // A retired couple: dusty rose and sage, dark wood, bookcases, twin beds.
  'house-2': { kind: 'retirees', rooms: ['living', 'kitchen', 'bedroom'], fabric: [0xb98a8a, 0x8fa38a, 0xc9b79a, 0x9a8aa8], wood: [0x5a3c28, 0x6e4a32], paint: 0xe8dcc0, floor: 0x9a7050 },
  // A surfers' share house: boards on every wall, beanbags, mattresses on the floor.
  'house-3': { kind: 'surfers', rooms: ['living', 'kitchen', 'bedroom', 'bedroom'], fabric: [0x2f5d6e, 0x8a7a5a, 0x4f6b3c, 0x6e3f3a], wood: [0xa98563, 0x8b6a4a], paint: 0xd6d2c8, floor: 0xb08a5e },
  // A grow house: one tired sofa out front, and the bedrooms full of grow tents.
  'house-4': { kind: 'grow-house', rooms: ['living', 'kitchen', 'bedroom', 'bedroom'], fabric: [0x55524c, 0x4a4f55], wood: [0x6e6a62], paint: 0xbdb8ac, floor: 0xab9172 },
};

export const householdOf = (id: string): Household | null => HOUSEHOLDS[id] ?? null;

/**
 * The upstairs flats' styles (docs/PLAN.md M6c): modern, retro, student (furnished like the surfers' share house) and
 * family (like the beach family). One flat per storey; neighbouring storeys never repeat a style.
 */
export const FLAT_STYLES: readonly Household[] = [
  { kind: 'modern', rooms: [], fabric: [0x8d969c, 0xd8d4cc, 0x3a3d40], wood: [0xd8c4a4, 0xe9e4da], paint: 0xf2f0ea, floor: 0xc9b89c },
  { kind: 'retro', rooms: [], fabric: [0xd9822b, 0xc9a23a, 0x2f7f73, 0x8a4a2a], wood: [0x5a3c28, 0x6e4a32], paint: 0x9fc9a8, floor: 0x9a7350 },
  { kind: 'surfers', rooms: [], fabric: [0x2f5d6e, 0x6e3f3a, 0x4f6b3c, 0x55524c], wood: [0xa98563, 0x8b6a4a], paint: 0xd6d2c8, floor: 0xb08a5e },
  { kind: 'beach-family', rooms: [], fabric: [0x3d7dd9, 0xf2c14e, 0x5aa65a, 0xe58a3a], wood: [0xc9a77c, 0xd8bc92], paint: 0x9fd0d6, floor: 0xc9a77c },
];

/** A building's flat style on a storey. */
export function flatStyleOf(id: string, storey: number): Household {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return FLAT_STYLES[(h + storey) % FLAT_STYLES.length]!;
}
