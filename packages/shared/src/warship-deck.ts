import { DECK_CELL, DECK_COLUMNS, DECK_FLOOR, DECK_HEIGHTS, DECK_ROWS, DECK_STEP, DECK_X0, DECK_Z0 } from './destroyer-deck';
import { WATER_LEVEL } from './water';

/**
 * Walking the destroyer's deck (docs/PLAN.md, "Helipad and walking the deck"). Her deck is a height field measured off
 * the model (destroyer-deck.ts), a collider that rides with her box (physics.ts addDeck): walkers stand on it, aircraft
 * land on it, shots meet it as the ship. Under her deck her box is only the hull below the waterline (DECK_BOX_TOP).
 *
 * - Leaving a station while she lies stopped puts you on the open deck beside it (deckExit); under way it's the water,
 *   as before. Use on deck takes the station you stand by (deckStation).
 * - Getting under way puts anyone still walking her deck into a free rider's place (or the water); a helicopter resting
 *   on her deck is carried along with her (the server's Simulation.carryOnDecks).
 *
 * Positions here are in the hull frame (x to starboard, z aft, bow -Z; heights over the waterline) unless named world.
 */

/** Her box's top over the waterline once she has a deck: below every deck, so the height field is what's above it. */
export const DECK_BOX_TOP = 1.5;

/** The deck's heights over the waterline, `row * DECK_COLUMNS + column`. */
export const DECK_TOPS: Float32Array = (() => {
  // Base64 by hand: shared has neither atob nor Buffer.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const out = new Float32Array(DECK_COLUMNS * DECK_ROWS);
  let bits = 0;
  let held = 0;
  let k = 0;
  for (let c = 0; c < DECK_HEIGHTS.length && k < out.length; c++) {
    const v = alphabet.indexOf(DECK_HEIGHTS[c]!);
    if (v < 0) continue;
    bits = (bits << 6) | v;
    held += 6;
    if (held >= 8) {
      held -= 8;
      out[k++] = DECK_FLOOR + ((bits >> held) & 0xff) * DECK_STEP;
    }
  }
  return out;
})();

/** The height field's centre in the hull frame (physics addDeck's cx, cz). */
export const DECK_CENTRE = { x: DECK_X0 + ((DECK_COLUMNS - 1) * DECK_CELL) / 2, z: DECK_Z0 + ((DECK_ROWS - 1) * DECK_CELL) / 2 } as const;

/** What physics.addDeck takes for the destroyer. */
export const destroyerDeckField = (): { columns: number; rows: number; cell: number; heights: Float32Array; cx: number; cz: number; y: number } => ({
  columns: DECK_COLUMNS,
  rows: DECK_ROWS,
  cell: DECK_CELL,
  heights: DECK_TOPS,
  cx: DECK_CENTRE.x,
  cz: DECK_CENTRE.z,
  y: WATER_LEVEL,
});

const sample = (i: number, j: number): number => (i < 0 || j < 0 || i >= DECK_COLUMNS || j >= DECK_ROWS ? DECK_FLOOR : DECK_TOPS[j * DECK_COLUMNS + i]!);

/** The deck's height over the waterline at (lx, lz), as the height field's triangles have it (DECK_FLOOR off her). */
export function deckTop(lx: number, lz: number): number {
  const fx = (lx - DECK_X0) / DECK_CELL;
  const fz = (lz - DECK_Z0) / DECK_CELL;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= DECK_COLUMNS - 1 || j >= DECK_ROWS - 1) return DECK_FLOOR;
  const u = fx - i;
  const w = fz - j;
  // Bilinear: close to the field's two triangles on a flat or gently sloping deck, which is all anyone stands on.
  return (sample(i, j) * (1 - u) + sample(i + 1, j) * u) * (1 - w) + (sample(i, j + 1) * (1 - u) + sample(i + 1, j + 1) * u) * w;
}

/** Into the hull frame of a ship at (x, z) heading `yaw`. */
export function toHull(v: { x: number; z: number; yaw: number }, x: number, z: number): { x: number; z: number } {
  const dx = x - v.x;
  const dz = z - v.z;
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Out of the hull frame of a ship at (x, z) heading `yaw`. */
export function fromHull(v: { x: number; z: number; yaw: number }, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return { x: v.x + lx * c + lz * s, z: v.z - lx * s + lz * c };
}

/** Deck that counts as standing on her: over the waterline by this much (m). */
const ON_DECK_MIN = 1;
/** Feet within this of the deck under them (m) are standing on it. */
const ON_DECK_REACH = 0.7;

/** Whether feet at world (x, y, z) stand on the deck of a ship at that pose. */
export function onDeck(v: { x: number; z: number; yaw: number }, x: number, y: number, z: number): boolean {
  const l = toHull(v, x, z);
  const top = deckTop(l.x, l.z);
  return top > ON_DECK_MIN && Math.abs(y - (WATER_LEVEL + top)) < ON_DECK_REACH;
}

/** Open deck: between these heights over the waterline (the main deck, the 01 level, the flight deck; m). */
const OPEN_MIN = 2;
const OPEN_MAX = 10;
/** Level within this (m) over the 5 by 5 samples round it: room to stand, clear of a step or a deckhouse wall. */
const OPEN_FLAT = 0.3;
/** How far (samples) the search for open deck goes from a station. */
const EXIT_SEARCH = 40;

function openAt(i: number, j: number): boolean {
  const h = sample(i, j);
  if (h < OPEN_MIN || h > OPEN_MAX) return false;
  for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (Math.abs(sample(i + di, j + dj) - h) > OPEN_FLAT) return false;
  return true;
}

/**
 * The nearest open deck to (lx, lz) in the hull frame: where someone leaving a station there steps out, at the deck's
 * height (over the waterline). Searched ring by ring outward, so it's the same spot every time.
 */
export function deckExit(lx: number, lz: number): { x: number; y: number; z: number } | null {
  const ci = Math.round((lx - DECK_X0) / DECK_CELL);
  const cj = Math.round((lz - DECK_Z0) / DECK_CELL);
  for (let r = 0; r <= EXIT_SEARCH; r++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (!openAt(ci + di, cj + dj)) continue;
        const d = di * di + dj * dj;
        if (d < bestD) {
          bestD = d;
          best = [ci + di, cj + dj];
        }
      }
    }
    if (best) return { x: DECK_X0 + best[0] * DECK_CELL, y: sample(best[0], best[1]), z: DECK_Z0 + best[1] * DECK_CELL };
  }
  return null;
}

/** Use on deck takes a station whose stand point is this close (m, flat) to you. */
export const STATION_REACH = 4;

/** Whether she lies stopped (not making way or turning): her deck is where her stations' crews step out. */
export const destroyerStopped = (v: { speed: number; lateral: number; spin: number; wrecked?: boolean | undefined }): boolean => v.speed === 0 && v.lateral === 0 && v.spin === 0 && !v.wrecked;
