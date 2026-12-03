import { WEAPONS } from '@game/shared';

/**
 * What a gun sounds like when it is handled, not fired: reloads, the dry click, the draw, the casings that fall, and
 * where a round lands. Pure tables and trackers, so the rules are tested without audio. GameAudio plays them.
 *
 * Adding a weapon: give it an entry in WEAPON_HANDLING below (the sniper, grenades, mortar and the rest). A weapon with
 * no entry falls back to the sounds of its kind (`handlingFor`), so a new gun is never silent.
 */

/** What a round, a casing or a shard lands on. */
export type Surface = 'concrete' | 'dirt' | 'wood' | 'metal' | 'water' | 'flesh' | 'glass';

/** What the ground is made of, for a casing: paving rings, grass and sand are soft, a timber deck knocks. */
export type Ground = 'concrete' | 'dirt' | 'wood' | 'metal' | 'water';

/** Looks up the ground at a point (the client wires this to the layout: beach, lawn, timber pier, sea). */
export type GroundProbe = (x: number, y: number, z: number) => Ground;

export interface WeaponHandling {
  /** Sound name played as the reload starts, `null` for none. Takes are `<name>-1..n`. */
  reload: string | null;
  /** The click of an empty chamber when the trigger is pulled with no round to fire. */
  dry: string | null;
  /** The gun comes out: leather, metal and the charging handle. Level and pitch (a long gun is heavier). */
  draw: { level: number; rate: number } | null;
  /** Casing ejected at the shot ('shot'), when the action is worked ('rack': seconds after the shot) or never. */
  casing: 'shot' | { rack: number } | null;
}

const SIDEARM: WeaponHandling = { reload: 'reload-sidearm', dry: 'dry-sidearm', draw: { level: 0.7, rate: 1.1 }, casing: 'shot' };
const CARBINE: WeaponHandling = { reload: 'reload-carbine', dry: 'dry-carbine', draw: { level: 0.8, rate: 0.95 }, casing: 'shot' };
const SHOTGUN: WeaponHandling = { reload: 'reload-shotgun', dry: 'dry-shotgun', draw: { level: 0.85, rate: 0.85 }, casing: { rack: 0.62 } };
/** The bolt-action sniper: its brass comes out as the bolt is drawn back (SNIPER_BOLT.back in weapons.ts, 0.68 s). */
const RIFLE: WeaponHandling = { reload: 'reload-rifle', dry: 'dry-rifle', draw: { level: 0.85, rate: 0.85 }, casing: { rack: 0.68 } };
const MELEE: WeaponHandling = { reload: null, dry: null, draw: { level: 0.45, rate: 1 }, casing: null };
/** Launchers and the flamethrower: no brass, a heavy draw, the carbine's bolt noise stands in for loading. */
const HEAVY: WeaponHandling = { reload: 'reload-rifle', dry: 'dry-rifle', draw: { level: 0.9, rate: 0.75 }, casing: null };

/** By weapon name (WEAPONS[i].name). New weapons add a line here. */
export const WEAPON_HANDLING: Readonly<Record<string, WeaponHandling>> = {
  carbine: CARBINE,
  sidearm: SIDEARM,
  sniper: RIFLE,
  shotgun: SHOTGUN,
  smg: { ...CARBINE, draw: { level: 0.75, rate: 1.05 } },
  lmg: { ...CARBINE, draw: { level: 0.9, rate: 0.8 } },
  rpg: HEAVY,
  stinger: HEAVY,
  flamethrower: { ...HEAVY, reload: null, dry: null },
  bat: MELEE,
  sword: MELEE,
  fists: { ...MELEE, draw: null },
};

/** A weapon's handling by name, or the default of its kind (a gun with no entry sounds like the carbine). */
export function handlingFor(weapon: number | string): WeaponHandling {
  const def = typeof weapon === 'number' ? WEAPONS[weapon] : WEAPONS.find((w) => w.name === weapon);
  const name = def?.name ?? (typeof weapon === 'string' ? weapon : '');
  const known = WEAPON_HANDLING[name];
  if (known) return known;
  if (!def) return CARBINE;
  if (def.kind === 'melee') return MELEE;
  if (def.kind === 'launcher' || def.kind === 'flame') return HEAVY;
  return def.pellets ? SHOTGUN : CARBINE;
}

/** The sound name for a round landing on that surface (plus 'bullet-flesh' etc. are the existing recordings). */
export function impactSound(surface: Surface): string {
  switch (surface) {
    case 'concrete': return 'bullet-concrete';
    case 'dirt': return 'bullet-dirt';
    case 'wood': return 'bullet-wood';
    case 'metal': return 'bullet-metal';
    case 'water': return 'water-pop';
    case 'flesh': return 'bullet-body';
    case 'glass': return 'bullet-glass';
  }
}

/** Level of a landing round: soft things (flesh, water) are quiet next to masonry. */
export function impactLevel(surface: Surface): number {
  return surface === 'water' ? 0.7 : surface === 'wood' ? 1.1 : surface === 'flesh' ? 1 : 1.1;
}

/** The casing sound for a ground, and how hard it lands (a soft ground or the sea is quiet). */
export function casingSound(ground: Ground): { name: string; level: number; rate: number } {
  switch (ground) {
    case 'concrete': return { name: 'casing-hard', level: 1, rate: 1 };
    case 'metal': return { name: 'casing-metal', level: 1, rate: 1 };
    case 'wood': return { name: 'casing-wood', level: 1, rate: 1 };
    case 'dirt': return { name: 'casing-soft', level: 0.9, rate: 1 };
    case 'water': return { name: 'water-pop', level: 0.22, rate: 2.2 };
  }
}

/** Hard surfaces throw a round back now and then. */
export function rings(surface: Surface): boolean {
  return surface === 'concrete' || surface === 'metal';
}

export interface HandlingEvent {
  kind: 'reload' | 'draw';
  id: number;
  weapon: number;
}

interface Seen {
  weapon: number;
  reloading: boolean;
}

/** Watches each player's snapshot for a reload starting and a new weapon coming out. The first look at a player says nothing. */
export class HandlingTracker {
  private seen = new Map<number, Seen>();

  update(players: readonly { id: number; weapon: number; reloading: boolean; health?: number }[]): HandlingEvent[] {
    const out: HandlingEvent[] = [];
    const live = new Set<number>();
    for (const p of players) {
      live.add(p.id);
      const before = this.seen.get(p.id);
      if (before && (p.health === undefined || p.health > 0)) {
        if (p.weapon !== before.weapon) out.push({ kind: 'draw', id: p.id, weapon: p.weapon });
        else if (p.reloading && !before.reloading) out.push({ kind: 'reload', id: p.id, weapon: p.weapon });
      }
      this.seen.set(p.id, { weapon: p.weapon, reloading: p.reloading });
    }
    for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
    return out;
  }

  reset(): void {
    this.seen.clear();
  }
}

/** Whether a shot event reached something, or just ran out to the end of its range in the air. */
export function shotLanded(from: readonly [number, number, number], to: readonly [number, number, number], range: number): boolean {
  return Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < range - 0.75;
}

/** What a round landed on: a person, a car, or the ground there. */
export function shotSurface(shot: { target: number; seated?: boolean; car?: number; to: readonly [number, number, number] }, ground: GroundProbe): Surface {
  if (shot.target || shot.seated) return 'flesh';
  if (shot.car !== undefined) return 'metal';
  return ground(shot.to[0], shot.to[1], shot.to[2]);
}
