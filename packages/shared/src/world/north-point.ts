import { CAYS, cayIsle, landingLand, type CayDef, type CayRidge } from './cays';
import type { Land } from './block';
import type { OutlinePoint } from './regions';
import { STRIP_ACCESS, STRIP_BEACH, STRIP_MADE, STRIP_SAND_EAST } from './the-strip';

/**
 * North Point (docs/PLAN.md, "Isla Larga barrier island"): the north tip of the barrier island that Isla Larga becomes,
 * built first, from the top down. Today it is the island's dune park: a wide Atlantic beach the length of its east
 * side, a hummocky fore-dune of sea oats behind it and a lower back dune of sea grape, a coastal hammock of scrub,
 * palms and open picnic lawns in the middle, riprap and small points along the bay shore to the west, and a sandy spit
 * curling west off the north tip round a shallow cove. A timber landing on the bay side, footpaths across the park and
 * timber walkovers over the dune (world/north-point-works.ts), and a fishing pier out into the Atlantic.
 *
 * It is a key in the keys' sense (a CayDef: an isle with an outline and a relief, drawn by the keys' terrain), and
 * stands on its own bank (north-point-bank.ts). Its isle runs on south round the Strip (the-strip.ts), the second slice:
 * one natural shore for the whole north of the island, the Strip's built blocks standing on it as made land and its
 * shores levelled to their streets. Until the Deco District joins it to Isla Larga's town it is reached by boat or air.
 */

/** Where the Atlantic beach's dry sand gives way to the fore-dune, and the dune's line (x, m), north to south. */
const BEACH = 70;

/** North Point's north shore and Atlantic beach, from the spit's hook round the tip and south to the park's south end. */
const NP_NORTH: readonly OutlinePoint[] = [
  [4664, -2936, 0.03], [4676, -2961], [4706, -2981], [4760, -2994], [4830, -3001], [4900, -2999], [4955, -2987],
  [4996, -2958], [5021, -2914],
  [5031, -2850, 0.012], [5035, -2760, 0.012], [5036, -2660, 0.012], [5035, -2560, 0.012], [5032, -2470, 0.012],
  [5039, -2400, 0.012],
];
/** North Point's bay shore, from where the Strip's meets it north into the cove behind the spit. */
const NP_BAY: readonly OutlinePoint[] = [
  [4600, -2402], [4604, -2446], [4620, -2494], [4601, -2548], [4609, -2604], [4630, -2640], [4612, -2690],
  [4622, -2748], [4646, -2800], [4690, -2843],
  [4744, -2862, 0.03], [4782, -2892, 0.03], [4778, -2928, 0.03], [4744, -2950, 0.03], [4702, -2950, 0.03],
];
/**
 * The Strip's shore (the-strip.ts), south from the park and back. The Atlantic beach bows gently out and in as Miami
 * Beach's does between its groins and its eroded stretches (narrowest by the fourth block, widest by the sixth), then
 * rounds the south end. The bay shore comes back north with the bay's points and coves: a point off the third block,
 * the deep cove the fourth block's promenade runs along, a mangrove point off the fifth, each at least 8 m clear of the
 * made blocks (the-strip.ts STRIP_BLOCKS).
 */
const STRIP_COAST: readonly OutlinePoint[] = [
  [5048, -2320, 0.012], [5062, -2200, 0.012], [5071, -2060, 0.012], [5060, -1910, 0.012], [5034, -1770, 0.012],
  [5022, -1660, 0.012], [5040, -1550, 0.012], [5058, -1410, 0.012], [5050, -1260, 0.012], [5032, -1130, 0.012],
  // The south end: the beach rounding west, then a low shore along the open water.
  [5008, -1062, 0.03], [4985, -1030, 0.03], [4950, -1014, 0.03], [4905, -1010], [4850, -1020], [4800, -1016], [4745, -1024],
  [4690, -1020], [4640, -1030], [4600, -1040],
  // The bay shore, south to north.
  [4584, -1062], [4572, -1100], [4586, -1150], [4578, -1200], [4590, -1240], [4598, -1254],
  [4614, -1268], [4619, -1305], [4606, -1352], [4616, -1410], [4594, -1446],
  [4570, -1462], [4546, -1492], [4538, -1532], [4552, -1574], [4578, -1604], [4594, -1622],
  [4622, -1628], [4645, -1646], [4652, -1688], [4654, -1735], [4642, -1788], [4618, -1806],
  [4596, -1818], [4588, -1834], [4572, -1858], [4556, -1906], [4568, -1958], [4588, -2002], [4596, -2032], [4604, -2046],
  [4614, -2058], [4606, -2100], [4614, -2158], [4600, -2205],
  [4596, -2222], [4588, -2282], [4597, -2340], [4593, -2378],
];

/** The coast's x on the Atlantic side at z (drawn corners, straight between): for laying out the Strip's beach. */
export function stripShoreX(z: number): number {
  const pts = [NP_NORTH[NP_NORTH.length - 1]!, ...STRIP_COAST.slice(0, 11)];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1]!;
    const [bx, bz] = pts[i]!;
    if (z >= az && z <= bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
  }
  return z < pts[0]![1] ? pts[0]![0] : pts[pts.length - 1]![0];
}

