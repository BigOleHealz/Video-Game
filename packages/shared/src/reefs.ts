import { createRng } from './rng';
import { onLandOrWall, outsideShelf, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import { spurLines, spurRelief, spurSection, TURTLE_REEF, type ReefSpur, type SpurLayout } from './world/spur-groove';


/**
 * The bay's reefs, as Biscayne Bay and the upper Keys have them: patch reefs on the sand out in the clearer
 * northern water, the East Quay reef off the marina, an old wooden wreck, and silty rubble with sponges in the
 * murk off the city. Sea grass carpets the shelves round the islands.
 *
 * Only the client draws any of it (nothing here collides yet), but the placement is a pure function of the lands
 * so every client puts every coral head in the same place, and a later collision pass can use the same pieces.
 */

/** What a reef piece is. The scans are photogrammetry of real Caribbean corals; the rest are built in code. */
export const CoralKind = {
  BrainCoral: 0,
  BoulderStar: 1,
  LobedStar: 2,
  Elkhorn: 3,
  /** Not placed (its thin leaves didn't survive simplification); the id stays so the others keep theirs. */
  Lettuce: 4,
  BarrelSponge: 5,
  /** Code-built: a purple sea fan (Gorgonia), a sea rod or plume, and a staghorn thicket. */
  SeaFan: 6,
  SeaRod: 7,
  Staghorn: 8,
  /** A tube sponge cluster (code-built). */
  TubeSponge: 9,
} as const;
export type CoralKind = (typeof CoralKind)[keyof typeof CoralKind];
export const CORAL_KINDS = 10;

/** How a site is dressed: a living reef, or silt and rubble by the city where only sponges and sea rods do well. */
export type ReefStyle = 'reef' | 'rubble';

export interface ReefSite {
  name: string;
  x: number;
  z: number;
  radius: number;
  style: ReefStyle;
  /** Pieces scattered over the site (before any land or treasure clearance). */
  pieces: number;
  /** A shallow snorkelling reef (Turtle Rocks): no shark schools gather over it. */
  snorkel?: boolean;
  /**
   * Spur-and-groove: the reef grows on `count` ridges of reef framework running `yaw` (toward the shore), `gap` metres
   * apart and about `length` long, with sand grooves between. The ridges are the seabed's own relief (world/spur-groove.ts,
   * drawn by client/reef/spur-ground.ts). The pieces crown the spurs, the crest's mix (elkhorn stands and big brain and
   * star heads) rather than the patch reefs', with a few sponges and rods down in the grooves.
   */
  spurs?: SpurLayout;
}

export const REEF_SITES: readonly ReefSite[] = [
  // Off the marina, where the treasure lies and the spearfishing schools loop (shared/reef.ts REEF).
  { name: 'East Quay reef', x: 115, z: -448, radius: 27, style: 'reef', pieces: 190 },
  { name: 'North Bar', x: -150, z: -482, radius: 22, style: 'reef', pieces: 130 },
  { name: 'West Ledge', x: -208, z: -420, radius: 18, style: 'reef', pieces: 95 },
  { name: 'Sand Key patch', x: 192, z: -338, radius: 20, style: 'reef', pieces: 110 },
  { name: 'East Patch', x: 205, z: -212, radius: 16, style: 'reef', pieces: 80 },
  { name: 'City rubble', x: 112, z: 28, radius: 18, style: 'rubble', pieces: 40 },
  // Turtle Rocks' snorkel reef, 2.5 to 4 m down on its flat off the small lobe (world/cay-bank.ts CAY_FLATS).
  // Unlike the bay's patch reefs it's spur-and-groove, as a shallow fore-reef off an exposed rock is: limestone spurs
  // running in toward the small lobe's shore, crowned with elkhorn and big heads, sand grooves between them leading
  // a swimmer back to land.
  { name: 'Turtle Rocks reef', x: TURTLE_REEF.x, z: TURTLE_REEF.z, radius: 24, style: 'reef', pieces: 160, snorkel: true, spurs: TURTLE_REEF.spurs },
  // Palm Cay's snorkel reef, on its flat off the north horn's outer shore (world/cay-bank.ts CAY_FLATS), below the tide
  // pools: spurs running south in to the ironshore, swum to from the pools' spur trail. Keep it after Turtle Rocks reef
  // (turtle-rocks.ts finds that one as the first snorkel site with spurs).
  { name: 'Palm Cay reef', x: 1062, z: -490, radius: 19, style: 'reef', pieces: 105, snorkel: true, spurs: { count: 4, yaw: Math.PI / 2, gap: 8, length: 26 } },
  // Coral heads in Palm Cay's cove, on its sand flat a couple of metres down, off the landing's beach and clear of the
  // boats' way in to the jetty: brain and star heads and sea fans, a first look at a reef for a swimmer off the beach.
  { name: 'Palm Cay cove heads', x: 1030, z: -354, radius: 17, style: 'reef', pieces: 42, snorkel: true },
];

/** A wreck on the sand: which model, where, and which way its bow points. */
export interface Wreck {
  model: 'wooden-wreck';
  x: number;
  z: number;
  yaw: number;
}
export const WRECKS: readonly Wreck[] = [{ model: 'wooden-wreck', x: 196, z: -392, yaw: 0.62 }];

/** One placed piece. `y` is the seabed under it; `tilt` leans it (radians) about the axis at `tiltYaw`. */
export interface ReefPiece {
  kind: CoralKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  tilt: number;
  tiltYaw: number;
  /** Which site it belongs to (index into REEF_SITES). */
  site: number;
}

/** Odds of each kind on a living reef and on city rubble (weights, by CoralKind). */
const REEF_MIX: readonly number[] = [10, 9, 9, 8, 0, 6, 18, 20, 12, 8];
/** A spur-and-groove crest: elkhorn stands and big brain and star heads, with sea fans and rods, a few sponges. */
const CREST_MIX: readonly number[] = [12, 11, 6, 22, 0, 4, 7, 9, 7, 4];

/** What grows down in a spur-and-groove reef's grooves: a few sponges, rods and small heads on the rubble. */
const GROOVE_MIX: readonly number[] = [3, 2, 2, 0, 0, 4, 2, 8, 0, 6];

/** How far over the groove sand the spurs stand at (x, z) (world/spur-groove.ts spurRelief): 0 in the grooves. */
export function spurRise(spurs: readonly ReefSpur[], x: number, z: number): number {
  return spurRelief(spurs, x, z);
}

/** A site's spurs (world/spur-groove.ts), none for a patch reef. */
export function reefSpurs(site: ReefSite): ReefSpur[] {
  return site.spurs ? spurLines(site.x, site.z, site.spurs) : [];
}
const RUBBLE_MIX: readonly number[] = [0, 3, 2, 0, 0, 7, 0, 10, 0, 9];

/** Size ranges by kind (multipliers on the model's own scale). */
const SCALE: readonly [number, number][] = [
  [1.1, 2.0],
  [0.9, 1.9],
  [0.9, 1.7],
  [0.8, 1.4],
  [0.8, 1.4],
  [0.7, 1.2],
  [1.0, 1.9],
  [1.0, 1.8],
  [0.8, 1.4],
  [0.6, 1.2],
];

/** Fan-shaped pieces face the current (across it), as real sea fans do. The bay's current sets north-north-east. */
export const CURRENT_YAW = 0.35;

function pick(weights: readonly number[], r: number): CoralKind {
  const total = weights.reduce((a, b) => a + b, 0);
  let t = r * total;
  for (let k = 0; k < weights.length; k++) {
    t -= weights[k]!;
    if (t < 0) return k as CoralKind;
  }
  return (weights.length - 1) as CoralKind;
}

/**
 * Every reef piece in the bay. Pieces cluster (a reef is heads and gaps of sand, not an even scatter), keep off land
 * and seawalls, and keep `clear` metres from any point in `avoid` (the treasure spots, so a chest is never inside a
 * coral head).
 */
export function reefPieces(lands: readonly Land[], avoid: readonly { x: number; z: number }[] = [], clear = 1.6): ReefPiece[] {
  const out: ReefPiece[] = [];
  REEF_SITES.forEach((site, s) => {
    const rng = createRng(0x5eef + s * 7919);
    if (site.spurs) {
      spurPieces(lands, site, s, avoid, clear, out);
      return;
    }
    const mix = site.style === 'reef' ? REEF_MIX : RUBBLE_MIX;
    // A few clump centres; each piece falls near one of them.
    const clumps = Array.from({ length: Math.max(3, Math.round(site.pieces / 12)) }, () => {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * site.radius * 0.85;
      return { x: site.x + Math.cos(a) * r, z: site.z + Math.sin(a) * r };
    });
    for (let i = 0; i < site.pieces; i++) {
      const c = clumps[rng.int(0, clumps.length)]!;
      const a = rng.next() * Math.PI * 2;
      const r = Math.pow(rng.next(), 0.8) * site.radius * 0.3;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      const kind = pick(mix, rng.next());
      const yawR = rng.next();
      const scaleR = rng.next();
      const tiltR = rng.next();
      const tiltYaw = rng.next() * Math.PI * 2;
      if (onLandOrWall(lands, x, z, 3)) continue;
      if (avoid.some((p) => Math.hypot(p.x - x, p.z - z) < clear)) continue;
      const y = seabedY(lands, x, z);
      if (WATER_LEVEL - y < 2) continue;
      const [lo, hi] = SCALE[kind]!;
      const fan = kind === CoralKind.SeaFan;
      out.push({
        kind,
        x,
        y,
        z,
        // Fans face across the current, give or take; everything else any way round.
        yaw: fan ? CURRENT_YAW + Math.PI / 2 + (yawR - 0.5) * 0.7 : yawR * Math.PI * 2,
        scale: lo + (hi - lo) * scaleR,
        tilt: fan ? tiltR * 0.15 : tiltR * 0.12,
        tiltYaw,
        site: s,
      });
    }
  });
  return out;
}

/** How far (m) a spur reef's pieces are let into the rock under them, so none stands on a point. */
export const SPUR_PIECE_SINK = 0.05;

/**
 * A spur-and-groove site's pieces: most crowning the spurs (densest along the crest, fewer down the flanks, leaning out
 * with the slope there), none in a spur's gaps, and a few small sponges, rods and heads down in the grooves.
 */
function spurPieces(lands: readonly Land[], site: ReefSite, s: number, avoid: readonly { x: number; z: number }[], clear: number, out: ReefPiece[]): void {
  const rng = createRng(0x5eef + s * 7919);
  const spurs = reefSpurs(site);
  const lens = spurs.map((sp) => Math.hypot(sp.b[0] - sp.a[0], sp.b[1] - sp.a[1]));
  const total = lens.reduce((a, b) => a + b, 0);
  for (let n = 0; n < site.pieces; n++) {
    const groove = rng.next() < 0.14;
    // A spur by its length, and a place along it where it stands (re-picked a few times past its gaps and broken ends).
    let k = 0;
    let sec = spurSection(spurs[0]!, 0);
    for (let tries = 0; tries < 6; tries++) {
      let t = rng.next() * total;
      k = 0;
      while (k < spurs.length - 1 && t > lens[k]!) t -= lens[k++]!;
      sec = spurSection(spurs[k]!, rng.next() * lens[k]!);
      if (sec.height > SPUR_RISE_GROW) break;
    }
    const sp = spurs[k]!;
    const [dx, dz] = [(sp.b[0] - sp.a[0]) / lens[k]!, (sp.b[1] - sp.a[1]) / lens[k]!];
    const side = rng.next() < 0.5 ? -1 : 1;
    let x: number;
    let z: number;
    let out01: number;
    if (groove) {
      // Halfway to the next spur over (or out past the last one's flank), give or take a metre.
      const gap = site.spurs!.gap;
      const w = (gap / 2) * side + (rng.next() - 0.5) * 2;
      x = sec.x - dz * w;
      z = sec.z + dx * w;
      out01 = 0;
    } else {
      // Crest-heavy: most pieces near the crest line, some out on the flanks.
      out01 = Math.pow(rng.next(), 1.7) * 0.95;
      const w = side * out01 * sec.half;
      x = sec.x - dz * w;
      z = sec.z + dx * w;
    }
    const kind = pick(groove ? GROOVE_MIX : CREST_MIX, rng.next());
    const yawR = rng.next();
    const scaleR = rng.next();
    const tiltR = rng.next();
    if (onLandOrWall(lands, x, z, 3)) continue;
    if (avoid.some((p) => Math.hypot(p.x - x, p.z - z) < clear)) continue;
    const floor = seabedY(lands, x, z);
    if (WATER_LEVEL - floor < 2) continue;
    // Out on a flank a piece leans out with the slope (the top toward the groove).
    const [ox, oz] = [-dz * side, dx * side];
    const flank = smoothstep01((out01 - 0.45) / 0.45);
    const [lo, hi] = SCALE[kind]!;
    const fan = kind === CoralKind.SeaFan;
    out.push({
      kind,
      x,
      y: floor - SPUR_PIECE_SINK,
      z,
      // Fans face across the surge (along the spur, which runs into the swell), give or take.
      yaw: fan ? Math.atan2(dx, dz) + (yawR - 0.5) * 0.6 : yawR * Math.PI * 2,
      scale: (lo + (hi - lo) * scaleR) * (groove ? 0.7 : 1),
      tilt: (fan ? tiltR * 0.15 : tiltR * 0.12) + flank * 0.45,
      tiltYaw: flank > 0 ? Math.atan2(-ox, oz) : tiltR * Math.PI * 2,
      site: s,
    });
  }
}

/** How high (m) a spur must stand at a place for the crest's corals to grow there (not in its gaps). */
const SPUR_RISE_GROW = 0.6;

const smoothstep01 = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/** How far past the plateau's edge (m) the water takes to clear to open ocean. */
export const OCEAN_CLEARS = 120;

/**
 * How clear the water is at (x, z), 0 (silty green, a few metres' visibility) to 1 (blue, thirty-odd metres).
 * Murky off the city and the mainland (the south of the bay), clearing northward, and clearest over the reefs and
 * out in the open sea past the plateau.
 */
export function waterClarity(x: number, z: number): number {
  const north = Math.min(1, Math.max(0, (-z - 40) / 300));
  let reef = 0;
  for (const s of REEF_SITES) {
    if (s.style !== 'reef') continue;
    const d = Math.hypot(s.x - x, s.z - z) - s.radius;
    reef = Math.max(reef, 1 - Math.min(1, Math.max(0, d / 60)));
  }
  // Past the plateau's edge the open sea is ocean-clear, whichever side of the islands.
  const ocean = Math.min(1, outsideShelf(x, z) / OCEAN_CLEARS);
  const c = north * 0.75 + reef * 0.35 + ocean;
  return Math.min(1, Math.max(0, c));
}

/** How thickly sea grass grows at this seabed depth, 0..1: a carpet on the shelves, thinning past 5.5 m. */
export function grassDensity(depth: number): number {
  if (depth < 1.2) return 0;
  if (depth < 2) return (depth - 1.2) / 0.8;
  if (depth < 5.5) return 1;
  if (depth < 7.5) return 1 - ((depth - 5.5) / 2) * 0.8;
  // Out on the bay floor, thinner meadows (shoal grass and Halophila go deeper than turtle grass); down past the
  // drop-off, fewer and fewer as the light goes.
  if (depth < 12) return 0.32;
  return Math.max(0.06, 0.32 - ((depth - 12) / 14) * 0.26);
}
