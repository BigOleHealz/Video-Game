import { createRng } from '../rng';
import { reefSpurs, type ReefSite } from '../reefs';
import { cayBankY } from './cay-bank';
import { spurSection, TURTLE_REEF, TURTLE_SPURS } from './spur-groove';
import { batteryOutside, batteryStand } from './turtle-battery';
import { isleField, isleFieldAt } from '../viaduct-physics';
import { WATER_LEVEL } from '../water';
import { CAY_ISLES, cayBeachWeight, cayInland, cayOutline, TURTLE_ROCKS, type CayDef } from './cays';

/**
 * Turtle Rocks' loose stone (docs/PLAN.md, "Tropical islands"): weathered limestone outcrops broken along the rocky
 * shore, half in the swash, and loose boulders and pitted karst lumps left lying on the rock flats, the saddle and the
 * north lobe. Pure data, the same in every room and client: the client draws each with its scanned rock
 * (client/cays-stones.ts), and the physics stands a box collider in each one tall enough to walk into
 * (`turtleStoneBoxes`), so boats bump the shore's rocks and walkers go round the boulders.
 *
 * Kept clear of the beach, the landing, the trails, the tide pools and the lookouts, so every walk on the key and the way
 * ashore stay open (turtle-rocks.test.ts).
 */

/**
 * Which scanned rock a stone is (client/cays-stones.ts STONE_MODELS, in this order): a jagged grey ledge of beach rock
 * (about 2.4 x 3.2 m, 0.65 m high at scale 1), a cluster of broken blocks (2.5 x 1.2 m, 0.9 m), a single rounded
 * boulder (0.7 x 1.2 m, 0.65 m) and a pitted, holed karst lump (1 x 0.6 m, 0.5 m).
 */
export const StoneKind = { Jagged: 0, Blocks: 1, Boulder: 2, Pitted: 3 } as const;
export type StoneKind = (typeof StoneKind)[keyof typeof StoneKind];

/** Each kind's half extents at scale 1 (m: x, height, z) and its centre's offset on z, from the built models. */
export const STONE_SIZE: readonly { hx: number; h: number; hz: number }[] = [
  { hx: 1.2, h: 0.66, hz: 1.6 },
  { hx: 1.25, h: 0.88, hz: 0.62 },
  { hx: 0.34, h: 0.65, hz: 0.6 },
  { hx: 0.5, h: 0.49, hz: 0.3 },
];

export interface Stone {
  kind: StoneKind;
  x: number;
  /** The model's base (its lowest point) in the world: sunk a little into the ground or the seabed. */
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** On the shore (true) or lying inland. */
  shore: boolean;
}

/** An upright box collider: centre, half extents and its turn about +Y. */
export interface StoneBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

/** Metres kept clear of each trail's centre line, round the landing's root, round a lookout and past a pool's rim. */
const TRAIL_CLEAR = 2.6;
const LANDING_CLEAR = 22;
const SIGHT_CLEAR = 6;
const POOL_CLEAR = 3;
/** Spacing (m) of the shore's outcrops along the coast. */
const SHORE_STEP = 6.5;

const segDist = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const [ex, ez] = [b[0]! - a[0]!, b[1]! - a[1]!];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * ex + (z - a[1]!) * ez) / len2)) : 0;
  return Math.hypot(x - (a[0]! + ex * t), z - (a[1]! + ez * t));
};

/** True if a stone of footprint radius `r` at (x, z) keeps clear of everything walked on and the pools. */
export function stoneClear(c: CayDef, x: number, z: number, r: number): boolean {
  // Nothing on the battery, its levelled pad or the earth bank round it (turtle-battery.ts).
  if (c === TURTLE_ROCKS && (batteryOutside(x, z) < 3 + r || batteryStand(x, z) !== undefined)) return false;
  if (Math.hypot(x - c.landing.x, z - c.landing.z) < LANDING_CLEAR + r) return false;
  for (const t of c.trails) for (let i = 1; i < t.points.length; i++) if (segDist(x, z, t.points[i - 1]!, t.points[i]!) < TRAIL_CLEAR + r) return false;
  for (const s of c.sights) if (!s.sea && Math.hypot(x - s.x, z - s.z) < SIGHT_CLEAR + r) return false;
  for (const p of c.pools) if (Math.hypot(x - p.x, z - p.z) < p.r * 1.3 + POOL_CLEAR + r) return false;
  return true;
}

/** Worked out once per process: a pure function of the key. */
const STONES = new WeakMap<CayDef, readonly Stone[]>();

/** Turtle Rocks' stones. */
export function turtleStones(): readonly Stone[] {
  let s = STONES.get(TURTLE_ROCKS);
  if (!s) STONES.set(TURTLE_ROCKS, (s = planStones(TURTLE_ROCKS)));
  return s;
}

