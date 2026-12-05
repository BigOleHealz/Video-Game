import { TICK_HZ } from './constants';
import { seabedY } from './water';
import type { Land } from './world/block';

/**
 * The East Quay reef: the dive site off the marina's fingers, where the shelf runs from about 4 m deep
 * at its west edge to 8.5 m at its east. Treasure lies on the bottom there: a few caches at a time at
 * spots from TREASURE_SPOTS, each picked up by a diver who swims close to it, and replaced a while later
 * somewhere else on the reef.
 */
export const REEF = { x: 115, z: -448, radius: 22 } as const;

/** What a cache holds: a chest of coins, a jewellery box, or a gold bar. */
export const TreasureKind = { Coins: 0, Jewels: 1, Gold: 2, CaveStash: 3, CaveFind: 4, ScavengerCache: 5 } as const;
/**
 * Cash in each kind. The caves' (sea-caves.ts, and the Sunbreak Caves' scavenger cache, world/sunbreak.ts) are per
 * player and come back on a timer (server cave-loot.ts).
 */
export const TREASURE_VALUES: readonly number[] = [80, 200, 500, 15000, 1500, 5000];
/** Odds of each kind, out of 100 (coins most often, gold rarely). */
export const TREASURE_ODDS: readonly number[] = [60, 30, 10];

/** A cache on the seabed, as the snapshot carries it. */
export interface Treasure {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
}

/** Caches out at once, and how long one takes to turn up again elsewhere after it's found. */
export const TREASURE_ACTIVE = 5;
export const TREASURE_RESPAWN_TICKS = 240 * TICK_HZ;
/** A diver's body (feet plus SWIM_DRAFT: swimmers lie flat) this close to a cache takes it. */
export const TREASURE_REACH = 1.8;
/** Clients are sent the caches within this of them: about as far as the murk lets anyone see. */
export const TREASURE_VIEW = 70;
export const MAX_TREASURES_PER_SNAPSHOT = 16;

/**
 * Sixteen spots across the reef (a ring of eight and an inner ring of eight, offset so no two line up), each
 * just proud of the seabed. Built from the lands so the height matches the shelf the client draws.
 */
export function treasureSpots(lands: readonly Land[]): { x: number; y: number; z: number }[] {
  const spots: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const inner = i % 2 === 1;
    const a = (i / 16) * Math.PI * 2 + (inner ? 0.21 : 0);
    const r = REEF.radius * (inner ? 0.42 : 0.88);
    const x = Math.round((REEF.x + Math.cos(a) * r) * 10) / 10;
    const z = Math.round((REEF.z + Math.sin(a) * r) * 10) / 10;
    spots.push({ x, y: seabedY(lands, x, z) + 0.12, z });
  }
  return spots;
}
