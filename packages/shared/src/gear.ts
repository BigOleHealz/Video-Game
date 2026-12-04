import { RENTAL_DESK } from './world/city';
import { BASE_BUILDINGS } from './world/military';

/**
 * Gear: things a player buys once, keeps, and wears or takes off, unlike the market's goods, which are used
 * up. The first is a scuba set, sold at the East Quay rental desk on the jetty head (where divers go in):
 * worn in the water, its tank does the breathing for five minutes (swim.ts SCUBA_TANK), refilled at the surface.
 *
 * Gear is per player. What a player owns is an unlock that outlives a session once accounts land (O2),
 * so the server keeps it behind one interface (server/gear.ts, `GearLocker`) that persistence can back.
 * What's worn rides in the snapshot (the scuba bit), so everyone draws the tank and mask, and the
 * wearer's own prediction breathes the same as the server.
 */

/** Gear in wire order: each item's bit is 1 << its index. */
/** What the dive desk charges for a rod (fishing.ts re-exports it; kept here so gear.ts imports nothing from fishing, which would close an import cycle through swim.ts). */
export const ROD_PRICE = 100;

export const GEAR = ['scuba', 'jetpack', 'scooter', 'rod'] as const;
export type GearItem = (typeof GEAR)[number];

export interface GearInfo {
  name: string;
  price: number;
  description: string;
}

export const GEAR_INFO: Record<GearItem, GearInfo> = {
  scuba: { name: 'Scuba set', price: 300, description: 'A tank, regulator and mask: five minutes of air under water, refilled free at the surface.' },
  // The jetpack (jetpack.ts): free in the testing armory; under the street armory bought at the base's quartermaster.
  // The price is the first dial if packs are too common (docs/PLAN.md M5b).
  jetpack: { name: 'Jetpack', price: 25000, description: 'Twin-tank backpack. Space lifts off, C lets down, Shift boosts. Refuel at a fuel station.' },
  // The diver scooter (scooter.ts): out by itself in the water, like the scuba set.
  scooter: { name: 'Diver scooter', price: 600, description: 'Push forward in the water and it pulls you along where you look. Charges at this desk.' },
  // Rod and reel fishing (fishing.ts): out in the hands, Fire casts and reels instead of shooting.
  rod: { name: 'Fishing rod', price: ROD_PRICE, description: 'Rod and reel. Cast from a boat, a pier or the shore, then fight the fish in.' },
};

export const gearBit = (item: GearItem): number => 1 << GEAR.indexOf(item);
export const hasGear = (mask: number, item: GearItem): boolean => (mask & gearBit(item)) !== 0;

/** Where gear is sold: the rental desk on the East Quay jetty head. Stand this close to it (m) to buy. */
export const GEAR_DESK = { x: RENTAL_DESK.x, z: RENTAL_DESK.z, name: 'East Quay Dive & Rentals' } as const;
export const GEAR_DESK_REACH = 3;
export const atGearDesk = (x: number, z: number): boolean => Math.hypot(x - GEAR_DESK.x, z - GEAR_DESK.z) <= GEAR_DESK_REACH;

const HQ = BASE_BUILDINGS.find((b) => b.id === 'base-hq')!;
/**
 * The military base's quartermaster: a serving hatch in the headquarters' west wall, onto the spine road, 6 m south of
 * its middle. Rooms with the island only. The jetpack is sold here.
 */
export const QUARTERMASTER = { x: HQ.x - HQ.w / 2 - 1.1, z: HQ.z + 6, name: 'Base Quartermaster' } as const;

/** Where each item is sold, and the desk's name. */
export const GEAR_SHOPS: Record<GearItem, { x: number; z: number; name: string }> = { scuba: GEAR_DESK, jetpack: QUARTERMASTER, scooter: GEAR_DESK, rod: GEAR_DESK };

/** The items sold at the desk (x, z) is in reach of, in GEAR order (the dive desk sells several). */
export function gearShopItems(x: number, z: number): GearItem[] {
  return GEAR.filter((item) => gearSoldAt(item, x, z));
}

/** Whether `item` is sold at a desk (x, z) is in reach of. */
export function gearSoldAt(item: GearItem, x: number, z: number): boolean {
  const d = GEAR_SHOPS[item];
  return Math.hypot(x - d.x, z - d.z) <= GEAR_DESK_REACH;
}

/**
 * The item on offer at the desk (x, z) is in reach of, or null: the first one sold there that `owned` (a mask over
 * GEAR) doesn't have yet, else the first sold there.
 */
export function gearShopAt(x: number, z: number, owned = 0): GearItem | null {
  const here = gearShopItems(x, z);
  return here.find((item) => !hasGear(owned, item)) ?? here[0] ?? null;
}

/** Client → server. Buy needs the desk; Wear and TakeOff need the item. */
export const GearActionCode = { Buy: 1, Wear: 2, TakeOff: 3 } as const;

/** Replies, shown to the player who acted. Index 0 is none. */
export const GEAR_NOTICES = [
  '',
  'Bought it. It goes on when you enter the water.',
  'You already own that.',
  'You need more cash for that.',
  'Walk up to the dive desk.',
  'You don’t own that.',
  'Scuba on. It goes on in the water.',
  'Scuba off. Stowed in your kit.',
  'Bought it. Space lifts off. Refuel at a fuel station.',
  'Walk up to the quartermaster’s hatch.',
  'Jetpack on. Space lifts off.',
  'Jetpack off. Stowed in your kit.',
  'Not sold in this room.',
  'Bought it. Push forward in the water to ride it.',
  'Scooter on. It comes out in the water.',
  'Scooter off. Stowed in your kit.',
  'Bought a rod. Hold fire to cast into the water.',
  'Rod out. Hold fire to cast.',
  'Rod away.',
] as const;
export type GearNotice = (typeof GEAR_NOTICES)[number];
export const gearNotice = (text: GearNotice): number => GEAR_NOTICES.indexOf(text);
