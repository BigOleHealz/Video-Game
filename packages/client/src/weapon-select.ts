import { Weapon, weaponBit, WEAPONS } from '@game/shared';
import type { WeaponIcon } from './weapon-icons';

/**
 * The weapon selector's rules (weapon-select-ui.ts draws it). Laid out like a tactical shooter's buy menu, but it only
 * ever selects what you carry: numbered columns by weapon type, numbered weapons in each. Hold Tab (or tap the weapon
 * chip on a phone): a number picks a column, another number a weapon in it, or mouse flicks step the highlight round
 * the grid; letting go draws. With the menu closed a number jumps to its column, and the same number again cycles
 * through what you carry there. Weapons you don't carry stay in place, dimmed, so the grid looks the same every time.
 * Pure, for tests.
 */

export type CategoryId = 'pistols' | 'smgs' | 'rifles' | 'heavy' | 'melee' | 'throwables' | 'gear';

/** Something in the grid: a weapon (its WEAPONS index) or the jetpack, which goes on and off instead of into the hands. */
export type SelectItem = { kind: 'weapon'; weapon: number; icon: WeaponIcon; name: string } | { kind: 'jetpack'; icon: WeaponIcon; name: string };

export interface Category {
  id: CategoryId;
  name: string;
  /** A shorter heading for a phone's narrow columns. */
  short?: string;
  items: readonly SelectItem[];
}

const w = (weapon: number, icon: WeaponIcon, name: string): SelectItem => ({ kind: 'weapon', weapon, icon, name });

/**
 * The columns, in number-key order (1 to 7). Every weapon is in exactly one (a test checks): a new weapon goes in the
 * column of its type, at the end so the numbers players learned don't move.
 */
export const CATEGORIES: readonly Category[] = [
  { id: 'pistols', name: 'Pistols', items: [w(Weapon.Sidearm, 'sidearm', 'Sidearm')] },
  { id: 'smgs', name: 'SMGs', items: [w(Weapon.Smg, 'smg', 'SMG')] },
  { id: 'rifles', name: 'Rifles', items: [w(Weapon.Carbine, 'carbine', 'Carbine'), w(Weapon.Rifle, 'sniper', 'Sniper')] },
  {
    id: 'heavy',
    name: 'Heavy',
    items: [w(Weapon.Shotgun, 'shotgun', 'Shotgun'), w(Weapon.Lmg, 'lmg', 'LMG'), w(Weapon.Launcher, 'rpg', 'RPG'), w(Weapon.Stinger, 'stinger', 'Stinger'), w(Weapon.Flamethrower, 'flamethrower', 'Flamethrower'), w(Weapon.Mortar, 'mortar', 'Mortar')],
  },
  { id: 'melee', name: 'Melee', items: [w(Weapon.Fists, 'fists', 'Fists'), w(Weapon.Bat, 'bat', 'Bat'), w(Weapon.Sword, 'sword', 'Sword')] },
  { id: 'throwables', name: 'Throwables', short: 'Throw', items: [w(Weapon.Grenade, 'grenade', 'Grenade'), w(Weapon.Molotov, 'molotov', 'Molotov'), w(Weapon.C4, 'c4', 'C4'), w(Weapon.Mine, 'mine', 'Mine')] },
  { id: 'gear', name: 'Gear', items: [{ kind: 'jetpack', icon: 'jetpack', name: 'Jetpack' }, w(Weapon.CameraDrone, 'cameraDrone', 'Camera drone'), w(Weapon.BombDrone, 'bombDrone', 'Bomb drone'), w(Weapon.RobotDog, 'robotDog', 'Robot dog')] },
];

/** The column a weapon is in (index into CATEGORIES), or -1. */
export function categoryOf(weapon: number): number {
  return CATEGORIES.findIndex((c) => c.items.some((i) => i.kind === 'weapon' && i.weapon === weapon));
}

/** A weapon's grid entry (for its icon and name), if it has one. */
export function itemOf(weapon: number): SelectItem | undefined {
  return CATEGORIES[categoryOf(weapon)]?.items.find((i) => i.kind === 'weapon' && i.weapon === weapon);
}

/**
 * What can be picked where you are. On foot (`body`) everything; at the wheel, on a boat or as a passenger (`compact`)
 * only what works out of a window: the sidearm, a grenade or a Molotov (shared drive-by.ts). `off` where the number keys
 * mean something else or the hands are busy (flying, a drone, a wingsuit, a tank's guns).
 */
export type SelectMode = 'body' | 'compact' | 'off';

/** Weapons usable from a seat (shared drive-by.ts DRIVE_BY_WEAPONS). */
export const SEATED: readonly number[] = [Weapon.Sidearm, Weapon.Grenade, Weapon.Molotov];

/** What the grid shows where you are: on foot every column, in a seat only the window weapons (and their columns). */
export function shownCategories(mode: SelectMode): { index: number; items: SelectItem[] }[] {
  if (mode === 'off') return [];
  return CATEGORIES.map((c, index) => ({ index, items: mode === 'body' ? [...c.items] : c.items.filter((i) => i.kind === 'weapon' && SEATED.includes(i.weapon)) })).filter((c) => c.items.length > 0);
}

/** Whether an item can be drawn now: a weapon you carry (usable from a seat in compact), or the jetpack you own, on foot. */
export function usable(item: SelectItem, owned: number, mode: SelectMode, hasJetpack: boolean): boolean {
  if (mode === 'off') return false;
  if (item.kind === 'jetpack') return hasJetpack && mode === 'body';
  return (owned & weaponBit(item.weapon)) !== 0 && (mode === 'body' || SEATED.includes(item.weapon));
}

