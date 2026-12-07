import { EYEWEAR, HATS } from '@game/shared';
import type { Dye } from './outfit-dye';
import { tonesOf } from './outfit-dye';

/**
 * What a passer-by wears over their scanned body: the street cast is two dozen Rocketbox avatars, so without this every
 * fifth person on a busy block is someone's twin. Each person gets their own garment and hair colours (from muted,
 * real-world palettes, never the editor's loud dyes), and maybe sunglasses, a hat, a watch or a chain, picked from their
 * id so every client dresses them alike. Cosmetic only: nothing here touches the simulation.
 */
export interface PedStyle {
  dye: Dye;
  /** 0 or 1 + an index into HATS / EYEWEAR, and a bit mask over EXTRAS (the player look's fields). */
  hat: number;
  eyes: number;
  extras: number;
}

/** Where the person is when first drawn: under a roof (no sunglasses or hats), on the beach front, or on the street. */
export type PedSetting = 'indoors' | 'beach' | 'street';

/**
 * Someone at work: bank tellers, the manager and shop clerks are `staff` (office or work clothes: a suit on a suited
 * scan, else a plain shirt over dark trousers, never a hat or sunglasses).
 */
export type PedRole = 'staff';

/** Work clothes for a staff member on a casual scan: main and second garment, by outfit (sRGB). */
export const STAFF_OUTFITS: readonly { first: string; second: string }[] = [
  { first: '#f2f0ea', second: '#23262c' }, // white shirt, charcoal trousers
  { first: '#c9d6e8', second: '#2c3a52' }, // pale blue shirt, navy trousers
  { first: '#1d2433', second: '#3b3a36' }, // navy polo, dark khaki
  { first: '#2b2b2d', second: '#1c1c1e' }, // black, black
];


/** Everyday clothes: whites, greys, denim, navy, earth tones and a few washed-out colours (sRGB). */
export const CASUAL_COLOURS: readonly string[] = [
  '#e9e6df', '#d8d2c4', '#8a8c8f', '#3a3b3e', '#1c1c1e', '#1f2a44', '#3d5a80', '#8fb3d9', '#55603a', '#a89a74',
  '#b08d68', '#6a2430', '#9a3d2e', '#2f6f6d', '#2e4a35', '#c97c66', '#c49a3a', '#c99a9a', '#8e86ad',
];
/** Light holiday colours worn on the beach front (sRGB). */
export const BEACH_COLOURS: readonly string[] = ['#f1efe8', '#e2d6bd', '#9cc3dd', '#5f8fb8', '#e0a184', '#d9c27a', '#8fb59a', '#c9a2b4', '#2f6f6d', '#1f2a44'];
/** Suits and office wear (sRGB). */
export const SUIT_COLOURS: readonly string[] = ['#1f2a44', '#2b2d31', '#3a3b3e', '#5c5f63', '#1c1c1e', '#6d5a46', '#4a3b30', '#2c3a52'];
/** Natural hair shades (sRGB): black to light brown, auburn, dark blonde and grey. */
export const HAIR_SHADES: readonly string[] = ['#141110', '#24180f', '#3a281b', '#56391f', '#6e4a2c', '#7a3a22', '#9c7a52', '#8a8580'];

/** The suited bodies of the street cast: they keep to office colours. */
const SUITED = new Set(['characters/civilian-3', 'characters/civilian-9', 'characters/civilian-14', 'characters/civilian-17', 'characters/civilian-39', 'characters/civilian-27', 'characters/civilian-30']);

/** Bodies whose scan already covers the head (a hood or cloak): they never get a hat or a swapped head over it. */
export const HEAD_COVERED: ReadonlySet<string> = new Set(['characters/civilian-36']);

const hatIndex = (kind: string): number => HATS.findIndex((h) => h.kind === kind) + 1;
const eyesIndex = (kind: string): number => EYEWEAR.findIndex((e) => e.kind === kind) + 1;

/** A repeatable 0..1 for person `id` and roll `salt` (integer hash; no Math.random, so every client agrees). */
export function roll(id: number, salt: number): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))]!;

/** Dyed outfits each body can wear per setting (0, the scanned colours, comes on top). */
export const OUTFITS = 6;