/** How far the ground is levelled to street level at z: none in the park, all of it on the Strip's shores. */
function smoothLevel(z: number): number {
  const u = Math.min(1, Math.max(0, (z + 2440) / 55));
  return u * u * (3 - 2 * u);
}

/** The Strip's fore-dune line (x): a few metres past the made sand, where the dune's toe meets it. */
const STRIP_DUNE_X = STRIP_SAND_EAST + 24;

/** The Strip's fore-dune: a hummocky ridge the length of its beach, broken for the beach paths at each access ramp. */
function stripDunes(): CayRidge[] {
  const cuts = [...STRIP_ACCESS].sort((a, b) => a - b);
  const out: CayRidge[] = [];
  let from = -2392;
  for (const z of [...cuts, -1075]) {
    const to = z === -1075 ? z : z - 8;
    // Long runs in pieces, each a little off the line, so the crest wanders.
    const n = Math.max(1, Math.round((to - from) / 70));
    for (let k = 0; k < n; k++) {
      const [z0, z1] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n];
      const wob = (q: number) => STRIP_DUNE_X + 3 * Math.sin(q / 37) + 2 * Math.sin(q / 13);
      out.push({ a: [wob(z0), z0], b: [wob(z1), z1], h: 1.9 + 0.4 * Math.sin(z0 / 53), w: 5.5, hummock: 0.5 });
    }
    from = z + 8;
  }
  return out;
}