/**
 * A number key with the menu closed: the weapon to draw from column `n` (1-based). The first press takes the first
 * thing you carry there (or, holding something from that column, the next one), and each further press the next,
 * round and round. Null when you carry nothing there. The jetpack isn't cycled to (it has its own key).
 */
export function cycleIn(n: number, owned: number, inHand: number, mode: SelectMode): number | null {
  const c = CATEGORIES[n - 1];
  if (!c || mode === 'off') return null;
  const carried = c.items.filter((i): i is Extract<SelectItem, { kind: 'weapon' }> => i.kind === 'weapon' && usable(i, owned, mode, false)).map((i) => i.weapon);
  if (carried.length === 0) return null;
  const held = carried.indexOf(inHand);
  return carried[(held + 1) % carried.length]!;
}

/** A highlight in the grid: column (index into the shown columns) and row. */
export interface Cell {
  col: number;
  row: number;
}

/** Where the highlight starts when the menu opens: on what's in hand, else the first thing you carry, else the top left. */
export function startCell(cols: readonly { items: readonly SelectItem[] }[], inHand: number): Cell {
  for (let c = 0; c < cols.length; c++) {
    const r = cols[c]!.items.findIndex((i) => i.kind === 'weapon' && i.weapon === inHand);
    if (r >= 0) return { col: c, row: r };
  }
  return { col: 0, row: 0 };
}

/** Moves the highlight one step (dx columns or dy rows), wrapping round; a row past a short column's end lands on its last. */
export function stepCell(cols: readonly { items: readonly SelectItem[] }[], at: Cell, dx: number, dy: number): Cell {
  if (cols.length === 0) return at;
  const col = (((at.col + dx) % cols.length) + cols.length) % cols.length;
  const n = cols[col]!.items.length;
  if (dx !== 0) return { col, row: Math.min(at.row, n - 1) };
  return { col, row: (((at.row + dy) % n) + n) % n };
}

/** Mouse travel (px) past which a movement counts as a flick, and back inside which the next flick is armed. */
export const FLICK_OUT = 55;
export const FLICK_IN = 22;
/** The virtual stick's reach (px) and how fast it springs back to the centre when the mouse rests (1/s). */
export const FLICK_REACH = 90;
export const FLICK_RELAX = 6;

/**
 * Turns mouse movement into grid steps. The movement drives a sprung virtual stick: pushing it past FLICK_OUT steps the
 * highlight one cell that way (left, right, up or down, whichever the push mostly was); letting it come back to the
 * centre (it springs back by itself) arms the next step. `move` returns the step, if this movement made one.
 */
export class FlickStick {
  x = 0;
  y = 0;
  private armed = true;

  reset(): void {
    this.x = this.y = 0;
    this.armed = true;
  }

  move(dx: number, dy: number): { dx: number; dy: number } | null {
    this.x += dx;
    this.y += dy;
    const len = Math.hypot(this.x, this.y);
    if (len > FLICK_REACH) {
      this.x *= FLICK_REACH / len;
      this.y *= FLICK_REACH / len;
    }
    if (!this.armed || Math.hypot(this.x, this.y) <= FLICK_OUT) return null;
    this.armed = false;
    return Math.abs(this.x) >= Math.abs(this.y) ? { dx: Math.sign(this.x), dy: 0 } : { dx: 0, dy: Math.sign(this.y) };
  }

  /** Springs back toward the centre over `dt` s; back inside FLICK_IN the next flick is armed. */
  relax(dt: number): void {
    const k = Math.exp(-FLICK_RELAX * dt);
    this.x *= k;
    this.y *= k;
    if (Math.hypot(this.x, this.y) < FLICK_IN) this.armed = true;
  }
}

/** A weapon's rounds as a tile shows them: in the magazine, and the spare rounds where reloads are finite (zombies). */
export interface CardAmmo {
  rounds: number;
  reserve?: number;
}

/**
 * The count on a weapon's tile: rounds in the magazine (fuel as a percentage for the flamethrower), with the spare
 * rounds after a slash where reloads are finite. Nothing for melee and drones, or when the count isn't known yet.
 */
export function ammoBadge(weapon: number, ammo: CardAmmo | undefined): string | null {
  const def = WEAPONS[weapon];
  if (!def || !ammo || def.kind === 'melee' || def.kind === 'drone') return null;
  const rounds = def.kind === 'flame' ? `${Math.round((ammo.rounds / def.magazine) * 100)}%` : String(ammo.rounds);
  return ammo.reserve === undefined ? rounds : `${rounds}/${ammo.reserve}`;
}

/** The detail line for a highlighted weapon's rounds: "6 / 8" (in the magazine over its size), or over the spares, or out. */
export function ammoDetail(weapon: number, ammo: CardAmmo | undefined): string | null {
  const def = WEAPONS[weapon];
  if (!def || !ammo || def.kind === 'melee' || def.kind === 'drone') return null;
  if (ammo.reserve !== undefined && ammo.rounds + ammo.reserve === 0) return 'NO AMMO';
  if (def.kind === 'flame') return `${Math.round((ammo.rounds / def.magazine) * 100)}% FUEL`;
  return ammo.reserve === undefined ? `${ammo.rounds} / ${def.magazine}` : `${ammo.rounds} / ${ammo.reserve} SPARE`;
}
