/**
 * A player's look (docs/PLAN.md, character customization track): eight bytes, every field an index into a table here,
 * so the server checks a look with lookups and no strings. It never rides the snapshot; it goes in the Looks event.
 */

/** One body a player can pick: a whole Rocketbox avatar (the outfit and build come with it) and its clip set. */
export interface PlayerBody {
  /** The model's manifest id. */
  model: string;
  /** Which Rocketbox clip set its skeleton plays: every female avatar shares one, every male the other. */
  sex: 'female' | 'male';
  /** What the outfit is, for the editor's tiles. */
  style: 'casual' | 'business' | 'sporty' | 'hasidic';
  /**
   * Kept in the list (its model and code stay) but not offered: the picker skips it, no one is given it, and a saved
   * look that still names it falls back to the default body. Set it back to re-enable the body.
   */
  hidden?: true;
}

/**
 * The bodies a player can pick. Police, security, staff in uniform and the named venue regulars are left out so a
 * player is never mistaken for an officer or for Marisol. The first is the default (the body every player had before).
 * Append only: a saved look is an index into this list.
 */
export const PLAYER_BODIES: readonly PlayerBody[] = [
  { model: 'characters/civilian-1', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-2', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-3', sex: 'female', style: 'business' },
  { model: 'characters/civilian-4', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-5', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-9', sex: 'male', style: 'business' },
  { model: 'characters/civilian-10', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-13', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-14', sex: 'female', style: 'business' },
  { model: 'characters/civilian-17', sex: 'male', style: 'business' },
  { model: 'characters/civilian-15', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-18', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-16', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-19', sex: 'male', style: 'sporty' },
  { model: 'characters/civilian-20', sex: 'female', style: 'sporty' },
  { model: 'characters/civilian-22', sex: 'male', style: 'sporty' },
  { model: 'characters/civilian-21', sex: 'female', style: 'sporty' },
  { model: 'characters/civilian-27', sex: 'female', style: 'business' },
  { model: 'characters/civilian-31', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-28', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-32', sex: 'male', style: 'casual' },
  { model: 'characters/civilian-29', sex: 'female', style: 'casual' },
  { model: 'characters/civilian-30', sex: 'male', style: 'business' },
  // A Hasidic man: long black coat (rekel), white shirt, full beard, peyos and tzitzit. Hats and kippot from HATS.
  // Hidden from the picker: only the owner, who has unlocked hidden bodies with OWNER_CODE, can wear him.
  { model: 'characters/civilian-33', sex: 'male', style: 'hasidic', hidden: true },
];

/** Bytes in a look on the wire and in a save. */
export const LOOK_BYTES = 8;

export interface Look {
  /** Index into PLAYER_BODIES. */
  body: number;
  /** 0 = the body's own head; later 1 + a head from another body (C5). */
  head: number;
  /** 0 = as scanned; else 1 + an index into OUTFIT_COLOURS for the outfit's main colour. */
  outfit: number;
  /** 0 = as scanned; else 1 + an index into HAIR_COLOURS. */
  hair: number;
  /** 0 = none; else 1 + an index into HATS. */
  hat: number;
  /** 0 = none; else 1 + an index into EYEWEAR. */
  eyes: number;
  /** Bit mask over EXTRAS. */
  extras: number;
  /** 0 = as scanned; else 1 + an index into OUTFIT_COLOURS for the outfit's second colour. */
  outfit2: number;
}

/** Dyes for the outfit (sRGB hex). Append only: a saved look is an index into this list. */
export const OUTFIT_COLOURS: readonly string[] = [
  '#1b1b1d', '#f2f0ea', '#7c7f84', '#1d2a4a', '#2456c8', '#79b6e8', '#13756f', '#2f7a3a',
  '#6b6b3a', '#b3262b', '#5e1a24', '#e0742a', '#e8c547', '#e889b0', '#6a3a9a', '#b89a74',
];

/** Hair colours (sRGB hex): natural shades, then a few loud ones. Append only. */
export const HAIR_COLOURS: readonly string[] = [
  '#141110', '#3b2a1e', '#6a4a30', '#7a3520', '#b0562b', '#a8885a', '#dcc28e', '#ece6d6', '#8f8f8f',
  '#e0559a', '#3a6fe0', '#2fa36b',
];

/** One accessory: what the editor calls it, and the kind of thing the client draws (its shape and material). */
export interface Accessory {
  name: string;
  kind: string;
}

/** Hats (C4). Append only: a saved look is an index into this list. */
export const HATS: readonly Accessory[] = [
  { name: 'Black cap', kind: 'cap-black' },
  { name: 'Red cap', kind: 'cap-red' },
  { name: 'Navy cap', kind: 'cap-navy' },
  { name: 'White cap', kind: 'cap-white' },
  { name: 'Black beanie', kind: 'beanie-black' },
  { name: 'Grey beanie', kind: 'beanie-grey' },
  { name: 'Khaki bucket hat', kind: 'bucket-khaki' },
  { name: 'Straw fedora', kind: 'fedora-straw' },
  { name: 'Black fedora', kind: 'fedora-black' },
  // Kippot (yarmulkes): small skullcaps worn on the crown.
  { name: 'Black kippah', kind: 'kippah-black' },
  { name: 'White kippah', kind: 'kippah-white' },
  { name: 'Navy kippah', kind: 'kippah-navy' },
  { name: 'Blue kippah', kind: 'kippah-blue' },
  { name: 'Burgundy kippah', kind: 'kippah-burgundy' },
  // Hasidic hats: the black wide-brimmed weekday hat, and the fur shtreimel of Shabbat and festivals.
  { name: 'Black wide-brim hat', kind: 'brim-black' },
  { name: 'Shtreimel', kind: 'shtreimel-brown' },
];

/** Eyewear (C4). Append only. */
export const EYEWEAR: readonly Accessory[] = [
  { name: 'Sunglasses', kind: 'shades' },
  { name: 'Aviators', kind: 'aviators' },
  { name: 'Round glasses', kind: 'round' },
  { name: 'Tortoiseshell glasses', kind: 'tortoise' },
];

/** Extras (C4), each one bit of `extras`. Append only, at most 8. */
export const EXTRAS: readonly Accessory[] = [
  { name: 'Gold chain', kind: 'chain' },
  { name: 'Watch', kind: 'watch' },
];

export const DEFAULT_LOOK: Readonly<Look> = Object.freeze({ body: 0, head: 0, outfit: 0, hair: 0, hat: 0, eyes: 0, extras: 0, outfit2: 0 });

/** How many choices each later field has today (0 extras = none). Grows as each phase lands. */
export const LOOK_CHOICES = { head: 0, outfit: OUTFIT_COLOURS.length, hair: HAIR_COLOURS.length, hat: HATS.length, eyes: EYEWEAR.length, extras: EXTRAS.length } as const;

const pick = (v: number, choices: number): number => (Number.isInteger(v) && v >= 0 && v <= choices ? v : 0);

/**
 * A valid look from anything: out-of-range fields go back to their defaults, so an old save never breaks a body.
 * A hidden body falls back to the default unless `allowHidden` (the server has unlocked this player as the owner).
 */
export function normalizeLook(look: Partial<Look> | null | undefined, allowHidden = false): Look {
  const l = look ?? {};
  const body = Number.isInteger(l.body) && l.body! >= 0 && l.body! < PLAYER_BODIES.length && (allowHidden || !PLAYER_BODIES[l.body!]!.hidden) ? l.body! : 0;
  return {
    body,
    head: pick(l.head ?? 0, LOOK_CHOICES.head),
    outfit: pick(l.outfit ?? 0, LOOK_CHOICES.outfit),
    hair: pick(l.hair ?? 0, LOOK_CHOICES.hair),
    hat: pick(l.hat ?? 0, LOOK_CHOICES.hat),
    eyes: pick(l.eyes ?? 0, LOOK_CHOICES.eyes),
    extras: Number.isInteger(l.extras) ? l.extras! & ((1 << LOOK_CHOICES.extras) - 1) : 0,
    outfit2: pick(l.outfit2 ?? 0, LOOK_CHOICES.outfit),
  };
}

export const sameLook = (a: Look, b: Look): boolean =>
  a.body === b.body && a.head === b.head && a.outfit === b.outfit && a.hair === b.hair && a.hat === b.hat && a.eyes === b.eyes && a.extras === b.extras && a.outfit2 === b.outfit2;

export function writeLook(look: Look, view: DataView, o: number): void {
  view.setUint8(o, look.body);
  view.setUint8(o + 1, look.head);
  view.setUint8(o + 2, look.outfit);
  view.setUint8(o + 3, look.hair);
  view.setUint8(o + 4, look.hat);
  view.setUint8(o + 5, look.eyes);
  view.setUint8(o + 6, look.extras);
  view.setUint8(o + 7, look.outfit2);
}

/** Read raw: the caller normalizes (the wire may come from a newer client with more choices). */
export function readLook(view: DataView, o: number): Look {
  return { body: view.getUint8(o), head: view.getUint8(o + 1), outfit: view.getUint8(o + 2), hair: view.getUint8(o + 3), hat: view.getUint8(o + 4), eyes: view.getUint8(o + 5), extras: view.getUint8(o + 6), outfit2: view.getUint8(o + 7) };
}

/** A look as 16 hex characters, for localStorage and the account save. */
export function lookToHex(look: Look): string {
  const bytes = new Uint8Array(LOOK_BYTES);
  writeLook(look, new DataView(bytes.buffer), 0);
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/** The look in `hex`, normalized, or null if it isn't 16 hex characters. */
export function lookFromHex(hex: string | null | undefined, allowHidden = false): Look | null {
  if (typeof hex !== 'string' || !/^[0-9a-f]{16}$/i.test(hex)) return null;
  const bytes = new Uint8Array(LOOK_BYTES);
  for (let i = 0; i < LOOK_BYTES; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return normalizeLook(readLook(new DataView(bytes.buffer), 0), allowHidden);
}
