/**
 * The seabed of the Miami sea (docs/MIAMI-ISLAND.md section 7). Past the bay's plateau the open sea is about 59 m
 * deep (water.ts offshoreDrop), which is wrong for Biscayne Bay: the bay behind Miami Beach is a flat of sand and sea
 * grass 2 to 4 m deep, and the Atlantic off South Beach a sand shelf that deepens slowly. So, as North Point and the keys
 * have, Miami has a bank of its own, merged into the seabed by taking the higher of it and the open sea's floor.
 *
 * MI1's bank: the bay flats (about 3 m, with a gentle swell of the floor), the Atlantic shelf east of Miami Beach's real
 * waterline (3 m at the beach to about 11 m at the east wall: MI3 follows the real waterline), and a fall south into the
 * deep channel towards Sawgrass Island and North Point (Miami stands north of the original map). MI3 adds the dredged channels (CHANNELS: the Miami River, Brickell Key's channel, the
 * Main Channel and Government Cut); the Intracoastal is still to come.
 *
 * Every table here is in packet-local metres (from Ocean Drive and 5th Street: x east, z south), and miamiBankY takes
 * the world's: only frame.ts's MIAMI_ORIGIN places it. It imports nothing else (water.ts asks it for the seabed, and
 * everything imports water.ts; frame.ts is pure data).
 */
import { MIAMI_ORIGIN } from './frame';


/** The water's surface (water.ts WATER_LEVEL, repeated to keep this module import-free). */
const SURFACE = -0.9;
/** The bay flats' depth (m) and how far it wanders either way. */
const FLATS = 3;
const FLATS_SWELL = 0.7;
/** The Atlantic shelf: depth at the waterline and how much deeper it gets over SHELF_RUN metres out. */
const SHELF_RUN = 600;
const SHELF_GAIN = 8;
/** The Miami sea's box (frame.ts MIAMI_SEA), packet-local. */
const SEA = { west: -8100, east: 860, north: -2200, south: 3400 } as const;
/** The bank falls into the deep channel south of the sea's south wall (local z), from FALL_TOP down to FALL_FOOT. */
const FALL_TOP = SEA.south;
const FALL_FOOT = SEA.south + 550;

/**
 * The Atlantic waterline (CUSP), as x at latitude z, every 200 m: Miami Beach's beach (its sand's seaward edge, MI3's
 * coast-data.ts; a test ties them), then on south past Government Cut along Fisher Island's beach and Virginia Key's
 * (OSM beach, approximate: those islands are still slabs or left out). Repeated here to keep this module import-free.
 */
const ATLANTIC_SHORE: readonly (readonly [number, number])[] = [
  [-2200, 602.4], [-2000, 563.1], [-1800, 529.9], [-1600, 498.5], [-1400, 475.3], [-1200, 453.9], [-1000, 423.2], [-800, 408.5], [-600, 386.1],
  [-400, 355.5], [-200, 300.3], [0, 245.6], [200, 210.1], [400, 186.3], [600, 164.7], [800, 150.6], [1000, 164.5], [1179, 189],
  [1435, -263], [1998, -551], [2800, -1022], [3400, -1086],
];

