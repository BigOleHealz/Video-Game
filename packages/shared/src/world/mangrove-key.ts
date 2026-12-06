import { beachProfile, WATER_LEVEL } from '../water';
import { createRng } from '../rng';
import { cayBeachWeight, cayHeight, cayInland, cayOutline, MANGROVE_KEY, type CayDef } from './cays';

/**
 * Mangrove Key's own furniture (docs/PLAN.md, "Tropical islands"): its red mangrove fringe, the timber overlook on the
 * ridge's north end, and the marker posts across the inlet wade. Pure data and pure functions, so the physics (trunk,
 * deck and stair colliders) and the client (mangrove-key-view.ts) place the same things.
 *
 * Red mangroves stand where the tide reaches: along every shore that isn't the landing's beach, from a few metres up
 * the mud to the edge of knee-deep water, in two loose rows, a little shorter round the creeks' heads so the overlook
 * sees over them. They leave the trails, the landing and the wade's line open, and stop short of water a boat floats
 * in, so a boat can always nose into the east creek and back out, and a swimmer reaches the mud between them.
 */

/** A red mangrove: its roots' lowest point at `y` (the mud, or the bed of the shallows), `scale` of the 7 m model. */
export interface MangroveStand {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

/** The tree's height at scale 1 (m): the model's top of canopy (assets/models/cays/red-mangrove.glb). */
export const MANGROVE_HEIGHT = 7.5;
/**
 * The trunk and the dense heart of its prop roots: the collider's radius at scale 1, and how high it stands (up into the
 * crown, so its top isn't a ledge to stand on over the roots).
 */
export const MANGROVE_CORE = { radius: 0.6, height: 3.8 } as const;
/** No tree stands in water deeper than this (m): the shallows a mangrove seeds in, never where a boat floats. */
const MAX_DEPTH = 0.75;
/** Kept clear each side of a trail, round the landing's root and round the overlook (m). */
const TRAIL_CLEAR = 3.4;
const LANDING_CLEAR = 30;
/** Trees near the overlook are kept low (a creek head's scrubby mangroves) so its view runs over them. */
const OVERLOOK_LOW = 42;
/** Inland clumps: a grid this coarse (m), this share of its cells tried, no further in than this, and only on ground below this. */
const INTERIOR_STEP = 5;
const INTERIOR_FILL = 0.85;
const INTERIOR_DEPTH = 80;
const INTERIOR_TOP = 1.9;
/** Two trees stand at least this far apart, times the sum of their scales (m): close enough that the crowns meet. */
const SPACING = 1.3;

/** The timber overlook on the ridge's north end: a deck on posts reached by a stair from the south, railed round. */
export const MANGROVE_OVERLOOK = {
  /** The deck's plan (world x/z) and its floor's height. */
  west: 1765.2,
  east: 1770.8,
  north: -352.6,
  south: -348.2,
  /** The stair: centred on x, climbing north from `foot` (z) to the deck's south edge in `steps` equal risers. */
  stairX: 1768,
  stairWidth: 1.6,
  steps: 10,
  rise: 0.18,
  tread: 0.29,
  /** The rail's height over the floor, and the posts' and rails' section. */
  railHeight: 1.05,
  rail: 0.07,
} as const;

/** The stair's foot (z) and the deck's floor (world y). */
export function overlookLevels(): { foot: number; floor: number; ground: number } {
  const o = MANGROVE_OVERLOOK;
  const foot = o.south + o.steps * o.tread;
  const ground = cayHeight(MANGROVE_KEY, o.stairX, foot);
  return { foot, floor: ground + o.steps * o.rise, ground };
}

/** A static box (half extents, centre, turned `ry` about y). `ground`: people stand on it (the deck, the treads). */
export interface KeyBox {
  hx: number;
  hy: number;
  hz: number;
  x: number;
  y: number;
  z: number;
  ry?: number;
  ground?: boolean;
}

/** The overlook's solids: the deck, each tread (a block down into the ground), and the rails round deck and stair. */
export function overlookStatics(): KeyBox[] {
  const o = MANGROVE_OVERLOOK;
  const { floor } = overlookLevels();
  const deck = 0.12;
  const out: KeyBox[] = [];
  const [cx, cz] = [(o.west + o.east) / 2, (o.north + o.south) / 2];
  const [hx, hz] = [(o.east - o.west) / 2, (o.south - o.north) / 2];
  out.push({ hx, hy: deck / 2, hz, x: cx, y: floor - deck / 2, z: cz, ground: true });
  // Treads: block k's top at the k-th riser, standing from well below the ground.
  const base = cayHeight(MANGROVE_KEY, o.stairX, o.south) - 1.5;
  for (let k = 1; k <= o.steps; k++) {
    const top = floor - (o.steps - k) * o.rise;
    const z0 = o.south + (o.steps - k + 1) * o.tread;
    const z1 = o.south + (o.steps - k) * o.tread;
    out.push({ hx: o.stairWidth / 2, hy: (top - base) / 2, hz: (z0 - z1) / 2, x: o.stairX, y: (top + base) / 2, z: (z0 + z1) / 2, ground: true });
  }
  // Under the deck, a block nobody walks into (the walk's sweep leaves out ground, so the deck itself wouldn't stop
  // someone walking under it head first).
  const under = cayHeight(MANGROVE_KEY, cx, cz) - 1.5;
  const below = floor - deck - 0.02;
  out.push({ hx, hy: (below - under) / 2, hz, x: cx, y: (below + under) / 2, z: cz });
  // The rails: a solid panel from the floor to the top rail (walkers can't climb over; shots pass the gaps' worth).
  const rh = o.railHeight / 2;
  const t = o.rail / 2;
  const ry = floor + rh;
  out.push({ hx, hy: rh, hz: t, x: cx, y: ry, z: o.north + t });
  out.push({ hx: t, hy: rh, hz, x: o.west + t, y: ry, z: cz });
  out.push({ hx: t, hy: rh, hz, x: o.east - t, y: ry, z: cz });
  // The south edge, either side of the stair's head.
  const sw = o.stairX - o.stairWidth / 2 - o.west;
  const se = o.east - (o.stairX + o.stairWidth / 2);
  out.push({ hx: sw / 2, hy: rh, hz: t, x: o.west + sw / 2, y: ry, z: o.south - t });
  out.push({ hx: se / 2, hy: rh, hz: t, x: o.east - se / 2, y: ry, z: o.south - t });
  // The stair's handrails: a panel each side, as level pieces two treads long stepping up with the stair.
  for (const side of [-1, 1]) {
    const x = o.stairX + side * (o.stairWidth / 2 + t);
    for (let k = 0; k < o.steps; k += 2) {
      const top = floor - (o.steps - k - 1) * o.rise;
      const z0 = o.south + (o.steps - k) * o.tread;
      const z1 = o.south + (o.steps - k - 2) * o.tread;
      out.push({ hx: t, hy: rh, hz: (z0 - z1) / 2, x, y: top + rh, z: (z0 + z1) / 2 });
    }
  }
  return out;
}

/** How far up (m) a walker steps onto a tread or the deck from where their feet are (the stair's risers are 0.18). */
const STEP_UP = 0.4;

/**
 * What a walker at (x, z) with their feet at `ref` stands on at the overlook: the tread or the deck under them, where
 * it is within a step up of their feet (or they're already on it, or `ref` isn't known); undefined off the stair and the
 * deck, and under the deck's edge from below (the key's ground is theirs there).
 */
export function overlookStand(x: number, z: number, ref: number | undefined): number | undefined {
  const o = MANGROVE_OVERLOOK;
  const foot = o.south + o.steps * o.tread;
  if (x < o.west || x > o.east || z < o.north || z > foot) return undefined;
  const { floor } = overlookLevels();
  let top: number | undefined;
  if (z <= o.south) top = floor;
  else if (Math.abs(x - o.stairX) <= o.stairWidth / 2) {
    const k = o.steps - Math.ceil((z - o.south) / o.tread - 1e-9) + 1;
    top = floor - (o.steps - Math.min(o.steps, Math.max(1, k))) * o.rise;
  }
  if (top === undefined) return undefined;
  return ref === undefined || ref >= top - STEP_UP ? top : undefined;
}

/** The wade's marker posts: pairs either side of the waded leg every few metres, from bank to bank. */
export function wadeMarkers(c: CayDef = MANGROVE_KEY): { x: number; z: number; foot: number }[] {
  const wade = c.trails.find((t) => t.id === 'mangrove-wade');
  if (!wade) return [];
  const out: { x: number; z: number; foot: number }[] = [];
  for (let i = 1; i < wade.points.length; i++) {
    const [ax, az] = wade.points[i - 1]!;
    const [bx, bz] = wade.points[i]!;
    const len = Math.hypot(bx - ax, bz - az);
    const [nx, nz] = [-(bz - az) / len, (bx - ax) / len];
    for (let s = 0; s <= len; s += 4) {
      const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
      // Only where the line is wet, or about to be (a post at each bank).
      if (cayInland(c, x, z) > 3) continue;
      for (const side of [-1, 1]) {
        const [px, pz] = [x + nx * side * 1.1, z + nz * side * 1.1];
        out.push({ x: px, z: pz, foot: mangroveGroundAt(c, px, pz) });
      }
    }
  }
  return out;
}

/** The key's ground at (x, z) out onto the beach's slope under the water (water.ts isleGroundY). */
export function mangroveGroundAt(c: CayDef, x: number, z: number): number {
  const inland = cayInland(c, x, z);
  return inland > 0 ? cayHeight(c, x, z) : beachProfile(-inland);
}

function polylineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const [ex, ez] = [bx - ax, bz - az];
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** Inside the overlook's footprint or its stair, with a margin (m). */
function nearOverlook(x: number, z: number, pad: number): boolean {
  const o = MANGROVE_OVERLOOK;
  const foot = o.south + o.steps * o.tread;
  return x > o.west - pad && x < o.east + pad && z > o.north - pad && z < foot + pad;
}

/** Open salt flats inside the key's mangrove forest: a few soft-edged clearings (seeded by position). */
export function clearing(x: number, z: number): boolean {
  const n = Math.sin(x * 0.061 + 1.3) * Math.sin(z * 0.053 - 0.7) + 0.5 * Math.sin(x * 0.13 - z * 0.11 + 2.1);
  return n > 0.72;
}

/**
 * Every red mangrove on the key, west to east round its coast: deterministic (seeded by the key). Walks the coast and
 * sets a tree a little way out into the shallows and another up the mud behind it at each step, wherever the shore
 * isn't beach, the water is shallow enough and nothing needs the ground.
 */
export function mangroveStands(c: CayDef = MANGROVE_KEY): readonly MangroveStand[] {
  let s = STANDS.get(c);
  if (s) return s;
  s = planStands(c);
  STANDS.set(c, s);
  return s;
}
const STANDS = new WeakMap<CayDef, readonly MangroveStand[]>();

function planStands(c: CayDef): MangroveStand[] {
  if (c.fringe !== 'mangrove') return [];
  const rng = createRng(c.seed ^ 0x3a19);
  const coast = cayOutline(c);
  const out: MangroveStand[] = [];
  // A coarse hash of what's planted, for spacing.
  const cell = 4;
  const grid = new Map<number, MangroveStand[]>();
  const key = (i: number, j: number) => i * 100003 + j;
  const crowded = (x: number, z: number, r: number): boolean => {
    const [i, j] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const t of grid.get(key(i + di, j + dj)) ?? []) if (Math.hypot(t.x - x, t.z - z) < r + SPACING * t.scale) return true;
      }
    }
    return false;
  };
  const clear = (x: number, z: number): boolean => {
    if (Math.hypot(x - c.landing.x, z - c.landing.z) < LANDING_CLEAR) return false;
    for (const t of c.trails) if (polylineDistance(t.points, x, z) < TRAIL_CLEAR) return false;
    return !nearOverlook(x, z, 3);
  };
  const plant = (x: number, z: number, y: number): void => {
    const o = MANGROVE_OVERLOOK;
    const toLook = Math.hypot(x - (o.west + o.east) / 2, z - (o.north + o.south) / 2);
    const low = toLook < OVERLOOK_LOW ? 0.55 + 0.35 * (toLook / OVERLOOK_LOW) : 1;
    // Mostly middling trees, now and then a big old one.
    const scale = (0.55 + rng.next() ** 1.4 * 0.52) * low;
    if (crowded(x, z, SPACING * scale)) return;
    const t: MangroveStand = { x, y, z, yaw: rng.next() * Math.PI * 2, scale };
    out.push(t);
    const g = key(Math.floor(x / cell), Math.floor(z / cell));
    const list = grid.get(g);
    if (list) list.push(t);
    else grid.set(g, [t]);
  };
  const n = coast.length;
  for (let k = 0; k < n; k++) {
    const [ax, az] = coast[k]!;
    const [bx, bz] = coast[(k + 1) % n]!;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // Outward: right of a counter-clockwise coast in x/z.
    const [ox, oz] = [(bz - az) / len, -(bx - ax) / len];
    if (cayBeachWeight(c, ax, az) > 0.15) continue;
    // The water's edge lies some 7 m out from the drawn coast, down the foreshore's slope: two tries at the seaward row
    // out there, roots in the water where a red mangrove fringe grows, one on the wet mud slope behind it and one up the
    // mud past the coast; now and then a fifth further in. (The canopy closes into one wall; the spacing check thins it.)
    const rows = [rng.next() * 3.5 + 7.5, -(rng.next() * 3.5 + 0.5), rng.next() * 4.5 + 2.5, rng.next() * 3 + 8];
    if (rng.next() < 0.5) rows.push(-(rng.next() * 4 + 4.5));
    for (const off of rows) {
      if (rng.next() > 0.9) continue;
      const along = rng.next();
      const x = ax + (bx - ax) * along + ox * off + (rng.next() - 0.5) * 1.2;
      const z = az + (bz - az) * along + oz * off + (rng.next() - 0.5) * 1.2;
      const y = mangroveGroundAt(c, x, z);
      if (y < WATER_LEVEL - MAX_DEPTH) continue;
      if (!clear(x, z)) continue;
      plant(x, z, y);
    }
  }
  // The low mud flats behind the fringe (the neck between the inlets, the creek heads): scattered clumps, so the
  // key's low ground is mangrove swamp rather than bare mud. The dry ridge above INTERIOR_TOP is left to the scrub.
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of coast) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  for (let gz = north; gz < south; gz += INTERIOR_STEP) {
    for (let gx = west; gx < east; gx += INTERIOR_STEP) {
      if (rng.next() > INTERIOR_FILL) continue;
      const x = gx + rng.next() * INTERIOR_STEP;
      const z = gz + rng.next() * INTERIOR_STEP;
      const inland = cayInland(c, x, z);
      if (inland <= 4 || inland > INTERIOR_DEPTH) continue;
      // Here and there a clearing: an open salt flat of breathing roots and seedlings in the forest, as on a real key.
      if (clearing(x, z)) continue;
      const y = cayHeight(c, x, z);
      if (y > INTERIOR_TOP || cayBeachWeight(c, x, z) > 0.15 || !clear(x, z)) continue;
      plant(x, z, y);
    }
  }
  return out;
}

