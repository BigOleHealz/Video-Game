import { WATER_LEVEL } from '../water';
import { SUNBREAK_BOUNDS, SUNBREAK_POOLS, SUNBREAK_SKYLIGHT, sunbreakCache, sunbreakColumn, sunbreakDark, sunbreakLayout, sunbreakPlan } from './sunbreak';
import { sunbreakFlood, sunbreakFloodBore } from './sunbreak-flood';

/*
 * What stands in the Sunbreak Caves besides the bare rock, all through the labyrinth (the hand-drawn front and the
 * generated maze alike) and down in the flooded level:
 *
 * - From the roof: stalactites (clustered by the walls and over the rooms), soda straws (thin hollow ones, in bunches),
 *   and tree roots that have found their way down through the thin rock round the skylights and the ramps.
 * - On the floor: stalagmites under the drips by the walls, the odd column where a stalactite and a stalagmite have met
 *   in a room, flowstone at the walls' feet, limestone blocks fallen from the roof (breakdown), rubble and grit,
 *   calcite crystal pockets in the dark dead ends and chambers far from daylight, and driftwood the sea has washed into
 *   the wading galleries near the ways in.
 * - Under water, in the flooded caverns: drowned stalactites and stalagmites (they grew when the sea stood lower, as in
 *   a real cenote), and the diving guideline tied off along the tunnels.
 *
 * Seeded and pure (a jittered grid, one roll per cell from the cell's own hash), so every client draws the same caves
 * and the server's physics blocks the same stones. Built once and kept as a lookup table, bucketed for area queries.
 *
 * Kept out of the way: no stalactite or root comes lower than WALK_HEAD over the floor where anyone walks (only near
 * the walls do they hang lower), and anything solid lies only against the walls (or, a column, well off every way
 * through a room), never in a pool, under the skylight's patch or in front of the cache.
 */

export type SunbreakPropKind = 'stalactite' | 'flowstone' | 'block' | 'stalagmite' | 'straw' | 'rubble' | 'crystal' | 'roots' | 'driftwood';

export const SUNBREAK_PROP_KINDS: readonly SunbreakPropKind[] = ['stalactite', 'flowstone', 'block', 'stalagmite', 'straw', 'rubble', 'crystal', 'roots', 'driftwood'];

export interface SunbreakProp {
  kind: SunbreakPropKind;
  x: number;
  /** Where the model's origin goes: a hanging one's base (its top, in the roof), anything else's foot. */
  y: number;
  z: number;
  yaw: number;
  /** Uniform scale over the model's own size (see the sizes below). */
  scale: number;
  /** Extra stretch along y (stalactites thin and long, blocks squat). */
  stretch: number;
  /** Down in the flooded level (drawn only from there). */
  drowned?: boolean;
}

/** The headroom kept clear of stalactite and root tips (m over the floor) away from the walls. */
export const WALK_HEAD = 2.15;
/** Model sizes (m, before scale): the stalactite's length, the flowstone's, block's and stalagmite's half extents. */
const STALACTITE_LENGTH = 1;
export const SUNBREAK_BLOCK_HALF = { x: 0.74, y: 0.25, z: 0.8 } as const;
export const SUNBREAK_FLOWSTONE_HALF = { x: 0.52, y: 0.39, z: 0.74 } as const;
/** The stalagmite model: 1 m tall, about 0.46 m across at its foot. */
export const SUNBREAK_STALAGMITE_HALF = { x: 0.17, y: 0.5, z: 0.17 } as const;

const SEED = 0x5b13;
/** The jittered grid the props are rolled on (m), and the buckets they're kept in for area queries. */
const CELL = 1.05;
const BUCKET = 16;

