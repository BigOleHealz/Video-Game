/**
 * The seabed of the Miami sea (docs/MIAMI-ISLAND.md section 7). Past the bay's plateau the open sea is about 59 m
 * deep (water.ts offshoreDrop), which is wrong for Biscayne Bay: the bay behind Miami Beach is a flat of sand and sea
 * grass 2 to 4 m deep, and the Atlantic off South Beach a sand shelf that deepens slowly. So, as North Point and the keys
 * have, Miami has a bank of its own, merged into the seabed by taking the higher of it and the open sea's floor.
 *
 * MI1's bank: the bay flats (about 3 m, with a gentle swell of the floor), the Atlantic shelf east of Miami Beach's real
 * waterline (3 m at the beach to about 11 m at the east wall), and a fall north into the deep channel towards Isla
 * Larga. The dredged channels (Government Cut, the Miami River, the Intracoastal) come with MI3's real shores.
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
 * Miami Beach's Atlantic waterline (CUSP), as x at latitude z: about 5092 at z 1950 and 4691 at z 4450, a straight fit
 * (the coast runs about 9 degrees west of south). Good to a few tens of metres; MI3 brings the real line.
 */
export function miamiAtlanticShoreX(z: number): number {
  return 5092 - ((z - 1950) * (5092 - 4691)) / (4450 - 1950);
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
