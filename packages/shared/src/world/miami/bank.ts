/**
 * The seabed of the Miami sea (docs/MIAMI-ISLAND.md section 7). Past the bay's plateau the open sea is about 59 m
 * deep (water.ts offshoreDrop), which is wrong for Biscayne Bay: the bay behind Miami Beach is a flat of sand and sea
 * grass 2 to 4 m deep, and the Atlantic off South Beach a sand shelf that deepens slowly. So, as North Point and the keys
 * have, Miami has a bank of its own, merged into the seabed by taking the higher of it and the open sea's floor.
 *
 * MI1's bank: the bay flats (about 3 m, with a gentle swell of the floor), the Atlantic shelf east of Miami Beach's real
 * waterline (3 m at the beach to about 11 m at the east wall: MI3 follows the real waterline), and a fall north into the
 * deep channel towards Isla Larga. The dredged channels (Government Cut, the Miami River, the Intracoastal) are still to come.
 *
 * Import-free, as cay-bank.ts is (water.ts asks it for the seabed, and everything imports water.ts).
 */

/** The water's surface (water.ts WATER_LEVEL, repeated to keep this module import-free). */
const SURFACE = -0.9;
/** The bay flats' depth (m) and how far it wanders either way. */
const FLATS = 3;
const FLATS_SWELL = 0.7;
/** The Atlantic shelf: depth at the waterline and how much deeper it gets over SHELF_RUN metres out. */
const SHELF_RUN = 600;
const SHELF_GAIN = 8;
/** The bank falls into the deep channel north of these latitudes (z), over FALL metres. */
const FALL_FOOT = 1350;
const FALL_TOP = 1900;

/**
 * The Atlantic waterline (CUSP), as x at latitude z, every 200 m: Miami Beach's beach (its sand's seaward edge, MI3's
 * coast-data.ts; a test ties them), then on south past Government Cut along Fisher Island's beach and Virginia Key's
 * (OSM beach, approximate: those islands are still slabs or left out). Repeated here to keep this module import-free.
 */
const ATLANTIC_SHORE: readonly (readonly [number, number])[] = [
  [1900, 5102.4], [2100, 5063.1], [2300, 5029.9], [2500, 4998.5], [2700, 4975.3], [2900, 4953.9], [3100, 4923.2], [3300, 4908.5], [3500, 4886.1],
  [3700, 4855.5], [3900, 4800.3], [4100, 4745.6], [4300, 4710.1], [4500, 4686.3], [4700, 4664.7], [4900, 4650.6], [5100, 4664.5], [5279, 4689],
  [5535, 4237], [6098, 3949], [6900, 3478], [7500, 3414],
];

/** The Atlantic waterline's x at latitude z (straight between the samples, level past the ends). */
export function miamiAtlanticShoreX(z: number): number {
  const t = ATLANTIC_SHORE;
  if (z <= t[0]![0]) return t[0]![1];
  for (let i = 1; i < t.length; i++) {
    const [z1, x1] = t[i]!;
    if (z <= z1) {
      const [z0, x0] = t[i - 1]!;
      return x0 + ((z - z0) * (x1 - x0)) / (z1 - z0);
    }
  }
  return t[t.length - 1]![1];
}

/** The box the bank stays inside (quick rejection), world metres: the Miami sea and the channel's south part. */
export const MIAMI_BANK_BOUNDS = { west: -3600, east: 5360, north: FALL_FOOT, south: 7500 } as const;

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** The Miami bank's seabed at (x, z), or -Infinity outside its box. */
export function miamiBankY(x: number, z: number): number {
  const b = MIAMI_BANK_BOUNDS;
  if (x < b.west || x > b.east || z < b.north || z > b.south) return -Infinity;
  // A broad, slow swell on the flats (sand ridges and grass beds a few hundred metres across).
  const swell = FLATS_SWELL * (0.6 * Math.sin(x * 0.0071 + z * 0.0043) + 0.4 * Math.sin(x * -0.0029 + z * 0.0113 + 1.7));
  let depth = FLATS + swell;
  // East of Miami Beach's waterline, the Atlantic shelf: shallow at the beach, deepening out to the east wall.
  const out = x - miamiAtlanticShoreX(z);
  if (out > 0) depth = FLATS + SHELF_GAIN * smooth(0, SHELF_RUN, out) + swell * (1 - smooth(0, 200, out));
  // North of the Miami sea, the bank falls away into the channel's deep water (where the open seabed takes over).
  const fall = 1 - smooth(FALL_FOOT, FALL_TOP, z);
  return SURFACE - depth - 70 * fall;
}