/** A hash of a grid cell, as a seeded generator's first state (so every cell rolls the same anywhere). */
function cellRng(i: number, k: number, salt = 0): () => number {
  let a = (Math.imul(i, 0x27d4eb2d) ^ Math.imul(k, 0x165667b1) ^ Math.imul(SEED + salt, 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which way is out of the rock at (x, z): the plan's wall distance falls toward the void. */
function inward(x: number, z: number): number {
  const e = 0.3;
  const gx = sunbreakPlan(x + e, z).wall - sunbreakPlan(x - e, z).wall;
  const gz = sunbreakPlan(x, z + e).wall - sunbreakPlan(x, z - e).wall;
  // Facing -gradient (toward the void): yaw such that the model's +z points that way.
  return Math.atan2(-gx, -gz);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.min(1, Math.max(0, ((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(px - ax - ex * t, pz - az - ez * t);
}

/** How far (x, z) is from every way through (the plan's edges' centre lines). */
function offPath(x: number, z: number): number {
  const l = sunbreakLayout();
  let best = Infinity;
  for (const [a, b] of l.edges) {
    const na = l.nodes[a]!;
    const nb = l.nodes[b]!;
    if (Math.abs(na.x - x) > 30 && Math.abs(nb.x - x) > 30) continue;
    best = Math.min(best, segDist(x, z, na.x, na.z, nb.x, nb.z));
  }
  return best;
}

const clearOf = (x: number, z: number): boolean => {
  for (const p of SUNBREAK_POOLS) if (Math.hypot(x - p.x, z - p.z) < p.r + 0.9) return false;
  if (Math.hypot(x - SUNBREAK_SKYLIGHT.x, z - SUNBREAK_SKYLIGHT.z) < SUNBREAK_SKYLIGHT.r + 1) return false;
  const cache = sunbreakCache();
  if (Math.hypot(x - cache.x, z - cache.z) < 2.8) return false;
  for (const f of sunbreakFinds()) if (!f.drowned && Math.hypot(x - f.x, z - f.z) < 1.6) return false;
  for (const s of sunbreakFlood().sumps) if (Math.hypot(x - s.x, z - s.z) < s.rim + 0.8) return false;
  return true;
};

/** How near (m) the nearest skylight's edge is, and the nearest way in (both as the crow flies). */
function lightNear(x: number, z: number): { sky: number; entrance: number } {
  const l = sunbreakLayout();
  let sky = Infinity;
  let entrance = Infinity;
  for (const s of l.skylights) sky = Math.min(sky, Math.hypot(x - s.x, z - s.z) - s.r);
  for (const e of l.entrances) entrance = Math.min(entrance, Math.hypot(x - e.x, z - e.z));
  return { sky, entrance };
}

interface Table {
  ground: (x: number, z: number) => number;
  props: SunbreakProp[];
  buckets: Map<number, SunbreakProp[]>;
}

let cached: Table | null = null;

const bucketKey = (x: number, z: number): number => Math.floor((z - SUNBREAK_BOUNDS.z0) / BUCKET) * 1024 + Math.floor((x - SUNBREAK_BOUNDS.x0) / BUCKET);

/** The dry labyrinth's props in grid cell (i, k), pushed onto `out`. */
function rollCell(i: number, k: number, ground: (x: number, z: number) => number, deadEnds: Set<number>, out: SunbreakProp[]): void {
  const b = SUNBREAK_BOUNDS;
  const r = cellRng(i, k);
  const px = b.x0 + (i + r()) * CELL;
  const pz = b.z0 + (k + r()) * CELL;
  const [roll, size, turn, roll2, size2] = [r(), r(), r() * Math.PI * 2, r(), r()];
  const p = sunbreakPlan(px, pz);
  if (!(p.wall < -0.25)) return;
  const g = ground(px, pz);
  const c = sunbreakColumn(px, pz, g);
  if (!c.inside || c.open || !Number.isFinite(c.roof)) return;
  // Down a sump's funnel: nothing.
  if (p.dip < p.floor - 0.05) return;
  const height = c.roof - c.floor;
  if (height < 1.2) return;
  const nearWall = p.wall > -1.4;
  const room = p.r >= 3;
  const wet = c.floor < WATER_LEVEL + 0.08;
  const light = lightNear(px, pz);
  const thin = g - c.roof;
  // Headroom left for anything hanging: long ones only against the walls of the wide rooms; elsewhere every tip
  // keeps clear of a walker's head.
  const hangRoom = nearWall && room && p.wall > -1 ? height - 0.9 : p.wall > (room ? -0.5 : -0.3) ? height - 1.4 : height - WALK_HEAD;

  // --- From the roof.
  // Roots: where the rock overhead is thin (by the skylights and the ramps) tree roots come through and hang.
  const rooty = light.sky < 3.2 || (thin < 1.5 && light.entrance < 16);
  let hung = false;
  if (rooty && roll < 0.24) {
    // Thin and long: a hank of fine roots trailing down, not a clump.
    const len = Math.min(0.8 + size * 1.6, hangRoom + 0.35);
    if (len > 0.5) {
      const scale = 0.24 + size2 * 0.2;
      out.push({ kind: 'roots', x: px, y: c.roof + 0.15, z: pz, yaw: turn, scale, stretch: len / 0.64 / scale });
      hung = true;
    }
  }
  // Stalactites: thickest in clusters near the walls and over the rooms, few in the passages' crowns (and fewer where
  // daylight and roots get in, the rock there is younger and crumbling).
  const stalChance = (nearWall ? (room ? 0.4 : 0.32) : room ? 0.15 : 0.08) * (rooty ? 0.5 : 1);
  if (!hung && roll < stalChance) {
    const len = Math.min(0.25 + size * size * 1.3, hangRoom);
    if (len > 0.18) {
      const scale = 0.32 + size * 0.38;
      // The base sunk 0.3 m into the roof's knobbly surface so no gap shows where it meets the rock.
      out.push({ kind: 'stalactite', x: px, y: c.roof + 0.3, z: pz, yaw: turn, scale, stretch: (len + 0.3) / STALACTITE_LENGTH / scale });
      hung = true;
      // Under a drip by a room's wall a stalagmite grows to meet it (dry floor, clear of the ways through).
      if (nearWall && p.wall > -1.1 && roll2 < 0.55 && clearOf(px, pz) && offPath(px, pz) > 1.0 + 0.2 * (0.5 + size2 * 0.7)) {
        const gap = height - len;
        const tall = Math.min(0.25 + size2 * 1.1, gap - 0.15);
        if (tall > 0.2) out.push({ kind: 'stalagmite', x: px, y: c.floor - 0.06, z: pz, yaw: turn + 1.3, scale: 0.5 + size2 * 0.7, stretch: (tall + 0.06) / (0.5 + size2 * 0.7) });
      }
    }
  }
  // Soda straws: thin hollow stalactites, a bunch of them a few centimetres apart.
  if (!hung && roll > 0.86 && !rooty) {
    const n = 3 + Math.floor(size * 6);
    for (let s = 0; s < n; s++) {
      const a = r() * Math.PI * 2;
      const d = r() * 0.35;
      const len = Math.min(0.12 + r() * 0.45, hangRoom);
      if (len < 0.08) continue;
      const scale = 0.07 + r() * 0.04;
      out.push({ kind: 'straw', x: px + Math.cos(a) * d, y: c.roof + 0.12, z: pz + Math.sin(a) * d, yaw: r() * 6.28, scale, stretch: (len + 0.12) / scale });
    }
  }

  // --- On the floor (never in a pool, the skylight's patch, a sump's funnel or in front of the cache).
  if (!clearOf(px, pz)) return;
  // A column: where a stalactite and a stalagmite have met, in the middle of a room, well off every way through.
  if (room && p.wall < -1.8 && roll2 > 0.965 && height < 4.2 && offPath(px, pz) > 1.6) {
    const scale = 0.9 + size2 * 0.6;
    const low = height * (0.5 + size * 0.15);
    out.push({ kind: 'stalagmite', x: px, y: c.floor - 0.08, z: pz, yaw: turn, scale, stretch: (low + 0.08) / scale });
    const top = height - low + 0.45;
    out.push({ kind: 'stalactite', x: px, y: c.roof + 0.3, z: pz, yaw: turn + 2, scale: scale * 0.85, stretch: (top + 0.3) / (scale * 0.85) });
    return;
  }
  // Calcite crystals in the dark: dead ends' alcoves and chambers far from any daylight, against the walls.
  const deep = Math.min(light.sky, light.entrance - 9) > 14;
  if (deep && nearWall && p.wall > -0.9 && !wet && roll2 < (deadEnds.has(nearestNode(px, pz)) || room ? 0.16 : 0.03)) {
    out.push({ kind: 'crystal', x: px, y: c.floor - 0.05, z: pz, yaw: inward(px, pz), scale: 0.7 + size * 0.9, stretch: 0.8 + size2 * 0.6 });
    return;
  }
  // Driftwood the sea has carried into the wading galleries by the ways in.
  if (wet && c.floor > WATER_LEVEL - 0.7 && light.entrance < 30 && p.wall > -1.3 && roll2 > 0.975) {
    out.push({ kind: 'driftwood', x: px, y: c.floor - 0.12, z: pz, yaw: turn, scale: 0.55 + size * 0.5, stretch: 1 });
    return;
  }
  const wide = room || p.r >= 1.8;
  // Fallen blocks (breakdown) along the rooms' walls, and more where the roof is thin (by daylight).
  if (room && p.wall < -0.9 && p.wall > -1.8 && roll2 > (rooty ? 0.6 : 0.75) && offPath(px, pz) > 1.0 + 0.8 * (0.55 + size * 0.6)) {
    out.push({ kind: 'block', x: px, y: c.floor - 0.12, z: pz, yaw: turn, scale: 0.55 + size * 0.6, stretch: 0.9 + size2 * 0.5 });
    return;
  }
  // Flowstone at the foot of the walls.
  if (wide && p.wall >= (room ? -0.9 : -0.5) && roll2 > (room ? 0.68 : 0.8) && offPath(px, pz) > 1.0 + 0.75 * (0.9 + size * 0.7)) {
    out.push({ kind: 'flowstone', x: px, y: c.floor - 0.1, z: pz, yaw: inward(px, pz), scale: 0.9 + size * 0.7, stretch: 1.1 + size2 * 0.6 });
    return;
  }
  // Rubble: fist- to knee-sized stones, thickest at the walls' feet and under thin roof.
  const rubble = (nearWall ? 0.5 : 0.14) * (rooty ? 1.6 : 1);
  if (roll2 < rubble) {
    const n = 1 + Math.floor(size * 3);
    for (let s = 0; s < n; s++) {
      const a = r() * Math.PI * 2;
      const d = r() * 0.5;
      const [x, z] = [px + Math.cos(a) * d, pz + Math.sin(a) * d];
      const q = sunbreakPlan(x, z);
      if (!(q.wall < -0.15)) continue;
      // Away from the walls only small grit, so nobody trips on what can't be walked through.
      const big = q.wall > -0.9 ? 0.32 : 0.14;
      out.push({ kind: 'rubble', x, y: Math.min(q.floor, q.dip) - 0.03, z, yaw: r() * 6.28, scale: 0.06 + r() * big, stretch: 0.6 + r() * 0.5 });
    }
  }
}

/** The labyrinth's node nearest (x, z). */
function nearestNode(x: number, z: number): number {
  const l = sunbreakLayout();
  let best = -1;
  let bd = Infinity;
  l.nodes.forEach((n, i) => {
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** The flooded level's water's edge straight up or down from (x, y, z) (the first point the bore turns to rock). */
function floodEdge(x: number, y: number, z: number, dir: 1 | -1, max = 20): number | undefined {
  let last = y;
  for (let t = 0.15; t <= max; t += 0.15) {
    const yy = y + dir * t;
    if (sunbreakFloodBore(x, yy, z) > 0) {
      // Halve back onto the surface.
      let [a, b] = [last, yy];
      for (let s = 0; s < 5; s++) {
        const m = (a + b) / 2;
        if (sunbreakFloodBore(x, m, z) > 0) b = m;
        else a = m;
      }
      return (a + b) / 2;
    }
    last = yy;
  }
  return undefined;
}

/** The flooded caverns' drowned stalactites and stalagmites (their lobes' roofs and floors). */
function drownedProps(out: SunbreakProp[]): void {
  const f = sunbreakFlood();
  const pocketAt = (x: number, z: number) => f.pockets.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 1.5);
  f.lobes.forEach((lobe, li) => {
    // The domes over the air pockets keep bare rock.
    if (lobe.ry < 7) return;
    const n = Math.round(lobe.rx * lobe.rx * 0.5);
    const r = cellRng(li, 7, 99);
    for (let s = 0; s < n; s++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * lobe.rx * 0.92;
      const [x, z] = [lobe.x + Math.cos(a) * d, lobe.z + Math.sin(a) * d];
      const [roll, size, turn] = [r(), r(), r() * Math.PI * 2];
      if (pocketAt(x, z)) continue;
      const y0 = lobe.y;
      if (sunbreakFloodBore(x, y0, z) > -0.4) continue;
      const roof = floodEdge(x, y0, z, 1);
      const floor = floodEdge(x, y0, z, -1);
      if (roof === undefined || floor === undefined) continue;
      const gap = roof - floor;
      if (gap < 2) continue;
      if (roll < 0.55) {
        // Long drowned stalactites under the roof: a diver swims among them.
        const scale = 0.4 + size * 0.6;
        const len = Math.min(0.5 + size * size * 3.5, gap * 0.45);
        out.push({ kind: 'stalactite', x, y: roof + 0.35, z, yaw: turn, scale, stretch: (len + 0.35) / scale, drowned: true });
      } else if (roll < 0.85) {
        const scale = 0.6 + size * 0.9;
        const tall = Math.min(0.4 + size * 2.4, gap * 0.4);
        out.push({ kind: 'stalagmite', x, y: floor - 0.1, z, yaw: turn, scale, stretch: (tall + 0.1) / scale, drowned: true });
      } else {
        out.push({ kind: 'block', x, y: floor - 0.2, z, yaw: turn, scale: 0.8 + size * 1.1, stretch: 0.8 + r() * 0.6, drowned: true });
      }
    }
  });
}

/**
 * Every prop in the caves over the key's natural ground (built once per ground function, a pure lookup table): the dry
 * labyrinth's and the flooded caverns' (`drowned`).
 */
export function sunbreakProps(ground: (x: number, z: number) => number): readonly SunbreakProp[] {
  return table(ground).props;
}

function table(ground: (x: number, z: number) => number): Table {
  if (cached && cached.ground === ground) return cached;
  const out: SunbreakProp[] = [];
  const b = SUNBREAK_BOUNDS;
  const deadEnds = new Set(sunbreakLayout().deadEnds);
  const ni = Math.ceil((b.x1 - b.x0) / CELL);
  const nk = Math.ceil((b.z1 - b.z0) / CELL);
  for (let k = 0; k < nk; k++) for (let i = 0; i < ni; i++) rollCell(i, k, ground, deadEnds, out);
  drownedProps(out);
  const buckets = new Map<number, SunbreakProp[]>();
  for (const p of out) {
    const key = bucketKey(p.x, p.z);
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(p);
  }
  cached = { ground, props: out, buckets };
  return cached;
}

/** The props whose foot or base lies in the box (x0..x1, z0..z1). */
export function sunbreakPropsIn(ground: (x: number, z: number) => number, x0: number, z0: number, x1: number, z1: number): SunbreakProp[] {
  const t = table(ground);
  const out: SunbreakProp[] = [];
  const b = SUNBREAK_BOUNDS;
  const [i0, i1] = [Math.floor((x0 - b.x0) / BUCKET), Math.floor((x1 - b.x0) / BUCKET)];
  const [k0, k1] = [Math.floor((z0 - b.z0) / BUCKET), Math.floor((z1 - b.z0) / BUCKET)];
  for (let k = k0; k <= k1; k++) {
    for (let i = i0; i <= i1; i++) {
      for (const p of t.buckets.get(k * 1024 + i) ?? []) if (p.x >= x0 && p.x < x1 && p.z >= z0 && p.z < z1) out.push(p);
    }
  }
  return out;
}

export interface SunbreakPropBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

/** A solid prop's box for the physics (fallen blocks, flowstone and stalagmites), or null for one walkers pass. */
export function sunbreakPropBox(p: SunbreakProp): SunbreakPropBox | null {
  if (p.kind !== 'block' && p.kind !== 'flowstone' && p.kind !== 'stalagmite') return null;
  const h = p.kind === 'block' ? SUNBREAK_BLOCK_HALF : p.kind === 'flowstone' ? SUNBREAK_FLOWSTONE_HALF : SUNBREAK_STALAGMITE_HALF;
  // A little inside the drawn rock, so walkers brush against the stone rather than an invisible box.
  const hx = h.x * p.scale * 0.85;
  const hy = h.y * p.scale * p.stretch;
  const hz = h.z * p.scale * 0.85;
  return { x: p.x, y: p.y + hy, z: p.z, hx, hy, hz, yaw: p.yaw };
}

/** The solid props as boxes for the physics: centre, half extents and yaw (all of them, or those in a box). */
export function sunbreakPropBoxes(ground: (x: number, z: number) => number, area?: { x0: number; z0: number; x1: number; z1: number }): SunbreakPropBox[] {
  const list = area ? sunbreakPropsIn(ground, area.x0, area.z0, area.x1, area.z1) : sunbreakProps(ground);
  const out: SunbreakPropBox[] = [];
  for (const p of list) {
    const box = sunbreakPropBox(p);
    if (box) out.push(box);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Finds: things to discover off the beaten track

export interface SunbreakFind {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Down in the flooded level (a diver's find). */
  drowned: boolean;
}

let finds: SunbreakFind[] | null = null;

/**
 * Where the caves hide their finds, besides the cache: the dry maze's dead ends farthest by path from every way in (each
 * a few dead ends apart), and the flooded level's dead-end side passages. A find sits at the end of its alcove or
 * passage, on the floor. Pure: the server pays them out, the client draws them.
 */
export function sunbreakFinds(): readonly SunbreakFind[] {
  if (finds) return finds;
  const l = sunbreakLayout();
  const out: SunbreakFind[] = [];
  // Path distance (by the plan's edges) from every way in.
  const adj: number[][] = l.nodes.map(() => []);
  for (const [a, b] of l.edges) {
    adj[a]!.push(b);
    adj[b]!.push(a);
  }
  const far = new Array<number>(l.nodes.length).fill(Infinity);
  const queue: number[] = [];
  l.entrances.forEach((e) => {
    let best = 0;
    let bd = Infinity;
    l.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - e.x, n.z - e.z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    far[best] = 0;
    queue.push(best);
  });
  while (queue.length) {
    const a = queue.shift()!;
    for (const b of adj[a]!) {
      const d = far[a]! + Math.hypot(l.nodes[a]!.x - l.nodes[b]!.x, l.nodes[a]!.z - l.nodes[b]!.z);
      if (d < far[b]!) {
        far[b] = d;
        queue.push(b);
      }
    }
  }
  const sumps = sunbreakFlood().sumps;
  const ranked = l.deadEnds
    .filter((i) => i !== l.cacheNode && l.nodes[i]!.floor > WATER_LEVEL - 0.75 && !sumps.some((s) => Math.hypot(s.x - l.nodes[i]!.x, s.z - l.nodes[i]!.z) < 6))
    .sort((a, b) => far[b]! - far[a]!);
  const cache = l.cache;
  for (const i of ranked) {
    const n = l.nodes[i]!;
    if (Math.hypot(n.x - cache.x, n.z - cache.z) < 30 || out.some((f) => Math.hypot(f.x - n.x, f.z - n.z) < 30)) continue;
    // Tucked toward the alcove's back wall, away from the way in.
    const from = l.nodes[adj[i]![0] ?? i]!;
    const [dx, dz] = [n.x - from.x, n.z - from.z];
    const len = Math.hypot(dx, dz) || 1;
    const back = Math.max(0, n.r - 1.1);
    const [x, z] = [n.x + (dx / len) * back, n.z + (dz / len) * back];
    const p = sunbreakPlan(x, z);
    out.push({ x, y: Math.min(p.floor, p.dip), z, yaw: Math.atan2(-dx, -dz), drowned: false });
    if (out.length >= 5) break;
  }
  // The flooded level's dead-end side passages: on the floor at their ends.
  const f = sunbreakFlood();
  const r = cellRng(3, 3, 7);
  for (const i of f.deadEnds) {
    const n = f.nodes[i]!;
    const floor = floodEdge(n.x, n.y, n.z, -1, 6);
    if (floor === undefined) continue;
    out.push({ x: n.x, y: floor, z: n.z, yaw: r() * Math.PI * 2, drowned: true });
    if (out.filter((q) => q.drowned).length >= 4) break;
  }
  finds = out;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The diving guideline in the flooded level

/**
 * The guideline cave divers lay through the flooded level: a line from each sump's foot along the tunnels to every
 * cavern, tied off at the rock every few metres, a little over the floor. Polylines of points (world), one per tunnel.
 */
export function sunbreakGuideline(): readonly (readonly [number, number, number][])[] {
  if (guideline) return guideline;
  const f = sunbreakFlood();
  const lines: [number, number, number][][] = [];
  for (const [a, b] of f.edges) {
    const na = f.nodes[a]!;
    const nb = f.nodes[b]!;
    const len = Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z);
    // Shafts that climb more than they run carry no line: one hanging straight up through a cavern or an air bell read
    // as a scratch down the screen, and divers tie off at the foot of a climb instead.
    if (Math.abs(nb.y - na.y) > 0.6 * len) continue;
    const steps = Math.max(2, Math.ceil(len / 3.5));
    const line: [number, number, number][] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const [x, y, z] = [na.x + (nb.x - na.x) * t, na.y + (nb.y - na.y) * t, na.z + (nb.z - na.z) * t];
      if (sunbreakFloodBore(x, y, z) > -0.3) continue;
      const floor = floodEdge(x, y, z, -1, 8);
      // Tied off half a metre over the floor (a line on the silt gets lost in it).
      const ly = floor === undefined ? y - 0.8 : Math.min(y, floor + 0.5);
      line.push([x, ly, z]);
    }
    if (line.length >= 2) lines.push(line);
  }
  guideline = lines;
  return lines;
}

let guideline: [number, number, number][][] | null = null;

/** How dark it is at a prop (for the drawing's sky term): as the caves' darkness there, black in the flooded level. */
export function sunbreakPropDark(p: SunbreakProp, ground: (x: number, z: number) => number): number {
  return p.drowned ? 1 : sunbreakDark(p.x, p.z, ground);
}