function planStones(c: CayDef): Stone[] {
  const land = CAY_ISLES.find((l) => l.name === c.name)!;
  const field = isleField(land);
  const groundAt = (x: number, z: number) => isleFieldAt(field, x, z) ?? WATER_LEVEL - 2;
  const rng = createRng(c.seed ^ 0x570e);
  const out: Stone[] = [];
  const radius = (kind: StoneKind, scale: number) => Math.hypot(STONE_SIZE[kind]!.hx, STONE_SIZE[kind]!.hz) * scale * 0.8;
  const free = (x: number, z: number, r: number) => out.every((s) => Math.hypot(s.x - x, s.z - z) > (radius(s.kind, s.scale) + r) * 0.75);

  // The shore: walk the coast, an outcrop every few metres where it isn't beach, straddling the waterline.
  const coast = cayOutline(c);
  let next = 0;
  let walked = 0;
  for (let i = 0; i < coast.length; i++) {
    const [ax, az] = coast[i]!;
    const [bx, bz] = coast[(i + 1) % coast.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    for (; next < walked + len; next += SHORE_STEP * (0.75 + rng.next() * 0.5)) {
      const t = (next - walked) / len;
      const [px, pz] = [ax + (bx - ax) * t, az + (bz - az) * t];
      if (cayBeachWeight(c, px, pz) > 0.15) continue;
      // Inland is down the outline's inside: square to the coast, toward rising inland distance.
      const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
      let [nx, nz] = [-tz, tx];
      if (cayInland(c, px + nx, pz + nz) < cayInland(c, px - nx, pz - nz)) [nx, nz] = [-nx, -nz];
      const off = -1.2 + rng.next() * 3.4;
      const [x, z] = [px + nx * off, pz + nz * off];
      const roll = rng.next();
      const kind = roll < 0.55 ? StoneKind.Jagged : roll < 0.85 ? StoneKind.Blocks : StoneKind.Boulder;
      const scale = kind === StoneKind.Jagged ? 1.4 + rng.next() * 1.4 : kind === StoneKind.Blocks ? 1.1 + rng.next() * 0.9 : 1.7 + rng.next() * 1.3;
      const r = radius(kind, scale);
      if (!stoneClear(c, x, z, r) || !free(x, z, r)) continue;
      // Long side along the coast (the jagged ledge is long on z, the blocks on x).
      const along = Math.atan2(-tx, -tz) + (kind === StoneKind.Blocks ? Math.PI / 2 : 0);
      const ground = groundAt(x, z);
      out.push({ kind, x, z, y: ground - STONE_SIZE[kind]!.h * scale * (0.12 + rng.next() * 0.12), yaw: along + (rng.next() - 0.5) * 0.7, scale, shore: true });
    }
    walked += len;
  }

  // Inland: boulders and karst lumps dropped on the bare rock, most on the windward east and over the north lobe.
  const xs = coast.map((p) => p[0]);
  const zs = coast.map((p) => p[1]);
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  let tries = 0;
  let placed = 0;
  while (placed < 26 && tries++ < 900) {
    const x = west + rng.next() * (east - west);
    const z = north + rng.next() * (south - north);
    const inland = cayInland(c, x, z);
    if (inland < 4 || inland > 26) continue;
    // Few on the lee (west) side, behind the beach.
    if (cayBeachWeight(c, x, z) > 0.05 || (x < 2120 && rng.next() < 0.7)) continue;
    const roll = rng.next();
    const kind = roll < 0.45 ? StoneKind.Pitted : roll < 0.8 ? StoneKind.Boulder : StoneKind.Blocks;
    const scale = kind === StoneKind.Pitted ? 1.3 + rng.next() * 1.5 : kind === StoneKind.Boulder ? 1.1 + rng.next() * 1.2 : 0.7 + rng.next() * 0.5;
    const r = radius(kind, scale);
    if (!stoneClear(c, x, z, r) || !free(x, z, r + 1.5)) continue;
    out.push({ kind, x, z, y: groundAt(x, z) - STONE_SIZE[kind]!.h * scale * 0.18, yaw: rng.next() * Math.PI * 2, scale, shore: false });
    placed++;
  }
  // Round each tide pool's rim, a few broken lumps of the shelf, ankle high (no colliders), half in the water.
  for (const p of c.pools) {
    const n = 4 + Math.floor(rng.next() * 3);
    for (let i = 0; i < n; i++) {
      const a = ((i + rng.next() * 0.6) / n) * Math.PI * 2;
      const d = p.r * (0.85 + rng.next() * 0.45);
      const [x, z] = [p.x + Math.cos(a) * d, p.z + Math.sin(a) * d];
      const kind = rng.next() < 0.6 ? StoneKind.Pitted : StoneKind.Jagged;
      const scale = kind === StoneKind.Pitted ? 0.7 + rng.next() * 0.5 : 0.35 + rng.next() * 0.2;
      out.push({ kind, x, z, y: Math.max(groundAt(x, z), p.surface) - STONE_SIZE[kind]!.h * scale * 0.3, yaw: rng.next() * Math.PI * 2, scale, shore: false });
    }
  }
  return out;
}

/** The colliders: a box inside each stone that stands more than knee high over its ground (smaller ones are stepped). */
export function turtleStoneBoxes(): StoneBox[] {
  const land = CAY_ISLES.find((l) => l.name === TURTLE_ROCKS.name)!;
  const field = isleField(land);
  const boxes: StoneBox[] = [];
  for (const s of turtleStones()) {
    const size = STONE_SIZE[s.kind]!;
    const top = s.y + size.h * s.scale;
    const ground = Math.max(isleFieldAt(field, s.x, s.z) ?? WATER_LEVEL, WATER_LEVEL - 0.6);
    if (top - ground < 0.45) continue;
    // A little inside the rock's outline (its corners are ragged), from its sunk base to just under its top.
    const [hx, hz] = [size.hx * s.scale * 0.72, size.hz * s.scale * 0.72];
    const hy = (top - 0.06 - s.y) / 2;
    boxes.push({ x: s.x, y: s.y + hy, z: s.z, hx, hy, hz, yaw: s.yaw });
  }
  return boxes;
}

/**
 * Loose lumps on the snorkel reef (world/spur-groove.ts): broken-off blocks of framework and boulders lying at the foot
 * of the spurs' flanks and out in the grooves, half buried in the sand and crusted over. The spurs themselves are the
 * seabed's relief, not stones. Drawn only (a swimmer passes over them; nothing here is deep enough to walk).
 */
export function turtleReefStones(): readonly Stone[] {
  let s = REEF_STONES.get(TURTLE_ROCKS);
  if (!s) REEF_STONES.set(TURTLE_ROCKS, (s = planReefStones()));
  return s;
}
const REEF_STONES = new WeakMap<CayDef, readonly Stone[]>();

function planReefStones(): Stone[] {
  const rng = createRng(0x5b0e);
  const out: Stone[] = [];
  for (const sp of TURTLE_SPURS) {
    const [ex, ez] = [sp.b[0] - sp.a[0], sp.b[1] - sp.a[1]];
    const len = Math.hypot(ex, ez);
    const [dx, dz] = [ex / len, ez / len];
    for (let d = rng.next() * 4; d < len; d += 4.2 + rng.next() * 3.5) {
      const sec = spurSection(sp, d);
      // At the foot of a flank (fallen off it), or out in the groove.
      const side = rng.next() < 0.5 ? -1 : 1;
      const w = side * (rng.next() < 0.65 ? sec.half * (0.95 + rng.next() * 0.35) : TURTLE_REEF.spurs.gap * (0.35 + rng.next() * 0.25));
      const [x, z] = [sec.x - dz * w, sec.z + dx * w];
      const roll = rng.next();
      // Never the jagged beach rock (its sharp facets read as low-poly under water).
      const kind = roll < 0.45 ? StoneKind.Boulder : roll < 0.75 ? StoneKind.Pitted : StoneKind.Blocks;
      const scale = kind === StoneKind.Blocks ? 0.6 + rng.next() * 0.35 : 0.9 + rng.next() * 0.6;
      const h = STONE_SIZE[kind]!.h * scale;
      // Half buried: a third to two thirds of it under the sand.
      out.push({ kind, x, z, y: cayBankY(x, z) - h * (0.35 + rng.next() * 0.3), yaw: rng.next() * Math.PI * 2, scale, shore: false });
    }
  }
  return out;
}

/** How far (m) the stone-line spurs (reefSpurStones) stand over the sand. */
const SPUR_STONE_RISE = 0.8;

/**
 * A spur-and-groove site's spurs as lines of broken blocks and boulders on the sand, seeded by `seed` (Palm Cay's reef:
 * Turtle Rocks' spurs are the seabed's own relief instead, world/spur-groove.ts).
 */
export function reefSpurStones(site: ReefSite, seed: number): Stone[] {
  const rng = createRng(seed);
  const out: Stone[] = [];
  for (const sp of reefSpurs(site)) {
    const [ex, ez] = [sp.b[0] - sp.a[0], sp.b[1] - sp.a[1]];
    const len = Math.hypot(ex, ez);
    const along = Math.atan2(ex, ez);
    for (let d = 0; d < len; d += 2.8 + rng.next() * 1.4) {
      const side = (rng.next() - 0.5) * 1.4;
      const [x, z] = [sp.a[0] + (ex / len) * d + (ez / len) * side, sp.a[1] + (ez / len) * d - (ex / len) * side];
      // The broken blocks lying along the spur make its ridge, with rounder boulders between (the jagged beach rock's
      // sharp facets read as low-poly under water, so it stays on the shore).
      const blocks = rng.next() < 0.7;
      const kind = blocks ? StoneKind.Blocks : StoneKind.Boulder;
      const scale = blocks ? 1.3 + rng.next() * 0.7 : 1.6 + rng.next() * 0.8;
      // Sunk so its top stands about SPUR_RISE over the sand.
      const top = STONE_SIZE[kind]!.h * scale;
      out.push({ kind, x, z, y: cayBankY(x, z) + SPUR_STONE_RISE * (0.85 + rng.next() * 0.3) - top, yaw: along + (blocks ? Math.PI / 2 : 0) + (rng.next() - 0.5) * 0.6, scale, shore: false });
    }
  }
  return out;
}
