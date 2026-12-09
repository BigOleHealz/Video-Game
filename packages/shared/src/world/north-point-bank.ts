/**
 * The shallows round North Point (docs/PLAN.md, "Isla Larga barrier island"): the sea out there is open deep water
 * (about 59 m), which is wrong for a barrier island. On its bay (west) side a flat of sand 3 to 4 m deep runs out about
 * 380 m before falling to the deep, as Biscayne Bay's flats do behind Miami Beach; on its Atlantic (east) side and off
 * its north tip the beach runs out onto a sand shelf that deepens from about 3 m to 12 m over 300 m, then drops. It runs
 * on south the length of the Strip (the-strip.ts), whose shore is the same isle's. Off the Strip's south end (open water
 * today, where the Deco District will come) it falls sooner.
 *
 * Import-free, as cay-bank.ts is (water.ts asks it for the seabed, and everything imports water.ts), with the few
 * numbers it shares written here. Each later slice of the island grows this south with the land.
 */

/** The water's surface (water.ts WATER_LEVEL, repeated here to keep this module import-free). */
const SURFACE = -0.9;

/**
 * The island's box the bank is measured from: a rounded box round North Point's coast and, south of it, the Strip's
 * (centre, half sizes, corner). Its north edge is the park's; it runs south to the Strip's south end (z -1010).
 */
export const NORTH_POINT_BANK = { x: 4818, z: -2007, hx: 216, hz: 997, round: 150 } as const;
/** How far the bank's edge wanders (m). */
const WOBBLE = 26;
/** How far out (m from the box) the flats reach before falling: the bay side, the Atlantic and north, the south end. */
const REACH = { bay: 380, sea: 320, south: 150 } as const;
/** Metres over which the bank falls to the deep. */
const FALL = 150;
/** The drop-off's line wanders this far (m) in and out over a few hundred metres, so no stretch of it runs straight. */
const LOBE = 90;

/** The box the bank and its fall stay inside (quick rejection, and the client's bank mesh). */
export const NORTH_POINT_BANK_BOUNDS = {
  west: NORTH_POINT_BANK.x - NORTH_POINT_BANK.hx - REACH.bay - FALL - WOBBLE - LOBE,
  east: NORTH_POINT_BANK.x + NORTH_POINT_BANK.hx + REACH.sea + FALL + WOBBLE + LOBE,
  north: NORTH_POINT_BANK.z - NORTH_POINT_BANK.hz - REACH.sea - FALL - WOBBLE - LOBE,
  south: NORTH_POINT_BANK.z + NORTH_POINT_BANK.hz + REACH.bay + FALL + WOBBLE + LOBE,
} as const;

function hash(i: number, j: number, seed: number): number {
  let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 0x27d4eb2d);
  n = Math.imul(n ^ (n >>> 13), 1103515245);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth seeded value noise (-1..1), features about 1 unit apart (cay-bank.ts bankNoise, kept local). */
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Metres out from the island's box (0 inside it), its edge wandering. */
function boxDistance(x: number, z: number): number {
  const b = NORTH_POINT_BANK;
  const qx = Math.abs(x - b.x) - b.hx + b.round;
  const qz = Math.abs(z - b.z) - b.hz + b.round;
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - b.round;
  return Math.max(0, d + WOBBLE * (noise(x / 160, z / 160, 61) * 0.7 + noise(x / 55, z / 55, 62) * 0.3));
}

/**
 * The bank's seabed at (x, z), world y: its sandy top, gently rippled into bars, falling into the deep past its reach
 * (the caller takes the higher of this and the open seabed and the beach). -Infinity well clear of it.
 */
export function northPointBankY(x: number, z: number): number {
  const box = NORTH_POINT_BANK_BOUNDS;
  if (x < box.west || x > box.east || z < box.north || z > box.south) return -Infinity;
  const b = NORTH_POINT_BANK;
  const e = boxDistance(x, z);
  // Which side: the Atlantic east of the island's spine and round its north tip, the bay west of it, the open south end.
  const sea = Math.max(smooth(b.x - 40, b.x + 120, x), smooth(b.z - b.hz + 60, b.z - b.hz - 60, z) * 0.85);
  const south = smooth(b.z + b.hz - 40, b.z + b.hz + 60, z) * (1 - sea);
  const bayTop = SURFACE - 2.7 - 1.1 * smooth(0, REACH.bay, e);
  const seaTop = SURFACE - 2.2 - 9.6 * smooth(0, REACH.sea, e);
  // Long low sand bars parallel to the beach on the Atlantic side; patchy swell on the bay's flat.
  const bars = 0.45 * Math.sin(e / 23 + noise(x / 90, z / 90, 63) * 2.2) * smooth(30, 90, e) * (1 - smooth(200, 300, e));
  const swell = 0.5 * (noise(x / 70, z / 70, 64) * 0.7 + noise(x / 19, z / 19, 65) * 0.3);
  const top = bayTop + (seaTop - bayTop) * sea + sea * bars + (1 - sea) * swell;
  const reach = REACH.bay + (REACH.sea - REACH.bay) * sea + (REACH.south - REACH.bay) * south + LOBE * (noise(x / 380, z / 380, 66) * 0.75 + noise(x / 140, z / 140, 67) * 0.25);
  return top - 60 * smooth(reach, reach + FALL, e);
}
