import { createRng } from './rng';
import type { Chunk } from './destruction';

/**
 * The lumps a falling chunk breaks into, worked out the same way on the server (which kills whoever one lands on) and
 * the client (which draws them tumbling down). Seeded by the chunk id, so both see the same pieces flying the same
 * way: the server never sends them.
 */
export interface Lump {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Half sizes (m). */
  hx: number;
  hy: number;
  hz: number;
  /** Its starting turn (Euler x, y, z) and spin (rad/s about x, y, z): only the client draws these. */
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
}

/** Debris falls at real gravity (m/s^2); the client draws it with the same. */
export const LUMP_GRAVITY = 9.81;

/** A chunk breaks into pieces about this big, m. */
export const LUMP_SIZE = 0.75;
/** The most pieces each way a chunk breaks into (the server's split and the client's on Medium and up). */
export const LUMP_SPLIT = 4;

/** A car that just hit the chunk throws its pieces along its path: what's near it (x, z) and how fast it goes. */
export interface LumpPusher {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * A chunk's lumps: split along its two longest axes into pieces about LUMP_SIZE across (two to `most` each way), each a
 * little different in size, thin panels thickened so they read as masonry, not cards. A car within 8 m moving faster
 * than 2 m/s throws them along its path; otherwise they slump outward a little. A turned chunk's lumps (Chunk.yaw)
 * are placed in its turn; their half sizes stay along its own axes (the crush check reads them as a radius).
 */
export function chunkLumps(c: Chunk, pushers: readonly LumpPusher[] = [], most = LUMP_SPLIT): Lump[] {
  const rng = createRng(0x9e3779b1 ^ (c.id * 2654435761));
  let px = 0;
  let pz = 0;
  let best = 64;
  for (const m of pushers) {
    const d = (m.x - c.x) ** 2 + (m.z - c.z) ** 2;
    if (d < best && Math.hypot(m.vx, m.vz) > 2) {
      best = d;
      px = m.vx * 0.55;
      pz = m.vz * 0.55;
    }
  }
  // The two longest axes (0 x, 1 y, 2 z) are split; the third is the panel's thickness.
  const hs = [c.hx, c.hy, c.hz];
  const h = (a: number): number => hs[a]!;
  let u = 0;
  let v = 1;
  let thin = 2;
  if (h(v) > h(u)) [u, v] = [v, u];
  if (h(thin) > h(v)) [v, thin] = [thin, v];
  if (h(v) > h(u)) [u, v] = [v, u];
  const uh = h(u);
  const vh = h(v);
  const nu = Math.min(most, Math.max(2, Math.round((uh * 2) / LUMP_SIZE)));
  const nv = Math.min(most, Math.max(2, Math.round((vh * 2) / LUMP_SIZE)));
  // A turned chunk (a Miami polygon building's) is split in its own turn: each lump's place is turned with it.
  const turned = c.yaw !== undefined && c.yaw !== 0;
  const cos = turned ? Math.cos(c.yaw!) : 1;
  const sin = turned ? Math.sin(c.yaw!) : 0;
  const out: Lump[] = [];
  for (let i = 0; i < nu; i++) {
    for (let k = 0; k < nv; k++) {
      const hu = (uh / nu) * (0.7 + rng.next() * 0.4);
      const hv = (vh / nv) * (0.6 + rng.next() * 0.4);
      const ht = Math.max(h(thin), Math.min(hu, hv) * (0.45 + rng.next() * 0.3), 0.12);
      const du = -uh + (uh * 2 * (i + 0.5)) / nu;
      const dv = -vh + (vh * 2 * (k + 0.5)) / nv;
      const half = (a: number): number => (a === u ? hu : a === v ? hv : ht);
      const off = (a: number): number => (a === u ? du : a === v ? dv : 0);
      const jx = (rng.next() - 0.5) * 2.2;
      const jy = rng.next() * 0.6 * 2.2;
      const jz = (rng.next() - 0.5) * 2.2;
      const rx = rng.next() * 0.4;
      const ry = rng.next() * 6.28;
      const rz = rng.next() * 0.4;
      const sx = (rng.next() - 0.5) * 6;
      const sy = (rng.next() - 0.5) * 6;
      const sz = (rng.next() - 0.5) * 6;
      // (Local +x is world (cos, 0, -sin), local +z world (sin, 0, cos).)
      const x = turned ? c.x + off(0) * cos + off(2) * sin : c.x + off(0);
      const z = turned ? c.z - off(0) * sin + off(2) * cos : c.z + off(2);
      out.push({ x, y: c.y + off(1), z, vx: px + jx, vy: jy, vz: pz + jz, hx: half(0), hy: half(1), hz: half(2), rx, ry, rz, sx, sy, sz });
    }
  }
  return out;
}

/**
 * Seconds a lump takes from its start until its centre is `reach` above `floor` (its bottom touches it): the root of
 * y + vy t - g t^2 / 2 = floor + reach. 0 if it starts there already.
 */
export function lumpLandTime(l: Pick<Lump, 'y' | 'vy'>, floor: number, reach: number): number {
  const drop = l.y - floor - reach;
  if (drop <= 0) return 0;
  return (l.vy + Math.sqrt(l.vy * l.vy + 2 * LUMP_GRAVITY * drop)) / LUMP_GRAVITY;
}

/** A lump moving down faster than this (m/s) kills whoever it lands on: about a 1.3 m drop from rest. Slower, it's just rubble settling. */
export const LUMP_LETHAL_SPEED = 5;
/** A lump has to come down on the body, above the shins (m over the feet): one rolling into an ankle doesn't crush anyone. */
export const LUMP_BODY_FROM = 0.45;

/** Who a lump could land on: feet at (x, y, z), `height` tall, `radius` wide. */
export interface LumpTarget {
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
}

/**
 * Does a lump at (x, y, z), `r` across (half its largest size), falling at `vy`, crush `t`? Only a lump still coming
 * down fast, that meets the body (not the feet), and whose middle is over it.
 */
export function lumpCrushes(x: number, y: number, z: number, r: number, vy: number, t: LumpTarget): boolean {
  if (vy > -LUMP_LETHAL_SPEED) return false;
  if (y - r > t.y + t.height || y + r < t.y + LUMP_BODY_FROM) return false;
  const dx = x - t.x;
  const dz = z - t.z;
  const reach = r * 0.85 + t.radius;
  return dx * dx + dz * dz < reach * reach;
}
