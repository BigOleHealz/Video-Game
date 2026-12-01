import { CLUB_POOL_SURFACE, PartyAct, PARTY_SPOTS, type PartySpot } from '@game/shared';
import type { PartyClip } from './locomotion';

/** A fixed per-person number in [0, 1) from their id, so every client picks the same for them. */
export const personal = (id: number, salt = 0): number => (Math.imul((id ^ salt) + 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296;

const DANCES: readonly PartyClip[] = ['twist', 'salsa', 'charleston'];
/** A dancer changes dance this often (s), each on their own beat. */
const DANCE_SPELL = 22;
/** Now and then a dancer throws their hands up for a spell this long (s) in every CHEER_EVERY. */
const CHEER_SPELL = 7;
const CHEER_EVERY = 5;

/**
 * The clip a partier plays for their act at world time `seconds`: dancers move between the three dances (and cheer now
 * and then), the cheerers between cheering and the twist, talkers take a drink now and then. Pure in (act, id,
 * seconds), so everyone sees the same crowd.
 */
export function partyClip(act: number, id: number, seconds: number): PartyClip | null {
  const r = personal(id);
  switch (act) {
    case PartyAct.Dance: {
      const spell = Math.floor((seconds + r * DANCE_SPELL) / DANCE_SPELL);
      if (Math.floor((seconds + r * 50) / CHEER_SPELL) % CHEER_EVERY === 0) return 'cheer';
      return DANCES[(spell + Math.floor(r * 3)) % DANCES.length]!;
    }
    case PartyAct.Cheer:
      return Math.floor((seconds + r * 16) / 8) % 2 ? 'cheer' : 'twist';
    case PartyAct.Drink:
      return 'drink';
    case PartyAct.Chat:
      return Math.floor((seconds + r * 30) / 15) % 3 === 0 ? 'drink' : 'chat';
    case PartyAct.Sit:
      return 'sit';
    default:
      return null;
  }
}

/** The party mark someone stands at (x, z) on, if any (to find a seated one's seat). */
export function partySpotAt(x: number, z: number): PartySpot | undefined {
  return PARTY_SPOTS.find((s) => Math.abs(s.x - x) < 0.05 && Math.abs(s.z - z) < 0.05);
}

/** Where a swimming partier's body is drawn from: the swim clips put the waterline at the root. */
export const SWIMMER_ROOT_Y = CLUB_POOL_SURFACE;
/** The pelvis rests this far above the seat's top. */
export const PELVIS_ON_SEAT = 0.1;
