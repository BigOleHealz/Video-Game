import { bankNoise } from './cay-bank';
import { createRng } from '../rng';
import type { IslaDressing, IslaScrub, LifeguardTower, PlantKind } from './isla-dressing';
import { STRIP_POOLS } from './strip-pools';
import { BOARDWALK_ACCESS, BOARDWALK_NORTH, BOARDWALK_SOUTH, STRIP_BOARDWALK } from './strip-works';
import { stripShoreX } from './north-point';
import { BAY_ROAD_X, STRIP_BLOCKS, STRIP_ESTATES, STRIP_NORTH, STRIP_SAND_EAST, STRIP_SOUTH, STRIP_TOWERS, STRIP_X } from './the-strip';

/**
 * The Strip's beach dressing (docs/PLAN.md, "Isla Larga barrier island": one beach the whole length, lifeguard towers
 * every 250 m or so in Miami pastels, umbrellas and loungers in clusters in front of the towers and hotels, the dunes
 * planted). In Isla Larga's dressing shape (isla-dressing.ts IslaDressing), so the same view draws it and the same
 * physics gives it solids:
 *
 * - lifeguard towers along the beach, facing the sea;
 * - umbrella sets in two rows in front of each tower block, gaps here and there;
 * - the dune strip the boardwalk crosses planted with sea grape thickets and dune grass, clear of the deck and its ramps;
 * - coconut palms along the beachwalk at the towers' feet, benches and bins at each access ramp.
 */

/** The beach's sea edge (x) at z: its dry sand runs out to here and the water starts a few metres past. */
const shore = (z: number): number => stripShoreX(z);
/** The open beach's landward edge (x): seaward of the fore-dune (north-point.ts stripDunes, on STRIP_SAND_EAST + 24). */
const BEACH_BACK = STRIP_SAND_EAST + 36;
/** The dune strip (x), between the beachwalk and the open sand, that the boardwalk crosses. */
const DUNE = { west: STRIP_X.dune + 1, east: STRIP_BOARDWALK.rampEast - 3 } as const;

/** Lifeguard towers (z, paint index): every 250 m or so, south to north. */
const TOWER_SITES: readonly (readonly [number, number])[] = [
  [-1150, 0], [-1400, 1], [-1660, 2], [-1900, 0], [-2140, 1], [-2330, 2],
];

/** Clear of the boardwalk's deck, its end ramps and its access ramps, by `pad` (m). */
function clearOfBoardwalk(x: number, z: number, pad: number): boolean {
  const b = STRIP_BOARDWALK;
  const half = b.width / 2 + pad;
  if (Math.abs(x - b.x) < half && z > BOARDWALK_NORTH - b.endRamp - pad && z < BOARDWALK_SOUTH + b.endRamp + pad) return false;
  for (const za of BOARDWALK_ACCESS) if (Math.abs(z - za) < b.rampWidth / 2 + pad && x > b.rampWest - pad && x < b.rampEast + pad) return false;
  return true;
}

