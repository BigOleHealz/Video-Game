import { LOADOUTS, Weapon, WEAPONS, weaponBit, type Armory } from './combat';
import { TICK_HZ } from './constants';
import { walkInPlan } from './walk-in';
import type { BlockLayout } from './world/block';
import { reserveFull } from './zombies/shop';

/**
 * The Free Roam gun store (issue #729, docs/PLAN.md): Ocean Deco Arms in the `deco-w1` building on Harbor Key, across
 * the avenue from the bank. Guns, throwables, armor and ammo are bought for cash at its display counter. Bought guns
 * are kept on death (the player respawns with one magazine each); picked-up guns are still lost. Pure tables and
 * functions, so the server's checks and the client's buy menu agree. Prices are a first tuning pass: change them here.
 */

/** The building the store trades in (shared/world/venues.ts names it). */
export const GUN_STORE_BUILDING = 'deco-w1';
export const GUN_STORE_NAME = 'Ocean Deco Arms';

export type GunStoreCategory = 'Pistols' | 'Shotguns' | 'SMGs' | 'Rifles' | 'Throwables' | 'Armor' | 'Ammo';
export const GUN_STORE_CATEGORIES: readonly GunStoreCategory[] = ['Pistols', 'Shotguns', 'SMGs', 'Rifles', 'Throwables', 'Armor', 'Ammo'];

export interface GunStoreItem {
  kind: 'gun' | 'throw' | 'armor' | 'ammo-box';
  /** The weapon sold (WEAPONS index); -1 for armor and the ammo box. */
  weapon: number;
  name: string;
  category: GunStoreCategory;
  /** Cash for the gun (or one throwable, or a fresh plate of armor). */
  price: number;
  /** A gun's ammo: `ammoPrice` buys `ammoRounds` spare rounds, charged pro rata for what a refill adds. Armor: the repair. */
  ammoPrice: number;
  ammoRounds: number;
}

/** Everything the counter sells, by wire index. Not sold here: launchers, flamethrower, charges, drones (the base keeps those). */
export const GUN_STORE: readonly GunStoreItem[] = [
  { kind: 'gun', weapon: Weapon.Sidearm, name: 'Sidearm', category: 'Pistols', price: 600, ammoPrice: 60, ammoRounds: 12 },
  { kind: 'gun', weapon: Weapon.Shotgun, name: 'Pump shotgun', category: 'Shotguns', price: 1800, ammoPrice: 120, ammoRounds: 5 },
  { kind: 'gun', weapon: Weapon.Smg, name: 'SMG', category: 'SMGs', price: 2500, ammoPrice: 150, ammoRounds: 30 },
  { kind: 'gun', weapon: Weapon.Carbine, name: 'Carbine', category: 'Rifles', price: 4000, ammoPrice: 200, ammoRounds: 30 },
  { kind: 'gun', weapon: Weapon.Rifle, name: 'Sniper rifle', category: 'Rifles', price: 9000, ammoPrice: 250, ammoRounds: 5 },
  { kind: 'gun', weapon: Weapon.Lmg, name: 'LMG', category: 'Rifles', price: 14000, ammoPrice: 500, ammoRounds: 100 },
  { kind: 'throw', weapon: Weapon.Grenade, name: 'Grenade', category: 'Throwables', price: 250, ammoPrice: 250, ammoRounds: 1 },
  { kind: 'throw', weapon: Weapon.Molotov, name: 'Molotov', category: 'Throwables', price: 150, ammoPrice: 150, ammoRounds: 1 },
  { kind: 'armor', weapon: -1, name: 'Body armor', category: 'Armor', price: 1500, ammoPrice: 500, ammoRounds: 0 },
  { kind: 'ammo-box', weapon: -1, name: 'Ammo box', category: 'Ammo', price: 0, ammoPrice: 0, ammoRounds: 0 },
];

/** The weapons the store sells, in catalogue order: the order of the spare-round list on the wire. */
export const GUN_STORE_WEAPONS: readonly number[] = GUN_STORE.filter((i) => i.weapon >= 0).map((i) => i.weapon);
export const GUN_STORE_ARMOR = GUN_STORE.findIndex((i) => i.kind === 'armor');
export const GUN_STORE_AMMO_BOX = GUN_STORE.findIndex((i) => i.kind === 'ammo-box');
/** The ammo box fills every owned gun for this share of the single refills' total. */
export const AMMO_BOX_DISCOUNT = 0.9;

/** Throwables carried beyond the one in hand: up to five in all. */
export const THROW_SPARE = 4;
/** Free Roam body armor: soaks this much bullet damage before health. One plate; it's gone when it runs out. */
export const STORE_ARMOR_MAX = 50;
/** Drawing a gun in the store (or on its clerk) shuts the counter to that player for this long. */
export const STORE_BAN_TICKS = 60 * TICK_HZ;
/** A gun bought comes with its magazine loaded and this many spare magazines. */
export const BOUGHT_SPARE_MAGS = 1;

