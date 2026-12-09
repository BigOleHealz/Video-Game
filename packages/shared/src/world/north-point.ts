import { CAYS, cayIsle, landingLand, type CayDef } from './cays';
import type { Land } from './block';

/**
 * North Point (docs/PLAN.md, "Isla Larga barrier island"): the north tip of the barrier island that Isla Larga becomes,
 * built first, from the top down. Today it is the island's dune park: a wide Atlantic beach the length of its east
 * side, a hummocky fore-dune of sea oats behind it and a lower back dune of sea grape, a coastal hammock of scrub,
 * palms and open picnic lawns in the middle, riprap and small points along the bay shore to the west, and a sandy spit
 * curling west off the north tip round a shallow cove. A timber landing on the bay side, footpaths across the park and
 * timber walkovers over the dune (world/north-point-works.ts), and a fishing pier out into the Atlantic.
 *
 * It is a key in the keys' sense (a CayDef: an isle with an outline and a relief, drawn by the keys' terrain), and
 * stands on its own bank (north-point-bank.ts). Until the rest of the island is built south of it (later slices: the
 * Strip, the Deco District) it is reached by boat or air; its south shore is a plain beach that the next slice joins.
 */

/** Where the Atlantic beach's dry sand gives way to the fore-dune, and the dune's line (x, m), north to south. */
const BEACH = 70;

export const NORTH_POINT: CayDef = {
  id: 'north-point',
  name: 'North Point',
  // Counter-clockwise in x/z (as the keys): the north shore west to east from the spit's hook, the Atlantic beach north
  // to south, the (for now) south shore east to west, then the bay shore north, into the cove behind the spit.
  drawn: [
    [4664, -2936, 0.03], [4676, -2961], [4706, -2981], [4760, -2994], [4830, -3001], [4900, -2999], [4955, -2987],
    [4996, -2958], [5021, -2914],
    [5031, -2850, 0.012], [5035, -2760, 0.012], [5036, -2660, 0.012], [5035, -2560, 0.012], [5032, -2470, 0.012],
    [5039, -2400, 0.004],
    // The south shore runs under the Strip's north edge (the-strip.ts STRIP_NORTH, -2380), half a metre past it, straight, so
    // the park's ground meets the Strip's at street level and no seawall stands between them.
    [5039, -2379.5, 0.004], [4940, -2379.5, 0.004], [4860, -2379.5, 0.004], [4780, -2379.5, 0.004], [4700, -2379.5, 0.004], [4600, -2379.5, 0.004],
    [4600, -2402], [4604, -2446], [4620, -2494], [4601, -2548], [4609, -2604], [4630, -2640], [4612, -2690],
    [4622, -2748], [4646, -2800], [4690, -2843],
    [4744, -2862, 0.03], [4782, -2892, 0.03], [4778, -2928, 0.03], [4744, -2950, 0.03], [4702, -2950, 0.03],
  ],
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
    // Where the park's Atlantic beach meets the Strip's (the-strip.ts STRIP_BEACH).
    { x: 5034, z: -2380, r: 62, band: BEACH + 22 },
    // Along the join with the Strip: sand, so the park's ground comes down gently to the Strip's street level.
    ...[4960, 4880, 4800, 4720, 4640].map((x) => ({ x, z: -2380, r: 58, band: 40 })),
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
  ],
  // A damp swale between the dunes at the north end, and a hollow behind the cove where rain water stands.
  dips: [
    { x: 4900, z: -2880, r: 9, to: 0.75, edge: 10 },
    { x: 4806, z: -2895, r: 12, to: 0.55, edge: 9 },
  ],
  pools: [],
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
