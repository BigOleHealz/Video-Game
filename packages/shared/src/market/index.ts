import type { StaticBox } from '../casino/geometry';

/**
 * Harbor Key Market, ported from the old game's harbor-trade.js and market-goods.js: four counters, each with a
 * shopkeeper and a little stock. Buy with cash at the counter. A shopkeeper who is killed leaves the counter
 * unattended, and anyone can take what's left for free; a new one is back 45 s later with fresh stock. Every
 * counter restocks every 4 minutes. What you buy goes in your inventory until you use it, and drops in your cash
 * bag when you die.
 *
 * The old game's halls had shop interiors. Ours are solid kit buildings, so the counters are open stalls in the
 * 4 m covered alley between the two halls (x 8..22, z -189..-185): two against each hall's wall.
 */

/** The goods, in wire order. The old game's salvage chart (needs the district map) and patrol sidearm (a police drop) come later. */
export const GOODS = ['snack', 'wrap', 'tape'] as const;
export type Good = (typeof GOODS)[number];
export type Inventory = Record<Good, number>;

export interface GoodInfo {
  name: string;
  price: number;
  description: string;
}

export const GOOD_INFO: Record<Good, GoodInfo> = {
  snack: { name: 'Guava snack', price: 8, description: 'Restores 18 health.' },
  wrap: { name: 'First-aid wrap', price: 20, description: 'Restores 40 health.' },
  tape: { name: 'Marine repair kit', price: 35, description: 'Restores 60 HP to a damaged, empty car beside you.' },
};

/** Health a snack and a wrap restore. */
export const HEAL: Partial<Record<Good, number>> = { snack: 18, wrap: 40 };
/** Car health a repair kit restores. */
export const REPAIR = 60;
/** A repair kit works on a car whose centre is this close (m), that is empty and nearly still. */
export const REPAIR_REACH = 3.8;
export const REPAIR_STILL = 0.35;
/** Most of one good a player can carry. */
export const MAX_CARRY = 99;

export const KEEPER_RETURN_SECONDS = 45;
export const RESTOCK_SECONDS = 4 * 60;

export const emptyInventory = (): Inventory => ({ snack: 0, wrap: 0, tape: 0 });

/** The covered alley between the market halls. */
export const MARKET_ALLEY = { west: 8, east: 22, north: -189, south: -185 } as const;

export interface Stall {
  id: number;
  name: string;
  /** The counter's centre. */
  x: number;
  z: number;
  /** Where the shopkeeper stands, and which way they face (towards the customer). */
  keeper: { x: number; z: number; yaw: number };
  /** Which way the customer side is from the counter: +1 south, -1 north. */
  side: 1 | -1;
  stock: Inventory;
  /** The keeper's look (an index into the client's street cast). */
  look: number;
}

const COUNTER_HALF = { x: 1.1, z: 0.25 };
export const COUNTER_HEIGHT = 1.0;
/** Stand within this of the counter's customer edge to be served. */
export const COUNTER_REACH = 1.3;

function stall(id: number, name: string, x: number, side: 1 | -1, stock: Partial<Inventory>, look: number): Stall {
  // Against the north hall's south wall (side +1, customers to the south) or the south hall's north wall.
  const wall = side === 1 ? MARKET_ALLEY.north : MARKET_ALLEY.south;
  const z = wall + side * 1.0;
  // yaw 0 faces -Z; a keeper on the north side faces south (+Z), yaw π.
  return { id, name, x, z, keeper: { x, z: wall + side * 0.45, yaw: side === 1 ? Math.PI : 0 }, side, stock: { ...emptyInventory(), ...stock }, look };
}

/** Stock is the old game's four counters, in order. */
export const STALLS: readonly Stall[] = [
  stall(0, 'Isabel’s Marine Supply', 11.5, 1, { tape: 3, wrap: 2 }, 3),
  stall(1, 'Ana’s Snacks', 18.5, 1, { snack: 2 }, 7),
  stall(2, 'Nora’s Pharmacy', 11.5, -1, { snack: 6, wrap: 3 }, 10),
  stall(3, 'Mei’s Harbor Goods', 18.5, -1, { wrap: 4, tape: 2 }, 12),
];

/** Counters as static collision, so nobody walks through them. */
export const MARKET_STATICS: readonly StaticBox[] = STALLS.map((s) => ({ x: s.x, y: COUNTER_HEIGHT / 2, z: s.z, hx: COUNTER_HALF.x, hy: COUNTER_HEIGHT / 2, hz: COUNTER_HALF.z }));
export const COUNTER_SIZE = { w: COUNTER_HALF.x * 2, d: COUNTER_HALF.z * 2, h: COUNTER_HEIGHT };

/** The counter a player at (x, z) is served at, if any: on the customer side, within reach of its front. */
export function stallAt(x: number, z: number): Stall | null {
  let best: Stall | null = null;
  let bestD = Infinity;
  for (const s of STALLS) {
    const front = s.z + s.side * COUNTER_HALF.z;
    if ((z - front) * s.side < -0.05) continue;
    const dx = Math.max(0, Math.abs(x - s.x) - COUNTER_HALF.x);
    const d = Math.hypot(dx, z - front);
    if (d <= COUNTER_REACH && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** What a counter shows everyone: whether its keeper is down, and what's left. */
export interface StallView {
  down: boolean;
  stock: Inventory;
}

/** Client → server. Buy and Take name a good; TakeAll empties an unattended counter; Use uses one of yours anywhere. */
export const MarketActionCode = { Buy: 1, Take: 2, TakeAll: 3, Use: 4 } as const;

/** Replies, shown to the player who acted. Index 0 is none. */
export const MARKET_NOTICES = [
  '',
  'Bought it.',
  'Collected it.',
  'Collected the remaining stock.',
  'Sold out.',
  'You need more cash for that.',
  'Walk up to a counter.',
  'The counter is unattended.',
  'The shopkeeper is serving customers.',
  'You do not have that.',
  'You already have full health.',
  'Stand beside a damaged, empty car.',
  'Used it.',
  'Get out of the car first.',
  'Your pockets are full.',
] as const;
export type MarketNotice = (typeof MARKET_NOTICES)[number];
export const notice = (text: MarketNotice): number => MARKET_NOTICES.indexOf(text);

/** What the counter you stand at offers: one line per good with stock, priced unless the counter is unattended. Pure, for tests and the UI. */
export function stallOffers(view: StallView): { good: Good; label: string }[] {
  return GOODS.filter((g) => view.stock[g] > 0).map((g) => ({
    good: g,
    label: view.down ? `Take ${GOOD_INFO[g].name} (${view.stock[g]})` : `${GOOD_INFO[g].name} $${GOOD_INFO[g].price} (${view.stock[g]})`,
  }));
}