/** A patch of mangrove undergrowth (black mangrove breathing roots, or red mangrove seedlings): its centre on the mud. */
export interface MangrovePatch {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

/**
 * The fringe's undergrowth, for the client to draw (nothing collides with it): fields of black mangrove pneumatophores,
 * the pencil-like breathing roots that stand up out of the mud behind the red mangroves, and clusters of red mangrove
 * seedlings (propagules that took root) on the open mud and in the shallows. Both on the mud between the water's edge
 * and the dry ridge, never on a trail, the landing or round the overlook. Deterministic.
 */
export function mangroveUndergrowth(c: CayDef = MANGROVE_KEY): { pneumatophores: readonly MangrovePatch[]; seedlings: readonly MangrovePatch[] } {
  let u = UNDERGROWTH.get(c);
  if (u) return u;
  const rng = createRng(c.seed ^ 0x5be1);
  const pneumatophores: MangrovePatch[] = [];
  const seedlings: MangrovePatch[] = [];
  if (c.fringe === 'mangrove') {
    const coast = cayOutline(c);
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of coast) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
    const open = (x: number, z: number, pad: number): boolean => {
      if (Math.hypot(x - c.landing.x, z - c.landing.z) < LANDING_CLEAR) return false;
      for (const t of c.trails) if (polylineDistance(t.points, x, z) < pad) return false;
      return !nearOverlook(x, z, 2);
    };
    for (let gz = north - 8; gz < south + 8; gz += UNDERGROWTH_STEP) {
      for (let gx = west - 8; gx < east + 8; gx += UNDERGROWTH_STEP) {
        const x = gx + rng.next() * UNDERGROWTH_STEP;
        const z = gz + rng.next() * UNDERGROWTH_STEP;
        const [roll, yaw, size] = [rng.next(), rng.next() * Math.PI * 2, rng.next()];
        if (cayBeachWeight(c, x, z) > 0.1) continue;
        const inland = cayInland(c, x, z);
        const y = mangroveGroundAt(c, x, z);
        // Breathing roots: the mud behind the fringe (the ground is mud for the first few metres in from the water).
        // And across the open salt flats inside the forest (clearing()), where black mangroves' cable roots run.
        const flat = inland >= 6.5 && y < 1.6 && clearing(x, z) && roll < 0.85;
        if (((inland > 0.5 && inland < 6.5 && y < 1.2 && y > WATER_LEVEL - 0.05 && roll < 0.7) || flat) && open(x, z, 2.4)) {
          pneumatophores.push({ x, y, z, yaw, scale: 0.7 + size * 0.6 });
        } else if (inland > -5 && inland < 5 && y > WATER_LEVEL - 0.45 && y < 0.6 && roll > 0.8 && open(x, z, 2)) {
          // Seedlings: the open mud and the shallows at the fringe's edge, where the propagules strand.
          seedlings.push({ x, y, z, yaw, scale: 0.75 + size * 0.5 });
        }
      }
    }
  }
  u = { pneumatophores, seedlings };
  UNDERGROWTH.set(c, u);
  return u;
}
const UNDERGROWTH = new WeakMap<CayDef, { pneumatophores: readonly MangrovePatch[]; seedlings: readonly MangrovePatch[] }>();
/** The undergrowth's grid (m): one patch tried per cell. */
const UNDERGROWTH_STEP = 3.2;

/** The trees' colliders: an upright cylinder round each trunk and the heart of its roots (walkers slide round it). */
export function mangroveCores(c: CayDef = MANGROVE_KEY): { x: number; y: number; z: number; radius: number; halfHeight: number }[] {
  return mangroveStands(c).map((t) => {
    const h = MANGROVE_CORE.height * t.scale;
    return { x: t.x, y: t.y + h / 2 - 0.3, z: t.z, radius: MANGROVE_CORE.radius * t.scale, halfHeight: h / 2 };
  });
}