/** A number for a model id, to seed its outfits. */
const seed = (model: string): number => {
  let h = 7;
  for (let i = 0; i < model.length; i++) h = (Math.imul(h, 31) + model.charCodeAt(i)) | 0;
  return h;
};

/** Outfit `n` (0: as scanned, else 1..OUTFITS) of `model` in `palette`: its main and second garment colours. */
function outfitOf(model: string, palette: readonly string[], n: number): { dye: { first: string | null; second: string | null } } {
  if (n <= 0) return { dye: { first: null, second: null } };
  const s = seed(model);
  const suit = palette === SUIT_COLOURS;
  const first = roll(s, n * 7) < (suit ? 0.85 : 0.9) ? pick(palette, roll(s, n * 7 + 1)) : null;
  const second = !suit && roll(s, n * 7 + 2) < 0.55 ? pick(palette, roll(s, n * 7 + 3)) : null;
  return { dye: { first: first ?? (second ? null : pick(palette, roll(s, n * 7 + 4))), second } };
}

/** The style of street-cast person `id` wearing `model`, first drawn in `setting`. */
export function pedStyle(id: number, model: string, female: boolean, setting: PedSetting, role: PedRole | null = null): PedStyle {
  const suited = SUITED.has(model);
  if (role === 'staff') return workStyle(id, model, suited);
  const outside = setting !== 'indoors';
  const palette = suited ? SUIT_COLOURS : setting === 'beach' ? BEACH_COLOURS : CASUAL_COLOURS;
  // Colours come in a few outfits per body and setting, not one per person: each outfit is a set of dyed materials
  // (and a shader node build), so a long session holds a bounded number of them however many people walk past.
  // About three in ten keep the colours they were scanned in.
  const outfit = roll(id, 1) < 0.3 ? 0 : 1 + Math.floor(roll(id, 2) * OUTFITS);
  const { dye } = outfitOf(model, palette, outfit);
  const hasHair = !!tonesOf(model)?.hair;
  const hair = hasHair && outfit > 0 && roll(seed(model), outfit * 7 + 5) < 0.3 ? pick(HAIR_SHADES, roll(seed(model), outfit * 7 + 6)) : null;
  const { first, second } = dye;
  let hat = 0;
  if (outside && !suited && !HEAD_COVERED.has(model)) {
    const r = roll(id, 7);
    const chance = setting === 'beach' ? 0.3 : 0.16;
    if (r < chance) {
      const kinds = female ? ['fedora-straw', 'cap-white', 'bucket-khaki', 'fedora-straw'] : setting === 'beach' ? ['fedora-straw', 'bucket-khaki', 'cap-white', 'cap-navy'] : ['cap-black', 'cap-navy', 'cap-white', 'cap-red', 'fedora-straw', 'bucket-khaki'];
      hat = hatIndex(pick(kinds, roll(id, 8)));
    }
  }
  let eyes = 0;
  const e = roll(id, 9);
  if (outside && e < (setting === 'beach' ? 0.5 : 0.32)) eyes = eyesIndex(roll(id, 10) < 0.6 ? 'shades' : 'aviators');
  else if (e > 0.9) eyes = eyesIndex(roll(id, 10) < 0.5 ? 'round' : 'tortoise');
  let extras = 0;
  if (roll(id, 11) < (suited ? 0.7 : 0.35)) extras |= 2; // watch
  if (!female && !suited && roll(id, 12) < 0.08) extras |= 1; // gold chain
  return { dye: { first, second, hair, hat: hat ? 'hat' : null }, hat, eyes, extras };
}

/** What someone at work wears (see PedRole): a few outfits per role, so the dyed materials stay bounded too. */
function workStyle(id: number, model: string, suited: boolean): PedStyle {
  let extras = roll(id, 11) < 0.6 ? 2 : 0; // watch
  const outfit = Math.floor(roll(id, 2) * STAFF_OUTFITS.length);
  const dye = suited ? outfitOf(model, SUIT_COLOURS, 1 + outfit).dye : STAFF_OUTFITS[outfit]!;
  if (suited) extras |= 2;
  const eyes = roll(id, 9) < 0.15 ? eyesIndex(roll(id, 10) < 0.5 ? 'round' : 'tortoise') : 0;
  return { dye: { first: dye.first, second: dye.second, hair: null, hat: null }, hat: 0, eyes, extras };
}
