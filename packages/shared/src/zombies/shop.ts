import { TICK_HZ } from '../constants';
import { Weapon, WEAPONS, weaponBit } from '../combat';
import type { Rng } from '../rng';

/**
 * Zombie Survival's economy (docs/PLAN.md M6b): everyone starts a game with the sidearm and a bat, earns points for
 * hurting and killing the infected, and spends them at wall buys, the armor rack, the ammo crate and the mystery
 * crate. Points are per game and per player: never saved and never cash (cash is account-keyed, `Wallet`). Pure
 * tables and functions, so the server's checks and the client's prompts agree.
 */

/** Points for each hit on one of the infected, and the bonus for the kill by how it died. */
export const ZOMBIE_HIT_POINTS = 10;
export type KillHow = 'body' | 'head' | 'melee' | 'other';
export const ZOMBIE_KILL_POINTS: Record<KillHow, number> = { body: 60, head: 100, melee: 130, other: 70 };
/** To each player still up when a wave is cleared, times the wave number (a small team bonus). */
export const ZOMBIE_WAVE_POINTS = 25;
/** Armor soaks this much of the infected's damage before health. Zombie bites only: bullets and blasts ignore it. */
export const ZOMBIE_ARMOR_MAX = 50;
/** The mystery crate's roll: the guns spin this long before the one you get settles. */
export const CRATE_ROLL_TICKS = Math.round(2.4 * TICK_HZ);
/** Within this many metres of a buy point (on foot) you can use it. */
export const SHOP_REACH = 2.4;

/** Spare magazines carried with each gun in a zombie room, full: the sidearm's start, and what a buy or refill gives. */
const RESERVE_MAGS: Partial<Record<number, number>> = {
  [Weapon.Sidearm]: 4,
  [Weapon.Carbine]: 4,
  [Weapon.Shotgun]: 6,
  [Weapon.Rifle]: 5,
  [Weapon.Flamethrower]: 2,
  [Weapon.Launcher]: 5,
  [Weapon.Smg]: 5,
  [Weapon.Lmg]: 3,
};
/** Rounds held back (beyond the magazine) for a gun when full; 0 for weapons without reserves (melee). */
export function reserveFull(weapon: number): number {
  const w = WEAPONS[weapon];
  if (!w || !w.magazine || (w.kind !== 'gun' && w.kind !== 'launcher' && w.kind !== 'flame')) return 0;
  return w.magazine * (RESERVE_MAGS[weapon] ?? 4);
}

/** Spare rounds a starting gun carries into a zombie game: one magazine (ammo is scarce; kills drop more). */
export function reserveStart(weapon: number): number {
  return Math.min(reserveFull(weapon), WEAPONS[weapon]?.magazine ?? 0);
}

export type ShopKind = 'gun' | 'armor' | 'ammo' | 'crate';

export interface ShopSpot {
  kind: ShopKind;
  /** The gun a wall buy sells. */
  weapon?: number;
  /** Points: the gun's price at a wall buy (its ammo is half), a plate of armor, a refill, a roll of the crate. */
  price: number;
  x: number;
  z: number;
  /** The way the board's front faces (yaw: 0 faces -z), to stand in front of it. */
  face: number;
}

const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const NORTH = 0;
const SOUTH = Math.PI;

/**
 * Buy points round the start plaza on Harbor Key (ZOMBIE_ZONE, the crossing of the east avenue and the middle street):
 * boards on the shop fronts west of the avenue and both sides of the middle street, and the crates on the beach side.
 * Free-standing boards a hand off the wall, so a facade blown open leaves them standing, and clear of the street palms.
 */