export function stripDressing(): IslaDressing {
  const rng = createRng(0x5791_7a);
  const towers: LifeguardTower[] = TOWER_SITES.map(([z, colour]) => ({ x: Math.max(BEACH_BACK + 8, shore(z) - 30), z, yaw: Math.PI / 2, colour }));
  const out: IslaDressing = { sunbeds: [], towers, palms: [], trees: [], scrub: [], grass: [], plants: [], benches: [], bins: [], tables: [] };
  const nearTower = (x: number, z: number, r: number) => towers.some((t) => Math.hypot(t.x - x, t.z - z) < r);

  // Umbrella sets in front of each tower block, as the hotels' beach concessions lay them out: four rows down the beach
  // the width of the block and a little past, fewer toward the water, gaps here and there.
  for (const t of STRIP_TOWERS) {
    const step = 5.2;
    const sets = 9 + rng.int(0, 4);
    const z0 = t.z - ((sets - 1) * step) / 2 + (rng.next() - 0.5) * 4;
    for (let i = 0; i < sets; i++) {
      for (let row = 0; row < 4; row++) {
        if (rng.next() < [0.08, 0.15, 0.25, 0.5][row]!) continue;
        const z = z0 + i * step + (row % 2 ? step / 2 : 0) + (rng.next() - 0.5) * 0.8;
        // The rows from the dune's foot down toward the water, at least 14 m short of it.
        const x = Math.max(BEACH_BACK, shore(z) - 52) + row * 6.4 + (rng.next() - 0.5) * 0.6;
        if (x > shore(z) - 14) continue;
        if (nearTower(x, z, 8) || !clearOfBoardwalk(x, z, 3)) continue;
        out.sunbeds.push({ x, z, colour: rng.int(0, 4), yaw: (rng.next() - 0.5) * 0.15 });
      }
    }
  }

  // The dune strip: sea grape thickets in runs, gaps where the noise opens them, dune grass in patches round them.
  const scrub: IslaScrub[] = out.scrub;
  for (let z = STRIP_NORTH + 4; z < STRIP_SOUTH - 4; z += 2.4) {
    const open = bankNoise(z / 26, 0.5, 0x57);
    for (const band of [[DUNE.west, STRIP_BOARDWALK.x - STRIP_BOARDWALK.width / 2 - 1], [STRIP_BOARDWALK.x + STRIP_BOARDWALK.width / 2 + 1, DUNE.east]] as const) {
      const [w, e] = band;
      if (open > -0.2 && rng.next() < 0.7) {
        const x = w + 1.5 + rng.next() * (e - w - 3);
        if (clearOfBoardwalk(x, z, 1.6)) scrub.push({ x, z, yaw: rng.next() * Math.PI * 2, scale: 0.4 + rng.next() * 0.3, kind: rng.int(0, 4), tint: rng.next() * 0.35 });
      }
      if (open > -0.5) {
        const n = 2 + rng.int(0, 4);
        for (let k = 0; k < n; k++) {
          const x = w + rng.next() * (e - w);
          const gz = z + (rng.next() - 0.5) * 2.4;
          if (clearOfBoardwalk(x, gz, 0.6)) out.grass.push({ x, z: gz, yaw: rng.next() * Math.PI * 2, scale: 0.7 + rng.next() * 0.6 });
        }
      }
    }
    // A few pioneers out on the open sand in front of the dune.
    if (rng.next() < 0.35) {
      const x = DUNE.east + rng.next() * 8;
      if (clearOfBoardwalk(x, z, 0.6)) out.grass.push({ x, z: z + (rng.next() - 0.5) * 2, yaw: rng.next() * Math.PI * 2, scale: 0.5 + rng.next() * 0.4 });
    }
  }

  // Coconut palms along the beachwalk at the towers' feet, leaning a little seaward, clear of the ramps' landings.
  for (let z = STRIP_NORTH + 9; z < STRIP_SOUTH - 6; z += 13 + rng.next() * 4) {
    if (BOARDWALK_ACCESS.some((za) => Math.abs(z - za) < 5)) continue;
    out.palms.push({ x: STRIP_X.dune - 1.2 + (rng.next() - 0.5) * 0.6, z, yaw: rng.next() * Math.PI * 2, scale: 0.95 + rng.next() * 0.35, lean: 0.04 + rng.next() * 0.06, leanYaw: Math.PI / 2 + (rng.next() - 0.5) * 0.8 });
  }

  // The pool decks (strip-pools.ts): umbrella sets in a row along each long side, feet toward the water, palms round the
  // deck's edge, beds of sago and ixora along its beachwalk side with a gap for the gate onto the walk.
  const bed = (kind: PlantKind, x: number, z: number, scale = 1) => out.plants.push({ kind, x, z, yaw: rng.next() * Math.PI * 2, scale: scale * (0.85 + rng.next() * 0.3) });
  const palm = (x: number, z: number, scale = 1) => out.palms.push({ x, z, yaw: rng.next() * Math.PI * 2, scale: scale * (0.9 + rng.next() * 0.3), lean: 0.02 + rng.next() * 0.07, leanYaw: rng.next() * Math.PI * 2 });
  for (const pool of STRIP_POOLS) {
    const { pit, deck } = pool;
    const colour = rng.int(0, 4);
    for (let x = pit.west + 2.2; x < pit.east - 0.8; x += 3.6) {
      out.sunbeds.push({ x, z: pit.north - 3, colour, yaw: -Math.PI / 2 });
      out.sunbeds.push({ x, z: pit.south + 3, colour, yaw: Math.PI / 2 });
    }
    for (let x = deck.west + 1.6; x < deck.east - 1; x += 9 + rng.next() * 3) {
      palm(x, deck.north + 1.4);
      palm(x + 4, deck.south - 1.4);
    }
    const midZ = (pit.north + pit.south) / 2;
    for (let z = deck.north + 0.9; z < deck.south - 0.8; z += 1.7) {
      if (Math.abs(z - midZ) < 2.2) continue;
      bed(Math.abs(z - midZ) < 6 ? 'ixora' : 'sago', deck.east - 0.9, z, 0.9);
    }
    // The tower's side of the deck: a bed of bromeliads under the tower's terrace, a bench at each end.
    for (let z = deck.north + 2; z < deck.south - 1.5; z += 2.2) bed('bromeliad', deck.west + 0.8, z, 0.8);
    out.benches.push({ x: deck.west + 2.6, z: deck.north + 3, yaw: 0 }, { x: deck.west + 2.6, z: deck.south - 3, yaw: 0 });
  }

  // The lawns between the decks: a grove of palms and a bed of elephant ears in each.
  const decks = [...STRIP_POOLS].sort((a, b) => a.deck.north - b.deck.north);
  for (let i = 1; i < decks.length; i++) {
    const [n, s] = [decks[i - 1]!.deck.south, decks[i]!.deck.north];
    if (s - n < 30) continue;
    const cz = (n + s) / 2;
    const cx = (decks[i]!.deck.west + decks[i]!.deck.east) / 2;
    for (const [dx, dz] of [[-12, -8], [-6, 6], [3, -4], [10, 9], [14, -10]] as const) palm(cx + dx + (rng.next() - 0.5) * 3, cz + dz + (rng.next() - 0.5) * 3, 1.05);
    // More palms scattered over the rest of the lawn, thinning toward the beachwalk.
    const [w, e] = [decks[i]!.deck.west, decks[i]!.deck.east];
    for (let x = w + 4; x < e - 2; x += 9) {
      for (let z = n + 6; z < s - 5; z += 9) {
        if (Math.abs(z - cz) < 13 && Math.abs(x - cx) < 18) continue;
        const r = rng.next();
        const [jx, jz] = [x + (rng.next() - 0.5) * 6, z + (rng.next() - 0.5) * 6];
        if (r < 0.4) palm(jx, jz);
        else if (r < 0.55) for (let k = 0; k < 3; k++) bed(['ixora', 'hibiscus', 'bromeliad'][k] as PlantKind, jx + k * 1.4, jz, 1);
      }
    }
    for (let k = 0; k < 9; k++) bed(k % 3 ? 'elephant-ear' : 'hibiscus', cx - 2 + (k % 3) * 1.6, cz - 1.6 + Math.floor(k / 3) * 1.6, 1);
  }

  // Bay Road's estates: a clipped hedge along the road with a gap for the drive, a tall palm either side of the front
  // garden, palms along the back lawn's seawall and beds against the house.
  const kerb = BAY_ROAD_X - 5 - 1.2;
  for (const e of STRIP_ESTATES) {
    const [n, s] = [e.z - e.d / 2 - 6, e.z + e.d / 2 + 6];
    for (let z = n; z < s; z += 1.6) if (Math.abs(z - e.z) > 3) bed('sago', kerb, z, 1.1);
    for (const side of [-1, 1]) palm((e.x + e.w / 2 + kerb) / 2 + (rng.next() - 0.5) * 4, e.z + side * (e.d / 2 - 1 + rng.next() * 3), 1.15);
    const block = STRIP_BLOCKS.find((l) => e.z > l.north && e.z < l.south)!;
    for (let z = n + 2; z < s - 1; z += 7 + rng.next() * 4) palm(block.west + 3 + rng.next() * 4, z, 1.1);
    for (let z = e.z - e.d / 2 + 1; z < e.z + e.d / 2 - 0.5; z += 1.8) bed(rng.next() < 0.5 ? 'hibiscus' : 'ixora', e.x + e.w / 2 + 1, z, 0.9);
  }

  // The promenade along the cove (the fourth block, where the bay comes up to Bay Road): royal palms in a row along the
  // water side of the walk, benches facing the water between them.
  const cove = STRIP_BLOCKS[3]!;
  for (let z = cove.north + 6, k = 0; z < cove.south - 6; z += 11 + rng.next() * 2, k++) {
    palm(cove.west + 2.2 + (rng.next() - 0.5) * 0.4, z, 1.2);
    if (k % 2) out.benches.push({ x: cove.west + 3.6, z: z + 5.5, yaw: -Math.PI / 2 });
  }

  // A bench either side of each west ramp's landing on the beachwalk, facing the sea, and a bin beside one.
  for (const za of BOARDWALK_ACCESS) {
    for (const side of [-1, 1]) out.benches.push({ x: STRIP_X.dune - 2.6, z: za + side * 4.2, yaw: Math.PI / 2 });
    out.bins.push({ x: STRIP_X.dune - 2.4, z: za + 6.6, yaw: 0 });
  }
  return out;
}