export const NORTH_POINT: CayDef = {
  id: 'north-point',
  name: 'North Point',
  // Counter-clockwise in x/z (as the keys): the north shore west to east from the spit's hook, the Atlantic beach north
  // to south, the (for now) south shore east to west, then the bay shore north, into the cove behind the spit.
  drawn: [
    // North Point's own coast (points 0 to 14): the north shore, the Atlantic beach down to the park's south end.
    ...NP_NORTH,
    // The Strip's coast (the-strip.ts), one shore with the park's: the Atlantic beach on south, curving out and in, round
    // the south end (open water until the Deco District comes), then up the bay shore's points and coves.
    ...STRIP_COAST,
    // North Point's bay shore north from the Strip, into the cove behind the spit (its points 21 to 35).
    ...NP_BAY,
  ],
  // The park's edges keep the keys (their old indices) that seed their wander, so its shore is the one it always was.
  edgeKeys: [...NP_NORTH.map((_, i) => i).slice(0, -1), 200, ...STRIP_COAST.map((_, i) => 100 + i), ...NP_BAY.map((_, i) => 21 + i)],
  rough: 0.05,
  seed: 0x4e9b,
  // The bay shore is armoured with rock (riprap) as a city's park shore is; the Atlantic side and the spit are beach.
  fringe: 'rock',
  sand: { scrub: 0.5 },
  base: 0.95,
  bumps: 0.28,
  beaches: [
    // The Atlantic beach, its dry sand reaching back over the fore-dune.
    ...[-2410, -2470, -2530, -2590, -2650, -2710, -2770, -2830].map((z) => ({ x: 5034, z, r: 62, band: BEACH + 22 })),
    // Round the north tip and along the spit, the dune lower and nearer.
    { x: 5010, z: -2900, r: 60, band: BEACH + 14 },
    { x: 4972, z: -2972, r: 56, band: 62 },
    { x: 4910, z: -2998, r: 56, band: 46 },
    { x: 4850, z: -3000, r: 56, band: 40 },
    { x: 4790, z: -2995, r: 52, band: 36 },
    { x: 4730, z: -2985, r: 48, band: 34 },
    { x: 4680, z: -2955, r: 40, band: 30 },
    // The cove's sheltered beach inside the spit.
    { x: 4745, z: -2945, r: 34 },
    { x: 4776, z: -2905, r: 30 },
    // The Strip's Atlantic beach (the-strip.ts), its dry sand reaching back to the boardwalk's band of made sand.
    ...Array.from({ length: 23 }, (_, i) => -2380 + i * 60).map((z) => ({ x: stripShoreX(z), z, r: 64, band: stripShoreX(z) - STRIP_SAND_EAST + 6 })),
    // Round its south end, then a sandy pocket in the cove the promenade runs along.
    { x: 4990, z: -1040, r: 50, band: 40 },
    { x: 4930, z: -1012, r: 46, band: 30 },
    { x: 4648, z: -1712, r: 40 },
  ],
  ridges: [
    // The fore-dune: a hummocky line of knolls 2 to 3 m high behind the dry sand, curving round the north tip onto the spit.
    { a: [4960, -2392], b: [4962, -2560], h: 2.3, w: 6.5, hummock: 0.5 },
    { a: [4962, -2560], b: [4961, -2740], h: 2.5, w: 6.5, hummock: 0.55 },
    { a: [4961, -2740], b: [4953, -2862], h: 2.4, w: 6.5, hummock: 0.5 },
    { a: [4953, -2862], b: [4920, -2930], h: 2.1, w: 6, hummock: 0.5 },
    { a: [4920, -2930], b: [4850, -2958], h: 1.7, w: 5.5, hummock: 0.55 },
    { a: [4850, -2958], b: [4770, -2962], h: 1.3, w: 5, hummock: 0.6 },
    { a: [4770, -2962], b: [4712, -2958], h: 0.9, w: 4.5, hummock: 0.6 },
    // The back dune: lower and broader, where the sea grape grows.
    { a: [4930, -2400], b: [4934, -2620], h: 1.3, w: 11, hummock: 0.45 },
    { a: [4934, -2620], b: [4928, -2820], h: 1.5, w: 11, hummock: 0.45 },
    { a: [4928, -2820], b: [4890, -2905], h: 1.1, w: 10, hummock: 0.45 },
    // A low rise down the island's spine.
    { a: [4800, -2420], b: [4820, -2820], h: 0.35, w: 40 },
    ...stripDunes(),
  ],
  // A damp swale between the dunes at the north end, and a hollow behind the cove where rain water stands.
  dips: [
    { x: 4900, z: -2880, r: 9, to: 0.75, edge: 10 },
    { x: 4806, z: -2895, r: 12, to: 0.55, edge: 9 },
  ],
  pools: [],
  // The Strip's shores (south of the park) are levelled to its streets: a groomed beach, low bay shores.
  level: (_x, z) => smoothLevel(z),
  made: { rects: STRIP_MADE, flat: [STRIP_BEACH], ramp: 14 },
  lawns: [
    // The picnic lawn up from the landing, and the open ground in the middle of the park.
    { x: 4690, z: -2610, r: 46 },
    { x: 4800, z: -2515, r: 42 },
    { x: 4830, z: -2720, r: 34 },
  ],
  landing: { name: 'North Point landing', x: 4609, z: -2604, dir: 'w', length: 42, width: 3.6 },
  trails: [
    {
      id: 'north-point-park',
      name: 'Park walk',
      kind: 'spur',
      points: [
        [4612, -2604], [4640, -2606], [4672, -2598], [4706, -2590], [4740, -2574], [4772, -2548], [4806, -2530],
        [4842, -2532], [4878, -2540], [4910, -2545],
      ],
    },
    {
      id: 'north-point-loop',
      name: 'Hammock loop',
      kind: 'loop',
      points: [
        [4740, -2574], [4752, -2620], [4770, -2668], [4800, -2700], [4836, -2742], [4872, -2770], [4900, -2790],
        [4880, -2730], [4870, -2680], [4878, -2630], [4874, -2580], [4842, -2532], [4806, -2530], [4772, -2548],
        [4740, -2574],
      ],
    },
    {
      id: 'north-point-tip',
      name: 'Spit trail',
      kind: 'spur',
      points: [[4900, -2790], [4886, -2830], [4858, -2862], [4836, -2890], [4826, -2922], [4806, -2944], [4772, -2955], [4740, -2960]],
    },
    {
      id: 'north-point-south',
      name: 'South path',
      kind: 'spur',
      points: [[4672, -2598], [4690, -2560], [4720, -2510], [4760, -2470], [4810, -2440], [4860, -2430], [4908, -2428]],
    },
    // Under the dune walkovers and the pier's walk (north-point-works.ts): the sand worn bare and kept clear of plants.
    { id: 'north-point-walk-south', name: 'South walkover', kind: 'spur', points: [[4908, -2428], [5014, -2428]] },
    { id: 'north-point-pier-walk', name: 'Pier walk', kind: 'spur', points: [[4910, -2545], [5030, -2545]] },
    { id: 'north-point-walk-dune', name: 'Dune walkover', kind: 'spur', points: [[4870, -2680], [5014, -2680]] },
    { id: 'north-point-walk-north', name: 'North walkover', kind: 'spur', points: [[4900, -2790], [5014, -2790]] },
  ],
  sights: [
    { id: 'north-point', name: 'North Point', note: 'dune park at the north tip of Isla Larga: boat landing on the bay side, beach and walkovers', x: 4800, z: -2620 },
    { id: 'north-point-spit', name: 'North Point spit', note: 'a sand spit curling round a shallow cove', x: 4760, z: -2972 },
  ],
};

/**
 * Every natural isle drawn by the keys' terrain and planted by their flora: the three keys, then North Point. (CAYS is the
 * keys alone: Palm Cay, Mangrove Key and Turtle Rocks, west of the cruise channel.)
 */
export const NATURAL_ISLES: readonly CayDef[] = [...CAYS, NORTH_POINT];

/** North Point as a land, and its landing's jetty. */
export const NORTH_POINT_ISLE: Land = cayIsle(NORTH_POINT);
export const NORTH_POINT_LANDING: Land = landingLand(NORTH_POINT);
/** Every land North Point adds to the city (listed after every other land, so no earlier land's index moves). */
export const NORTH_POINT_LANDS: readonly Land[] = [NORTH_POINT_ISLE, NORTH_POINT_LANDING];
