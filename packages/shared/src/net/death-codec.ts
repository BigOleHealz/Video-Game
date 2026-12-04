/** Wire body for the death notice (kill cam, docs/PLAN.md "Photo mode and kill cam"). codec.ts owns the header. */
export const DEATH_TYPE = 60;

/** What killed a player, for the kill cam's caption. */
export const DeathCause = { Other: 0, Player: 1, Zombie: 2, Police: 3, Fall: 4 } as const;
export type DeathCauseId = (typeof DeathCause)[keyof typeof DeathCause];
export const DEATH_CAUSES = 5;

/** `weapon` byte for "none" (a fall, a bite, a blast with no gun). */
export const NO_WEAPON = 255;

/** Longest killer name sent (characters: names are printable ASCII). */
export const DEATH_NAME_MAX = 32;

/**
 * Server → the player who just died, and no one else: an event, so it adds nothing to the snapshots and the killer's
 * name travels here as text (the client keeps no roster of other players). `killer` is the player id credited with the
 * kill, 0 for none (the caption then names the cause); `weapon` is what the killer held (Weapon index) or NO_WEAPON;
 * `name` is the killer's name ('' with no killer; the room leaves it empty and the game server fills it in).
 */
export interface DeathMessage {
  type: typeof DEATH_TYPE;
  killer: number;
  cause: DeathCauseId;
  weapon: number;
  name: string;
}

export class DeathCodecError extends Error {}

/** The name as sent: printable ASCII like every name on the wire (shared code has no TextEncoder), anything else a '?', cut to DEATH_NAME_MAX. */
const nameOf = (name: string): string => name.slice(0, DEATH_NAME_MAX).replace(/[^\x20-\x7e]/g, '?');

export const deathSize = (m: DeathMessage): number => 5 + nameOf(m.name).length;

export function writeDeath(m: DeathMessage, view: DataView, o: number): void {
  const name = nameOf(m.name);
  view.setUint16(o, m.killer);
  view.setUint8(o + 2, m.cause);
  view.setUint8(o + 3, m.weapon);
  view.setUint8(o + 4, name.length);
  for (let i = 0; i < name.length; i++) view.setUint8(o + 5 + i, name.charCodeAt(i));
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readDeath(view: DataView, o: number, need: (bytes: number) => void): DeathMessage {
  need(5);
  const killer = view.getUint16(o);
  const cause = view.getUint8(o + 2);
  if (cause >= DEATH_CAUSES) throw new DeathCodecError('bad cause');
  const length = view.getUint8(o + 4);
  if (length > DEATH_NAME_MAX) throw new DeathCodecError('name too long');
  need(5 + length);
  let name = '';
  for (let i = 0; i < length; i++) {
    const b = view.getUint8(o + 5 + i);
    if (b < 0x20 || b > 0x7e) throw new DeathCodecError('bad text');
    name += String.fromCharCode(b);
  }
  return { type: DEATH_TYPE, killer, cause: cause as DeathCauseId, weapon: view.getUint8(o + 3), name };
}