/** The Atlantic waterline's x at latitude z, both packet-local (straight between the samples, level past the ends). */
function atlanticShoreX(z: number): number {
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

/** The Atlantic waterline's world x at world latitude z. */
export function miamiAtlanticShoreX(z: number): number {
  return atlanticShoreX(z - MIAMI_ORIGIN.z) + MIAMI_ORIGIN.x;
}

/** The box the bank stays inside (quick rejection), world metres: the Miami sea and the channel's north part. */
export const MIAMI_BANK_BOUNDS = { west: SEA.west + MIAMI_ORIGIN.x, east: SEA.east + MIAMI_ORIGIN.x, north: SEA.north + MIAMI_ORIGIN.z, south: FALL_FOOT + MIAMI_ORIGIN.z } as const;

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/**
 * The dredged channels (MI3, approximate: docs/miami/approximations.md), each a centre line traced down the middle of the
 * water between the coast's lands (coast-data.ts), its depth (m) out to `flat` metres from the line, easing back to the
 * bank's own by `edge`. The Miami River (the Corps' project depth is 15 ft at its mouth, its working reaches 5-7 m) from
 * the sea's west wall down to its mouth and on along Brickell Key's channel, and the port's Main Channel and Government
 * Cut (about 13 m and 150 m wide, past South Pointe out to the Atlantic shelf). Without them the river and the channel
 * were the bay flats' 3-4 m, the shallows' bright turquoise.
 */
interface Channel {
  readonly line: readonly (readonly [number, number])[];
  readonly depth: number;
  readonly flat: number;
  readonly edge: number;
  /** The line's box grown by `edge` (quick rejection). */
  readonly west: number;
  readonly east: number;
  readonly north: number;
  readonly south: number;
}

const channel = (line: readonly (readonly [number, number])[], depth: number, flat: number, edge: number): Channel => ({
  line,
  depth,
  flat,
  edge,
  west: Math.min(...line.map((p) => p[0])) - edge,
  east: Math.max(...line.map((p) => p[0])) + edge,
  north: Math.min(...line.map((p) => p[1])) - edge,
  south: Math.max(...line.map((p) => p[1])) + edge,
});

const CHANNELS: readonly Channel[] = [
  // The Miami River, from the west wall (where it runs on inland) to its mouth on the bay.
  channel([
    [-8140, -770], [-8000, -700], [-7900, -600], [-7770, -500], [-7600, -400], [-7426, -300], [-7219, -200], [-7151, -100],
    [-7037, 0], [-6949, 100], [-6893, 200], [-6843, 300], [-6800, 434], [-6700, 580], [-6600, 673], [-6500, 705],
    [-6400, 703], [-6300, 683], [-6200, 618], [-6100, 532], [-6000, 518], [-5900, 550], [-5800, 564], [-5700, 551],
    [-5600, 540], [-5500, 525],
  ], 6, 30, 55),
  // Brickell Key's channel, between the key and the Brickell shore, from the river's mouth south to the bay.
  channel([[-5600, 540], [-5592, 660], [-5590, 900], [-5592, 1150], [-5580, 1300]], 5, 15, 30),
  // The port's Main Channel along Dodge Island's south shore, then Government Cut between South Pointe and Fisher
  // Island, out onto the Atlantic shelf.
  channel([
    [-3500, 960], [-2900, 1030], [-1900, 1050], [-1500, 1060], [-900, 1040], [-500, 1035], [-300, 1133], [-100, 1224],
    [100, 1316], [300, 1400], [900, 1660],
  ], 13, 60, 110),
];

/** The deepest a dredged channel makes the water at packet-local (x, z) (m), 0 off them all. */
function dredged(x: number, z: number): number {
  let most = 0;
  for (const c of CHANNELS) {
    if (x < c.west || x > c.east || z < c.north || z > c.south) continue;
    let d2 = Infinity;
    for (let i = 1; i < c.line.length; i++) {
      const [ax, az] = c.line[i - 1]!;
      const [bx, bz] = c.line[i]!;
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const [px, pz] = [ax + dx * t - x, az + dz * t - z];
      d2 = Math.min(d2, px * px + pz * pz);
    }
    const d = Math.sqrt(d2);
    if (d < c.edge) most = Math.max(most, c.depth * (1 - smooth(c.flat, c.edge, d)));
  }
  return most;
}

/** The Miami bank's seabed at world (x, z), or -Infinity outside its box. */
export function miamiBankY(wx: number, wz: number): number {
  const b = MIAMI_BANK_BOUNDS;
  if (wx < b.west || wx > b.east || wz < b.north || wz > b.south) return -Infinity;
  // Everything below is packet-local.
  const x = wx - MIAMI_ORIGIN.x;
  const z = wz - MIAMI_ORIGIN.z;
  // A broad, slow swell on the flats (sand ridges and grass beds a few hundred metres across).
  const swell = FLATS_SWELL * (0.6 * Math.sin(x * 0.0071 + z * 0.0043) + 0.4 * Math.sin(x * -0.0029 + z * 0.0113 + 1.7));
  let depth = FLATS + swell;
  // East of Miami Beach's waterline, the Atlantic shelf: shallow at the beach, deepening out to the east wall.
  const out = x - atlanticShoreX(z);
  if (out > 0) depth = FLATS + SHELF_GAIN * smooth(0, SHELF_RUN, out) + swell * (1 - smooth(0, 200, out));
  // The dredged channels, where they're deeper than the bank (the channel's sides ease into it).
  depth = Math.max(depth, dredged(x, z));
  // South of the Miami sea, the bank falls away into the channel's deep water (where the open seabed takes over).
  const fall = smooth(FALL_TOP, FALL_FOOT, z);
  return SURFACE - depth - 70 * fall;
}
