import { GLADE_DOMES, GLADE_PONDS, GLADE_WRECK_HOLE } from './glades-data';
import { gladesBedY, gladeZoneAt, GladeZone } from './glades-bank';
import { WATER_LEVEL } from '../water';

/**
 * Sawgrass Island's wildlife homes: where each alligator lives (server/src/gators.ts). Fixed by the island's shape,
 * so every room and the client agree without sending them.
 */

export interface GatorHome {
  /** The middle of its water: a gator hole, a pond or a cypress dome's pool. */
  x: number;
  z: number;
  /** How far round the middle it drifts and patrols (m). */
  radius: number;
  /** Where it hauls out to bask: a mud bank near it (GladeZone.Bank), or null where the water has none. */
  bank: { x: number; z: number } | null;
}

/** How far from a home's middle a bank to bask on is looked for (m). */
const BANK_SEARCH = 32;

function centre(outline: readonly number[]): { x: number; z: number; radius: number } {
  let x = 0;
  let z = 0;
  const n = outline.length / 2;
  for (let i = 0; i < outline.length; i += 2) {
    x += outline[i]!;
    z += outline[i + 1]!;
  }
  x /= n;
  z /= n;
  let r = 0;
  for (let i = 0; i < outline.length; i += 2) r += Math.hypot(outline[i]! - x, outline[i + 1]! - z);
  return { x, z, radius: r / n };
}

/**
 * The bank to bask on near (x, z): of the bank cells on the field's 2 m grid within BANK_SEARCH, the highest (the
 * banks' mud lies a few centimetres under the water, so the highest is where most of the animal is out of it), the
 * nearer of two within a couple of centimetres.
 */
function bankNear(x: number, z: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let score = -Infinity;
  for (let dz = -BANK_SEARCH; dz <= BANK_SEARCH; dz += 2) {
    for (let dx = -BANK_SEARCH; dx <= BANK_SEARCH; dx += 2) {
      const d = Math.hypot(dx, dz);
      if (d > BANK_SEARCH || gladeZoneAt(x + dx, z + dz) !== GladeZone.Bank) continue;
      const s = gladesBedY(x + dx, z + dz) - d * 0.001;
      if (s > score) {
        best = { x: x + dx, z: z + dz };
        score = s;
      }
    }
  }
  return best;
}

let homes: readonly GatorHome[] | null = null;

/**
 * Every alligator home, in the order rooms fill them: the five cypress domes' holes first, then the gator holes and
 * ponds as drawn. A room with fewer alligators takes the first ones.
 */
export function gatorHomes(): readonly GatorHome[] {
  return (homes ??= [
    ...GLADE_DOMES.map(([x, z, r]) => ({ x, z, radius: Math.min(14, r * 0.3) })),
    ...GLADE_PONDS.map((p) => {
      const c = centre(p);
      return { x: c.x, z: c.z, radius: Math.max(4, c.radius * 0.6) };
    }),
  ].map((h) => ({ ...h, bank: bankNear(h.x, h.z) })));
}

/** The bed at a home's middle is under water deep enough to float in (a test, and a check on the data). */
export function gatorHomeDepth(h: GatorHome): number {
  return WATER_LEVEL - gladesBedY(h.x, h.z);
}

let wreck: GatorHome | null = null;

/** The wreck's gator hole by the smuggler's camp (glades-camp.ts): home to CAMP_GATORS of them, the camp's danger. */
export function wreckGatorHome(): GatorHome {
  const [x, z, r] = GLADE_WRECK_HOLE;
  return (wreck ??= { x, z, radius: r * 0.6, bank: bankNear(x, z) });
}

/** How many alligators keep to the wreck's hole, on top of one at each of the first island homes. */
export const CAMP_GATORS = 3;
