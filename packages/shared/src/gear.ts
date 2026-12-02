import { RENTAL_DESK } from './world/city';

/**
 * Gear: things a player buys once, keeps, and wears or takes off, unlike the market's goods, which are used
 * up. The first is a scuba set, sold at the East Quay rental desk on the jetty head (where divers go in):
 * worn in the water, its tank does the breathing, so the diver never runs out of air.
 *
 * Gear is per player. What a player owns is an unlock that outlives a session once accounts land (O2),
 * so the server keeps it behind one interface (server/gear.ts, `GearLocker`) that persistence can back.
 * What's worn rides in the snapshot (the scuba bit), so everyone draws the tank and mask, and the
 * wearer's own prediction breathes the same as the server.
 */

/** Gear in wire order: each item's bit is 1 << its index. */
export const GEAR = ['scuba'] as const;
export type GearItem = (typeof GEAR)[number];

export interface GearInfo {
  name: string;
  price: number;
  description: string;
}

export const GEAR_INFO: Record<GearItem, GearInfo> = {
  scuba: { name: 'Scuba set', price: 300, description: 'A tank, regulator and mask. Worn in the water, you never run out of air.' },
};

export const gearBit = (item: GearItem): number => 1 << GEAR.indexOf(item);
export const hasGear = (mask: number, item: GearItem): boolean => (mask & gearBit(item)) !== 0;

/** Where gear is sold: the rental desk on the East Quay jetty head. Stand this close to it (m) to buy. */
export const GEAR_DESK = { x: RENTAL_DESK.x, z: RENTAL_DESK.z, name: 'East Quay Dive & Rentals' } as const;
export const GEAR_DESK_REACH = 3;
export const atGearDesk = (x: number, z: number): boolean => Math.hypot(x - GEAR_DESK.x, z - GEAR_DESK.z) <= GEAR_DESK_REACH;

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
] as const;
export type GearNotice = (typeof GEAR_NOTICES)[number];
export const gearNotice = (text: GearNotice): number => GEAR_NOTICES.indexOf(text);
