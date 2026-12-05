import { createRng, type Rng } from './rng';
import { REEF_SITES, reefPieces } from './reefs';
import { treasureSpots } from './reef';
import { MAIN_DECK, TANK_TOP, WRECK_REACH, WRECK_SECTIONS, wreckFloorY, wreckTouches, type WreckSection } from './shipwreck';
import { deepSeabedY, seabedY } from './water';
import type { Land } from './world/block';

/**
 * Common octopuses (Octopus vulgaris / briareus, both on Florida's reefs) sitting out on the reefs' sand and rubble
 * and on the shipwreck's decks. Each has a few spots it uses: it sits camouflaged at one, and when a diver comes close
 * it blanches, squirts ink and jets off to another, where it settles, spreads its arms and fades back into the
 * background.
 *
 * Placement is seeded and pure, like the seabed critters; what an octopus does is cosmetic and each client works it out.
 * Every spot is a flat patch (sand, or a level stretch of deck) with room for the arms, so a spot's ground is one height.
 */

/** What the octopus blends into at a spot: reef sand and rubble, or the wreck's rusted steel. */
export const OctoGround = { Reef: 0, Steel: 1 } as const;
export type OctoGround = (typeof OctoGround)[keyof typeof OctoGround];

export interface OctoSpot {
  x: number;
  /** The ground (sand or deck) at the spot. */
  y: number;
  z: number;
  /** Which way it faces when it settles there (0 faces -Z). */
  yaw: number;
  ground: OctoGround;
}

export interface Octopus {
  site: 'wreck' | 'reef';
  /** Its spots: it starts at the first. */
  spots: OctoSpot[];
  /** Mantle length over the standard 0.16 m (arms scale with it). */
  size: number;
  seed: number;
}

/** A standard octopus: mantle length and arm length (m). Arm span is a little over twice the arm. */
export const OCTO_MANTLE = 0.16;
export const OCTO_ARM = 0.62;
/** Radius of clear, level ground an octopus needs at a spot (its arms spread on it). */
export const OCTO_CLEAR = 0.75;

const TAU = Math.PI * 2;
const rand = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);

/** Whether the deck at (x, z) is level at `top` over a disc of the octopus' spread, and nothing stands on it. */
function deckSpot(x: number, z: number, top: number): boolean {
  for (let a = 0; a < 8; a++) {
    for (const r of [0.35, OCTO_CLEAR]) {
      const px = x + Math.cos((a * TAU) / 8) * r;
      const pz = z + Math.sin((a * TAU) / 8) * r;
      if (Math.abs(wreckFloorY(px, pz, top + 0.05, 0) - top) > 0.01) return false;
      if (wreckTouches(px, top + 0.45, pz, 0.3)) return false;
    }
  }
  return true;
}

/** Every octopus in the world, in a stable order. */
export function octopuses(lands: readonly Land[]): Octopus[] {
  const out: Octopus[] = [];
  const rng = createRng(0x0c70);
  const bed = (x: number, z: number) => seabedY(lands, x, z);

  // --- On the reefs: spots on the sand between the coral heads. ---
  const pieces = reefPieces(lands, treasureSpots(lands));
  REEF_SITES.forEach((reef, index) => {
    // Not the keys' shallow snorkel reef: leaving it out keeps every other site's seeded draws where they were.
    if (reef.style !== 'reef' || reef.snorkel) return;
    const here = pieces.filter((p) => p.site === index);
    const clear = (x: number, z: number) => here.every((p) => Math.hypot(p.x - x, p.z - z) > OCTO_CLEAR + p.scale * 0.6);
    const n = reef.radius >= 20 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const spots: OctoSpot[] = [];
      for (let i = 0; i < 600 && spots.length < 3; i++) {
        const a = rng.next() * TAU;
        const r = rand(rng, 0.2, 0.95) * reef.radius;
        const x = reef.x + Math.cos(a) * r;
        const z = reef.z + Math.sin(a) * r;
        if (!clear(x, z)) continue;
        // Spots a short jet apart (5-11 m), and apart from the other octopuses'.
        if (spots.length && (Math.hypot(spots[0]!.x - x, spots[0]!.z - z) < 5 || Math.hypot(spots[0]!.x - x, spots[0]!.z - z) > 11)) continue;
        if (out.some((o) => o.spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4))) continue;
        // The sand must be near level under the spread arms.
        const y = bed(x, z);
        if ([0, 1, 2, 3].some((q) => Math.abs(bed(x + Math.cos(q * 1.57) * OCTO_CLEAR, z + Math.sin(q * 1.57) * OCTO_CLEAR) - y) > 0.12)) continue;
        spots.push({ x, y, z, yaw: rng.next() * TAU, ground: OctoGround.Reef });
      }
      if (spots.length >= 2) out.push({ site: 'reef', spots, size: rand(rng, 0.85, 1.2), seed: rng.next() });
    }
  });

  // --- On the wreck: level stretches of deck and the tank top, and the sand round the hull. ---
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const lowest = Math.min(bow.y, stern.y);
  for (let k = 0; k < 3; k++) {
    const spots: OctoSpot[] = [];
    for (let i = 0; i < 8000 && spots.length < 3; i++) {
      const a = rng.next() * TAU;
      const r = Math.sqrt(rng.next()) * WRECK_REACH.radius * 0.9;
      const x = WRECK_REACH.x + Math.cos(a) * r;
      const z = WRECK_REACH.z + Math.sin(a) * r;
      if (spots.length && (Math.hypot(spots[0]!.x - x, spots[0]!.z - z) < 5 || Math.hypot(spots[0]!.x - x, spots[0]!.z - z) > 12)) continue;
      if (out.some((o) => o.spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4))) continue;
      const top = wreckFloorY(x, z, 99, 0);
      if (Number.isFinite(top)) {
        const over = top - lowest;
        const deck = over > MAIN_DECK - 0.2 || (over > TANK_TOP - 0.2 && over < TANK_TOP + 0.6);
        if (!deck || !deckSpot(x, z, top)) continue;
        spots.push({ x, y: top, z, yaw: rng.next() * TAU, ground: OctoGround.Steel });
      } else {
        const y = deepSeabedY(x, z);
        if (wreckTouches(x, y + 0.4, z, OCTO_CLEAR + 0.6)) continue;
        spots.push({ x, y, z, yaw: rng.next() * TAU, ground: OctoGround.Reef });
      }
    }
    if (spots.length >= 2) out.push({ site: 'wreck', spots, size: rand(rng, 0.9, 1.25), seed: rng.next() });
  }
  return out;
}