/** Spare rounds a weapon can carry in Free Roam: a gun's full reserve (one table with Zombie Survival), throwables THROW_SPARE. */
export function spareCap(weapon: number): number {
  const w = WEAPONS[weapon];
  if (!w) return 0;
  if (w.kind === 'throw') return THROW_SPARE;
  return reserveFull(weapon);
}

/**
 * Whether a weapon's reloads draw on finite spare rounds in a room with this armory. Zombie rooms: every gun with a
 * reserve (as before). Free Roam: what the store sells, unless the armory starts everyone with it (the testing loadout
 * keeps its free reloads); launchers, the flamethrower, charges and drones stay free (the base's kit).
 */
export function finiteAmmo(armory: Armory, weapon: number): boolean {
  if (armory === 'zombies') return reserveFull(weapon) > 0;
  return GUN_STORE_WEAPONS.includes(weapon) && !(LOADOUTS[armory].owned & weaponBit(weapon));
}

/** The counter's notices, by wire index: the reply to a buy. */
export const GUN_STORE_NOTICES = [
  '',
  'Bought.',
  'Ammo bought.',
  'Armor on.',
  'Armor repaired.',
  'Not enough cash.',
  'Walk up to the counter.',
  'Not from a vehicle.',
  'Ammo is full.',
  'Armor is full.',
  'You already own that. Buy ammo instead.',
  'The clerk won’t serve you right now.',
  'The gun store is closed in this room.',
  'That one reloads free in this room.',
  'Nothing to fill: buy a gun first.',
  'Armor broken!',
  'No one is behind the counter.',
] as const;
export const StoreNotice = {
  None: 0,
  Bought: 1,
  AmmoBought: 2,
  Armored: 3,
  Repaired: 4,
  Poor: 5,
  TooFar: 6,
  InVehicle: 7,
  AmmoFull: 8,
  ArmorFull: 9,
  Owned: 10,
  Banned: 11,
  Closed: 12,
  FreeAmmo: 13,
  NothingToFill: 14,
  ArmorBroken: 15,
  NoClerk: 16,
} as const;

/** What the buyer asks the counter for. */
export const StoreAction = { Buy: 0, Ammo: 1 } as const;

/** What a player carries, as the store sees it: guns (bits), the bought ones (kept on death), and spare rounds by weapon. */
export interface StoreKit {
  owned: number;
  reserve: readonly number[];
}

export type StoreQuote =
  | { ok: true; action: 'gun' | 'throw' | 'ammo' | 'armor' | 'repair' | 'box'; price: number; weapon: number; rounds: number }
  | { ok: false; notice: number };

/** A refill's price: the rounds it adds, at the item's rate, rounded up to the dollar. */
export function ammoCost(item: GunStoreItem, rounds: number): number {
  if (rounds <= 0 || item.ammoRounds <= 0) return 0;
  return Math.ceil((rounds * item.ammoPrice) / item.ammoRounds);
}

/** Spare rounds a refill of `weapon` adds now. */
export function refillRounds(kit: StoreKit, weapon: number): number {
  return Math.max(0, spareCap(weapon) - (kit.reserve[weapon] ?? 0));
}

/** Each owned, finite gun's refill in the ammo box, and the boxed price. */
export function ammoBox(armory: Armory, kit: StoreKit): { weapons: number[]; price: number } {
  let sum = 0;
  const weapons: number[] = [];
  for (const item of GUN_STORE) {
    if (item.kind !== 'gun' || !(kit.owned & weaponBit(item.weapon)) || !finiteAmmo(armory, item.weapon)) continue;
    const rounds = refillRounds(kit, item.weapon);
    if (rounds <= 0) continue;
    weapons.push(item.weapon);
    sum += ammoCost(item, rounds);
  }
  return { weapons, price: Math.ceil(sum * AMMO_BOX_DISCOUNT) };
}

/**
 * What the counter would do for a player with `kit`, `armor` and `cash` asking for catalogue `index` (Buy or Ammo),
 * or why it won't. Where and whether they can shop (reach, vehicle, ban) is checked separately. Pure: the server acts
 * on it and the menu shows it.
 */
