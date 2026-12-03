import { Weapon, weaponBit, WEAPONS } from '@game/shared';
import type { WeaponIcon } from './weapon-icons';

/**
 * The holster selector's rules (holster-ui.ts draws it). Everything you carry is worn somewhere on the body: long guns
 * on the back, heavy weapons on the shoulder, sidearms on the hip, throwables and charges on the chest rig, the remotes
 * on the wrist, melee in the hands, and gear in the pack. Holding Tab (or the weapon chip on a phone) shows each
 * holster with a line to where it's worn; a flick of the mouse toward a holster picks it, another flick the same way
 * takes the next thing in it, and letting go draws it. Pure, for tests.
 */

export type HolsterId = 'back' | 'pack' | 'shoulder' | 'hip' | 'hands' | 'wrist' | 'chest';

/** Something in a holster: a weapon (its WEAPONS index) or the jetpack, which goes on and off instead of into the hands. */
export type HolsterItem = { kind: 'weapon'; weapon: number; icon: WeaponIcon; name: string } | { kind: 'jetpack'; icon: WeaponIcon; name: string };

export interface Holster {
  id: HolsterId;
  name: string;
  /** The way to flick (screen space, x right, y down), and the arrow that says so. */
  dir: { x: number; y: number };
  arrow: string;
  items: readonly HolsterItem[];
}

const w = (weapon: number, icon: WeaponIcon, name: string): HolsterItem => ({ kind: 'weapon', weapon, icon, name });

/** The seven holsters, clockwise from the back (up and left). Straight down is left empty, so a lazy flick picks nothing. */
export const HOLSTERS: readonly Holster[] = [
  { id: 'back', name: 'Back', dir: { x: -1, y: -1 }, arrow: '↖', items: [w(Weapon.Carbine, 'carbine', 'Carbine'), w(Weapon.Shotgun, 'shotgun', 'Shotgun'), w(Weapon.Rifle, 'sniper', 'Sniper'), w(Weapon.Lmg, 'lmg', 'LMG')] },
  { id: 'pack', name: 'Pack', dir: { x: 0, y: -1 }, arrow: '↑', items: [{ kind: 'jetpack', icon: 'jetpack', name: 'Jetpack' }] },
  { id: 'shoulder', name: 'Shoulder', dir: { x: 1, y: -1 }, arrow: '↗', items: [w(Weapon.Launcher, 'rpg', 'RPG'), w(Weapon.Stinger, 'stinger', 'Stinger'), w(Weapon.Flamethrower, 'flamethrower', 'Flamethrower'), w(Weapon.Mortar, 'mortar', 'Mortar')] },
  { id: 'hip', name: 'Hip', dir: { x: 1, y: 0 }, arrow: '→', items: [w(Weapon.Sidearm, 'sidearm', 'Sidearm'), w(Weapon.Smg, 'smg', 'SMG')] },
  { id: 'hands', name: 'Hands', dir: { x: 1, y: 1 }, arrow: '↘', items: [w(Weapon.Fists, 'fists', 'Fists'), w(Weapon.Bat, 'bat', 'Bat'), w(Weapon.Sword, 'sword', 'Sword')] },
  { id: 'wrist', name: 'Wrist', dir: { x: -1, y: 1 }, arrow: '↙', items: [w(Weapon.CameraDrone, 'cameraDrone', 'Camera drone'), w(Weapon.BombDrone, 'bombDrone', 'Bomb drone'), w(Weapon.RobotDog, 'robotDog', 'Robot dog')] },
  { id: 'chest', name: 'Chest rig', dir: { x: -1, y: 0 }, arrow: '←', items: [w(Weapon.Grenade, 'grenade', 'Grenade'), w(Weapon.Molotov, 'molotov', 'Molotov'), w(Weapon.C4, 'c4', 'C4'), w(Weapon.Mine, 'mine', 'Mine')] },
];

/** The holster a weapon is worn in (every weapon has one). */
export function holsterOf(weapon: number): HolsterId | null {
  return HOLSTERS.find((h) => h.items.some((i) => i.kind === 'weapon' && i.weapon === weapon))?.id ?? null;
}

/**
 * What can be picked where you are. On foot (`body`) everything; at the wheel, on a boat or as a passenger (`compact`)
 * only what works out of a window: the sidearm, a grenade or a Molotov (shared drive-by.ts). `off` where the number keys
 * mean something else or the hands are busy (flying, a drone, a wingsuit, a tank's guns).
 */
export type HolsterMode = 'body' | 'compact' | 'off';

/** Weapons usable from a seat (shared drive-by.ts DRIVE_BY_WEAPONS). */
const SEATED: readonly number[] = [Weapon.Sidearm, Weapon.Grenade, Weapon.Molotov];