export const ZOMBIE_SHOP: readonly ShopSpot[] = [
  { kind: 'gun', weapon: Weapon.Sidearm, price: 500, x: 22.25, z: -233, face: EAST },
  { kind: 'gun', weapon: Weapon.Shotgun, price: 500, x: 22.25, z: -228.6, face: EAST },
  { kind: 'gun', weapon: Weapon.Smg, price: 1000, x: 22.25, z: -245, face: EAST },
  { kind: 'gun', weapon: Weapon.Carbine, price: 1500, x: 10, z: -225.75, face: SOUTH },
  { kind: 'gun', weapon: Weapon.Rifle, price: 2500, x: 10, z: -207.25, face: NORTH },
  { kind: 'armor', price: 1000, x: 18, z: -207.25, face: NORTH },
  { kind: 'gun', weapon: Weapon.Flamethrower, price: 3000, x: 22.25, z: -251, face: EAST },
  { kind: 'crate', price: 950, x: 37.2, z: -220, face: WEST },
  { kind: 'ammo', price: 500, x: 37.2, z: -226, face: WEST },
];

/** Guns the mystery crate gives, weighted toward the better ones (the RPG only comes from it). */
export const CRATE_TABLE: readonly { weapon: number; weight: number }[] = [
  { weapon: Weapon.Shotgun, weight: 2 },
  { weapon: Weapon.Carbine, weight: 3 },
  { weapon: Weapon.Rifle, weight: 3 },
  { weapon: Weapon.Flamethrower, weight: 3 },
  { weapon: Weapon.Launcher, weight: 3 },
  { weapon: Weapon.Smg, weight: 2 },
  { weapon: Weapon.Lmg, weight: 4 },
];

/** A roll of the crate: a gun from the table that the player doesn't carry, or -1 when they carry them all. */
export function crateRoll(rng: Rng, owned: number): number {
  const open = CRATE_TABLE.filter((e) => !(owned & weaponBit(e.weapon)));
  if (!open.length) return -1;
  let r = rng.next() * open.reduce((s, e) => s + e.weight, 0);
  for (const e of open) {
    r -= e.weight;
    if (r < 0) return e.weapon;
  }
  return open[open.length - 1]!.weapon;
}

/** The buy point a player at (x, z) can use, or -1. */
export function shopAt(x: number, z: number): number {
  let best = -1;
  let bd = SHOP_REACH;
  ZOMBIE_SHOP.forEach((s, i) => {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** What a buy point offers someone carrying `owned` with `inHand` drawn: a gun, its ammo, armor, a refill, or a roll. */
export interface ShopOffer {
  what: 'gun' | 'ammo' | 'armor' | 'crate';
  /** The gun bought, or whose ammo is refilled. */
  weapon: number;
  price: number;
}

export function shopOffer(spot: number, owned: number, inHand: number): ShopOffer | null {
  const s = ZOMBIE_SHOP[spot];
  if (!s) return null;
  if (s.kind === 'gun') {
    const weapon = s.weapon!;
    return owned & weaponBit(weapon) ? { what: 'ammo', weapon, price: Math.round(s.price / 2) } : { what: 'gun', weapon, price: s.price };
  }
  if (s.kind === 'ammo') return reserveFull(inHand) > 0 ? { what: 'ammo', weapon: inHand, price: s.price } : null;
  if (s.kind === 'armor') return { what: 'armor', weapon: -1, price: s.price };
  return { what: 'crate', weapon: -1, price: s.price };
}

/** The reply to a buy, shown to the buyer (index on the wire). */
export const ZOMBIE_NOTICES = ['', 'Not enough points', 'Ammo is full', 'Armor is full', 'Bought', 'Armor on', 'Ammo refilled', 'The crate is rolling', 'You have every gun in the crate'] as const;
export const ZombieNotice = { None: 0, Poor: 1, AmmoFull: 2, ArmorFull: 3, Bought: 4, Armored: 5, Refilled: 6, Rolling: 7, CrateEmpty: 8 } as const;

/** Points a late joiner starts with: half the room's median, rounded down to 50, so joining wave 6 isn't hopeless. */
export function catchUpPoints(others: readonly number[]): number {
  if (!others.length) return 0;
  const sorted = [...others].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.floor(median / 2 / 50) * 50;
}