export function storeQuote(armory: Armory, index: number, action: number, kit: StoreKit, armor: number, cash: number): StoreQuote {
  const item = GUN_STORE[index];
  if (!item || armory === 'zombies') return { ok: false, notice: StoreNotice.Closed };
  const priced = (q: Extract<StoreQuote, { ok: true }>): StoreQuote => (cash < q.price ? { ok: false, notice: StoreNotice.Poor } : q);
  if (item.kind === 'armor') {
    if (armor >= STORE_ARMOR_MAX) return { ok: false, notice: StoreNotice.ArmorFull };
    return armor > 0 ? priced({ ok: true, action: 'repair', price: item.ammoPrice, weapon: -1, rounds: 0 }) : priced({ ok: true, action: 'armor', price: item.price, weapon: -1, rounds: 0 });
  }
  if (item.kind === 'ammo-box') {
    const box = ammoBox(armory, kit);
    if (!box.weapons.length) {
      const anyFinite = GUN_STORE_WEAPONS.some((w) => kit.owned & weaponBit(w) && finiteAmmo(armory, w) && WEAPONS[w]!.kind !== 'throw');
      return { ok: false, notice: anyFinite ? StoreNotice.AmmoFull : StoreNotice.NothingToFill };
    }
    return priced({ ok: true, action: 'box', price: box.price, weapon: -1, rounds: 0 });
  }
  const w = item.weapon;
  const owns = (kit.owned & weaponBit(w)) !== 0;
  // A throwable is bought one at a time: the first gives the weapon, each next one a spare, up to the carry limit.
  if (item.kind === 'throw') {
    if (owns && !finiteAmmo(armory, w)) return { ok: false, notice: StoreNotice.FreeAmmo };
    if (!owns) return priced({ ok: true, action: 'throw', price: item.price, weapon: w, rounds: 0 });
    if (refillRounds(kit, w) <= 0) return { ok: false, notice: StoreNotice.AmmoFull };
    return priced({ ok: true, action: 'ammo', price: item.ammoPrice, weapon: w, rounds: 1 });
  }
  if (action === StoreAction.Buy) {
    if (owns) return { ok: false, notice: StoreNotice.Owned };
    return priced({ ok: true, action: 'gun', price: item.price, weapon: w, rounds: 0 });
  }
  if (!owns) return { ok: false, notice: StoreNotice.NothingToFill };
  if (!finiteAmmo(armory, w)) return { ok: false, notice: StoreNotice.FreeAmmo };
  const rounds = refillRounds(kit, w);
  if (rounds <= 0) return { ok: false, notice: StoreNotice.AmmoFull };
  return priced({ ok: true, action: 'ammo', price: ammoCost(item, rounds), weapon: w, rounds });
}

/** Armor taking `amount` of bullet damage: what's left of the armor and what goes through to health. */
export function soakArmor(armor: number, amount: number): { armor: number; through: number } {
  const soaked = Math.min(Math.max(0, armor), Math.max(0, amount));
  return { armor: armor - soaked, through: amount - soaked };
}

/** Where the store's customers stand: along the front of its display cases, and the store room's floor (for bans). */
export interface GunStoreCounter {
  /** The customer line in front of the cases, end to end. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** The ground-floor shop room. */
  room: { x0: number; x1: number; z0: number; z1: number };
}

/** Within this of the customer line (on foot, on the shop floor) the counter serves you. */
export const GUN_COUNTER_REACH = 1.6;
/** How far in front of the cases' faces the customer line runs. */
const FRONT = 0.55;

/** The store's counter in `layout`, or null when the layout has no gun store. Builds the walk-in plan: call once per world. */
export function gunStoreCounter(layout: BlockLayout): GunStoreCounter | null {
  const b = layout.buildings.find((q) => q.id === GUN_STORE_BUILDING);
  if (!b || !b.destructible) return null;
  const plan = walkInPlan(b, layout);
  const cases = plan.furniture.filter((f) => f.storey === 0 && f.kind === 'display-case');
  const room = plan.rooms.find((r) => r.storey === 0);
  if (!cases.length || !room) return null;
  const yaw = cases[0]!.yaw;
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  // The cases' fronts face the customers (local +z); they stand in a row along the cases' local x.
  const ax = Math.cos(yaw);
  const az = -Math.sin(yaw);
  const front = cases.map((f) => ({ x: f.x + s * (f.d / 2 + FRONT), z: f.z + c * (f.d / 2 + FRONT), half: f.w / 2 }));
  const along = front.map((p) => p.x * ax + p.z * az);
  const lo = along.indexOf(Math.min(...along));
  const hi = along.indexOf(Math.max(...along));
  const a = front[lo]!;
  const z = front[hi]!;
  return { x0: a.x - ax * a.half, z0: a.z - az * a.half, x1: z.x + ax * z.half, z1: z.z + az * z.half, room: { x0: room.x0, x1: room.x1, z0: room.z0, z1: room.z1 } };
}

/** Distance from (x, z) to the counter's customer line. */
export function counterDistance(counter: GunStoreCounter, x: number, z: number): number {
  const dx = counter.x1 - counter.x0;
  const dz = counter.z1 - counter.z0;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - counter.x0) * dx + (z - counter.z0) * dz) / len2));
  return Math.hypot(x - (counter.x0 + dx * t), z - (counter.z0 + dz * t));
}

/** Whether a player at (x, y, z) is at the counter: near the customer line, on the shop floor (not upstairs). */
export function atCounter(counter: GunStoreCounter | null, x: number, y: number, z: number): boolean {
  return !!counter && Math.abs(y) < 1.5 && counterDistance(counter, x, z) <= GUN_COUNTER_REACH;
}

/** Whether (x, y, z) is inside the store's ground-floor room. */
export function inGunStore(counter: GunStoreCounter | null, x: number, y: number, z: number): boolean {
  if (!counter) return false;
  const r = counter.room;
  return Math.abs(y) < 2.5 && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
}
