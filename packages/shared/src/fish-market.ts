import { TICK_HZ } from './constants';
import { FISH, fishWeightKg, type FishKind } from './spearfish';
export { FISH_STALL, FISHMONGER, FISH_STALL_ZONE, fishStallAt, fishStallStatics } from './world/fish-stall';

/**
 * The fish market (docs/PLAN.md, "Fish market"): speared fish go into a catch bag instead of paying at once, and the
 * fishmonger's stall on the East Quay jetty head buys them by weight. Prices come from the species table
 * (`pricePerKg`, `fishWeightKg`), a trophy fish is worth half again, a bounty species double, and selling one species
 * over and over drives its price down (per player) until it recovers.
 */

/** The bag takes this many kilograms and this many fish, whichever fills first. A fish heavier than the bag is a haul, carried alone. */
export const FISH_BAG_KG = 60;
export const FISH_BAG_COUNT = 8;
/** Dollars per table price unit: a yellowfin pays about $150 and a marlin about $1,000 at their usual size. */
export const FISH_PRICE_RATE = 0.18;
export const FISH_TROPHY_BONUS = 1.5;
export const FISH_BOUNTY_BONUS = 2;
/** Each fish of a species sold in one go lowers that species' price to this share of what it was, down to the floor. */
export const DEMAND_STEP = 0.92;
export const DEMAND_FLOOR = 0.5;
/** A price that dropped to the floor is back in full after this long. */
export const DEMAND_RECOVER_SECONDS = 180;
export const DEMAND_RECOVER_PER_TICK = (1 - DEMAND_FLOOR) / (DEMAND_RECOVER_SECONDS * TICK_HZ);
/** Hauling a fish heavier than the bag: movement is scaled by this and there's no sprint (the client bends its input). */
export const HAUL_SPEED = 0.5;

/** A fish in the bag, as the server and the owner's client know it. */
export interface BagFish {
  kind: FishKind;
  lengthCm: number;
  trophy: boolean;
  bounty: boolean;
}

export const bagFishKg = (f: Pick<BagFish, 'kind' | 'lengthCm'>): number => fishWeightKg(f.kind, f.lengthCm);

/** What the market pays for one fish with `demand` (0.5..1) for its species. Whole dollars. */
export function fishValue(f: BagFish, demand = 1): number {
  const species = FISH[f.kind]!;
  return Math.max(1, Math.round(bagFishKg(f) * species.pricePerKg * FISH_PRICE_RATE * (f.trophy ? FISH_TROPHY_BONUS : 1) * (f.bounty ? FISH_BOUNTY_BONUS : 1) * demand));
}

/** A fish heavier than the whole bag: a trophy haul, carried alone. */
export const isHaul = (f: Pick<BagFish, 'kind' | 'lengthCm'>): boolean => bagFishKg(f) > FISH_BAG_KG;
export const bagHauling = (bag: readonly BagFish[]): boolean => bag.some(isHaul);
export const bagKg = (bag: readonly BagFish[]): number => Math.round(bag.reduce((n, f) => n + bagFishKg(f), 0) * 10) / 10;

/** Why a fish can't go in the bag now, or null when it fits. A haul needs an empty bag; nothing fits beside one. */
export function bagRefusal(bag: readonly BagFish[], fish: Pick<BagFish, 'kind' | 'lengthCm'>): 'full' | 'heavy' | null {
  if (!bag.length) return null;
  if (bagHauling(bag) || isHaul(fish)) return 'heavy';
  if (bag.length >= FISH_BAG_COUNT || bagKg(bag) + bagFishKg(fish) > FISH_BAG_KG) return 'full';
  return null;
}

/** One sale: what sold, the dollars per fish and the total. `keepTrophies` leaves the trophy fish in the bag. */
export interface Sale {
  sold: { fish: BagFish; price: number }[];
  kept: BagFish[];
  total: number;
  /** The species' demand after the sale (0.5..1), in FishKind order. */
  demand: number[];
}

/** Prices a bag at the stall: each fish of a species in turn lowers that species' price. Pure, so the server and tests share it. */
export function priceSale(bag: readonly BagFish[], demand: readonly number[], keepTrophies: boolean): Sale {
  const next = FISH.map((_, i) => demand[i] ?? 1);
  const sold: Sale['sold'] = [];
  const kept: BagFish[] = [];
  let total = 0;
  for (const fish of bag) {
    if (keepTrophies && fish.trophy) {
      kept.push(fish);
      continue;
    }
    const price = fishValue(fish, next[fish.kind]!);
    next[fish.kind] = Math.max(DEMAND_FLOOR, next[fish.kind]! * DEMAND_STEP);
    sold.push({ fish, price });
    total += price;
  }
  return { sold, kept, total, demand: next };
}
/** What the stall says to someone who asked (index into this list on the wire). */
export const FISH_NOTICES = ['', 'Bag full. Sell your catch.', 'Too heavy to carry with other fish.', 'Nothing to sell.', 'Walk up to the fish stall.', 'Sold.'] as const;
export type FishNotice = (typeof FISH_NOTICES)[number];
export const fishNotice = (text: FishNotice): number => FISH_NOTICES.indexOf(text);

/** What the player asks the stall to do. */
export const FishSale = { All: 0, KeepTrophies: 1 } as const;
export type FishSale = (typeof FishSale)[keyof typeof FishSale];