/** The items in a holster you can pick now: weapons you carry (and, seated, can use), and the jetpack if you own it on foot. */
export function available(h: Holster, owned: number, mode: HolsterMode, hasJetpack: boolean): HolsterItem[] {
  if (mode === 'off') return [];
  return h.items.filter((i) => (i.kind === 'jetpack' ? hasJetpack && mode === 'body' : (owned & weaponBit(i.weapon)) !== 0 && (mode === 'body' || SEATED.includes(i.weapon))));
}

/** The holster a flick in this direction points at (45 degree sectors), or null straight down. */
export function holsterAt(x: number, y: number): Holster | null {
  if (x === 0 && y === 0) return null;
  const a = Math.atan2(y, x);
  let best: Holster | null = null;
  let bestGap = Math.PI / 8 + 1e-6;
  for (const h of HOLSTERS) {
    const gap = Math.abs(Math.atan2(Math.sin(a - Math.atan2(h.dir.y, h.dir.x)), Math.cos(a - Math.atan2(h.dir.y, h.dir.x))));
    if (gap < bestGap) {
      bestGap = gap;
      best = h;
    }
  }
  return best;
}

/** Mouse travel (px) past which a movement counts as a flick, and back inside which the next flick is armed. */
export const FLICK_OUT = 55;
export const FLICK_IN = 22;
/** The virtual stick's reach (px) and how fast it springs back to the centre when the mouse rests (1/s). */
export const FLICK_REACH = 90;
export const FLICK_RELAX = 6;

/**
 * Turns mouse movement into holster picks. The movement drives a sprung virtual stick: pushing it past FLICK_OUT toward a
 * holster picks that holster; letting it come back to the centre (it springs back by itself) and pushing the same way
 * again steps to the next thing in it. A flick toward an empty holster still picks it (the card says it's empty).
 */
export class FlickPicker {
  x = 0;
  y = 0;
  /** The holster picked, and how many times it was flicked (the step into its list). */
  holster: HolsterId | null = null;
  step = 0;
  private armed = true;

  reset(): void {
    this.x = this.y = 0;
    this.holster = null;
    this.step = 0;
    this.armed = true;
  }

  move(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
    const len = Math.hypot(this.x, this.y);
    if (len > FLICK_REACH) {
      this.x *= FLICK_REACH / len;
      this.y *= FLICK_REACH / len;
    }
    if (this.armed && Math.hypot(this.x, this.y) > FLICK_OUT) {
      const h = holsterAt(this.x, this.y);
      if (!h) return;
      this.armed = false;
      this.pick(h.id);
    }
  }

  /** Picks a holster directly (a tap or drag on a phone, or a flick): the same one again steps to its next item. */
  pick(id: HolsterId): void {
    if (this.holster === id) this.step++;
    else {
      this.holster = id;
      this.step = 0;
    }
  }

  /** Springs back toward the centre over `dt` s; back inside FLICK_IN the next flick is armed. */
  relax(dt: number): void {
    const k = Math.exp(-FLICK_RELAX * dt);
    this.x *= k;
    this.y *= k;
    if (Math.hypot(this.x, this.y) < FLICK_IN) this.armed = true;
  }
}

/**
 * The item a pick lands on: the first flick into a holster takes the first thing in it that isn't already in hand (or the
 * one in hand if it's the only one), each further flick the next, round and round. Null for an empty holster.
 */
export function pickedItem(items: readonly HolsterItem[], step: number, inHand: number): HolsterItem | null {
  if (items.length === 0) return null;
  const held = items.findIndex((i) => i.kind === 'weapon' && i.weapon === inHand);
  const start = held >= 0 && items.length > 1 ? (held + 1) % items.length : 0;
  return items[(start + step) % items.length]!;
}

/** A weapon's rounds as a card shows them: in the magazine, and the spare rounds where reloads are finite (zombies). */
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

/** The card's line for a lit weapon's rounds: "6 / 8" (in the magazine over its size), or over the spares, or out. */
export function ammoDetail(weapon: number, ammo: CardAmmo | undefined): string | null {
  const def = WEAPONS[weapon];
  if (!def || !ammo || def.kind === 'melee' || def.kind === 'drone') return null;
  if (ammo.reserve !== undefined && ammo.rounds + ammo.reserve === 0) return 'NO AMMO';
  if (def.kind === 'flame') return `${Math.round((ammo.rounds / def.magazine) * 100)}% FUEL`;
  return ammo.reserve === undefined ? `${ammo.rounds} / ${def.magazine}` : `${ammo.rounds} / ${ammo.reserve} SPARE`;
}
