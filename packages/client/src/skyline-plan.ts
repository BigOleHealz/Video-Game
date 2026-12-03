import { BAY_BOUNDS, createRng, type Rng } from '@game/shared';

/**
 * The city across the water: a real place round the edge of the bay, not a ring that travels with the player.
 * Its waterfront stands on the bay's invisible walls, so a boat that reaches the wall meets a seawall, and every
 * building keeps its place as you move: they come closer when you sail or fly towards them.
 *
 * Laid out like a city: rows of blocks running along each shore, cut by cross streets, each block split into lots.
 * Each side has its own character. West, behind the military island, is downtown (glass towers, two clusters); north
 * is midtown; east is a barrier island of beachfront condo slabs; south is a key of pastel mid-rises and condos.
 *
 * This file only plans (pure numbers, no Three.js), so tests can check where everything stands.
 */

/** Facade kinds; the shader paints each its own way (skyline.ts). */
export const SkyStyle = {
  Ground: 0,
  Promenade: 1,
  Sand: 2,
  Glass: 3,
  Condo: 4,
  Stucco: 5,
  LowRise: 6,
  Plant: 7,
  Beacon: 8,
  Crown: 9,
  Seawall: 10,
} as const;
export type SkyStyle = (typeof SkyStyle)[keyof typeof SkyStyle];

/** An axis-aligned box or an upright cylinder in world space; y0 is its foot, base the building's ground (floors count from it). */
export interface SkyPart {
  shape: 'box' | 'cylinder';
  x: number;
  z: number;
  /** Size along x and z (a cylinder's diameter is sx). */
  sx: number;
  sz: number;
  y0: number;
  h: number;
  base: number;
  style: SkyStyle;
  /** Per building, 0..1: picks the hash of its lit windows. */
  seed: number;
  /** Per building, 0..1: picks its colour from the style's palette. */
  tint: number;
  /** Which way is out of the bay, (x, z) unit: faces turned this way from deep in the city are never seen and are left out. */
  away: { x: number; z: number } | null;
}

type Corner = [number, number, number];

/** A flat (or sloped) quad of ground in world space, by its four corners, or a vertical seawall face. */
export interface SkyQuad {
  corners: [Corner, Corner, Corner, Corner];
  style: SkyStyle;
}

export interface SkylinePlan {
  parts: SkyPart[];
  quads: SkyQuad[];
}

/** Ground level of the far shore (m); the bay's water stands at -0.9. */
export const SHORE_Y = 0.4;
/** How far inland the ground runs (m), past where the haze swallows it. */
const INLAND = 2600;
/** How far the west and east shores run on past the north and south ones, round the corners (m). */
const CORNER = 1100;
const BLOCK_DEPTH = 52;
/** Where the ground is cut across, inland from the waterline (m). */
const GROUND_BREAKS = [60, 110, 170, 240, 320, 420, 540, 700, 900, 1150, 1500, 2000];
/** On Low the whole far shore is squeezed, where the squeeze has flattened out, so coarse cells stay flat enough. */
const COARSE_BREAKS = [240, 700, 1500];
const STREET = 16;
/** Deeper than this past the waterline (m), no aircraft gets behind a building (the airspace stops 250 m past the walls). */
const UNSEEN_BACK = 270;

interface Cluster {
  u: number;
  sigma: number;
  peak: number;
}

interface Side {
  name: 'west' | 'north' | 'east' | 'south';
  /** World position of u = 0, v = 0 (on the waterline), and the u (along shore) and v (inland) axes. */
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  u0: number;
  u1: number;
  base: number;
  clusters: Cluster[];
  /** Share of towers that are glass offices (the rest are condos). */
  glass: number;
  /** Where along u the waterfront is a sand beach rather than a promenade. */
  beach: (u: number) => boolean;
  /** Mid-rises are stucco (true) or a glass/condo mix. */
  stucco: boolean;
}

function sides(): Side[] {
  const { west: W, east: E, north: N, south: S } = BAY_BOUNDS;
  return [
    // Downtown behind the military island: the tallest glass, in two clusters with a third further north.
    { name: 'west', ox: W, oz: 0, ux: 0, uz: 1, vx: -1, vz: 0, u0: N - CORNER, u1: S + CORNER, base: 0.2, clusters: [{ u: -170, sigma: 260, peak: 1 }, { u: 520, sigma: 210, peak: 0.75 }, { u: -820, sigma: 230, peak: 0.6 }], glass: 0.68, beach: () => false, stucco: false },
    // Midtown across the open water north of Lantern Point.
    { name: 'north', ox: 0, oz: N, ux: 1, uz: 0, vx: 0, vz: -1, u0: W, u1: E, base: 0.14, clusters: [{ u: -260, sigma: 250, peak: 0.7 }, { u: 360, sigma: 190, peak: 0.5 }], glass: 0.55, beach: () => false, stucco: false },
    // A barrier island: a sand beach and a wall of condo slabs facing the bay.
    { name: 'east', ox: E, oz: 0, ux: 0, uz: 1, vx: 1, vz: 0, u0: N - CORNER, u1: S + CORNER, base: 0.12, clusters: [{ u: -640, sigma: 240, peak: 0.42 }, { u: 240, sigma: 180, peak: 0.3 }], glass: 0.2, beach: () => true, stucco: true },
    // The key: pastel mid-rises, condos, a beach along its east half.
    { name: 'south', ox: 0, oz: S, ux: 1, uz: 0, vx: 0, vz: 1, u0: W, u1: E, base: 0.12, clusters: [{ u: -470, sigma: 200, peak: 0.65 }], glass: 0.3, beach: (u) => u > 60, stucco: true },
  ];
}

const intensity = (s: Side, u: number) => Math.min(1, s.base + s.clusters.reduce((a, c) => a + c.peak * Math.exp(-(((u - c.u) / c.sigma) ** 2)), 0));

/**
 * Plans the far shore. `rows` is how many rows of blocks are filled (quality); towers keep standing a few rows
 * further back in the busy districts so the skyline has depth behind the waterfront.
 */
/**
 * `fill` (Medium and High) adds the city's fabric between the towers: podiums, mid-rises, shops, rooftop plant and
 * spires, and fine ground cells. Without it (Low, whose triangle budget is nearly spent) only the towers stand, the
 * painted roofscape stands in for the rest, and every face turned away from the bay is left out.
 */
export function planSkyline(options: { rows: number; fill?: boolean; seed?: number }): SkylinePlan {
  const rng = createRng(options.seed ?? 0x5ca1e);
  const parts: SkyPart[] = [];
  const quads: SkyQuad[] = [];
  for (const s of sides()) planSide(s, options.rows, options.fill ?? true, rng, parts, quads);
  return { parts, quads };
}

function planSide(s: Side, rows: number, fill: boolean, rng: Rng, parts: SkyPart[], quads: SkyQuad[]): void {
  const at = (u: number, v: number): [number, number] => [s.ox + s.ux * u + s.vx * v, s.oz + s.uz * u + s.vz * v];
  // Quads are cut into cells (80 m along the shore near the water, coarser inland and far off): far vertices are
  // drawn in towards the camera (skyline.ts), and one long triangle spanning near and far would bulge up in depth
  // and hide the buildings standing on it.
  const quad = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, style: SkyStyle) => {
    const vs = [v0, ...(fill ? GROUND_BREAKS : COARSE_BREAKS).filter((b) => b > v0 && b < v1), v1];
    for (let j = 0; j + 1 < vs.length; j++) {
      const va = vs[j]!;
      const vb = vs[j + 1]!;
      const ya = v1 === v0 ? y0 : y0 + ((y1 - y0) * (va - v0)) / (v1 - v0);
      const yb = v1 === v0 ? y1 : y0 + ((y1 - y0) * (vb - v0)) / (v1 - v0);
      const stepU = fill ? (va < 700 ? 80 : 240) : va < 700 ? 240 : 600;
      const n = Math.max(1, Math.ceil((u1 - u0) / stepU));
      for (let i = 0; i < n; i++) {
        const ua = u0 + ((u1 - u0) * i) / n;
        const ub = u0 + ((u1 - u0) * (i + 1)) / n;
        const p = [at(ua, va), at(ub, va), at(ub, vb), at(ua, vb)];
        quads.push({ corners: [[p[0]![0], ya, p[0]![1]], [p[1]![0], ya, p[1]![1]], [p[2]![0], yb, p[2]![1]], [p[3]![0], yb, p[3]![1]]], style });
      }
    }
  };
  // The waterfront: a promenade on a seawall, or a beach sloping into the water, in runs along the shore.
  const FRONT = 18;
  const BEACH = 46;
  let u = s.u0;
  while (u < s.u1) {
    const beach = s.beach(u);
    let end = u + 40;
    while (end < s.u1 && s.beach(end) === beach) end += 40;
    end = Math.min(end, s.u1);
    if (beach) {
      quad(u, end, 0, BEACH, -1.6, SHORE_Y, SkyStyle.Sand);
    } else {
      quad(u, end, 0, 0, -3, SHORE_Y, SkyStyle.Seawall);
      quad(u, end, 0, FRONT, SHORE_Y, SHORE_Y, SkyStyle.Promenade);
    }
    // The ground behind it, out to where the haze swallows it.
    quad(u, end, beach ? BEACH : FRONT, INLAND, SHORE_Y, SHORE_Y, SkyStyle.Ground);
    u = end;
  }
  const away = { x: s.vx, z: s.vz };
  const backRows = rows + 3;
  for (let r = 0; r < backRows; r++) {
    const step = r * (BLOCK_DEPTH + STREET);
    let bu = s.u0 + rng.next() * 30;
    while (bu < s.u1 - 40) {
      const len = 70 + rng.next() * 60;
      const ue = Math.min(bu + len, s.u1);
      const lots = len > 110 ? 3 : len > 85 ? 2 : 1;
      const lotLen = (ue - bu) / lots;
      for (let l = 0; l < lots; l++) {
        const lu = bu + l * lotLen + lotLen / 2;
        const v0 = (s.beach(lu) ? BEACH + 8 : FRONT + 10) + step;
        planLot(s, rng, parts, at, away, lu, lotLen, v0, r, rows, fill);
      }
      bu = ue + STREET;
    }
  }
}

function planLot(
  s: Side,
  rng: Rng,
  parts: SkyPart[],
  at: (u: number, v: number) => [number, number],
  away: { x: number; z: number },
  u: number,
  lotLen: number,
  v0: number,
  row: number,
  rows: number,
  fill: boolean,
): void {
  const I = intensity(s, u) * (row < 3 ? 1 : 0.9);
  const back = row >= rows;
  const seed = rng.next();
  const tint = rng.next();
  const roll = rng.next();
  const towerOdds = 0.06 + 0.6 * I * I + (s.name === 'east' && row === 0 ? 0.18 : 0);
  // Past the filled rows only towers stand, and only in the busy districts, for depth behind the front.
  if (back && roll > towerOdds * 0.6) return;
  const deep = !fill || v0 + BLOCK_DEPTH > UNSEEN_BACK;
  const awayIf = deep ? away : null;
  const box = (cu: number, cv: number, lu: number, lv: number, y0: number, h: number, style: SkyStyle, shape: 'box' | 'cylinder' = 'box', base = SHORE_Y) => {
    if (!fill && (style === SkyStyle.LowRise || style === SkyStyle.Plant)) return;
    const [x, z] = at(cu, cv);
    const alongX = s.ux !== 0;
    parts.push({ shape, x, z, sx: alongX ? lu : lv, sz: alongX ? lv : lu, y0, h, base, style, seed, tint, away: awayIf });
  };
  const lotW = lotLen - 6;
  const lotD = BLOCK_DEPTH - 6;
  const cv = v0 + BLOCK_DEPTH / 2;
  if (roll < towerOdds) {
    // A tower: maybe on a podium, maybe stepped back, topped with plant, a spire or a lit crown, and a beacon if tall.
    const h = 60 + I * 200 * (0.35 + 0.65 * rng.next()) + rng.next() * 25;
    const glass = rng.next() < s.glass;
    const slab = s.name === 'east' || (!glass && rng.next() < 0.5);
    let w = slab ? Math.min(lotW, 46 + rng.next() * 26) : Math.min(lotW, 24 + rng.next() * 18);
    let d = slab ? Math.min(lotD, 18 + rng.next() * 6) : Math.min(lotD, 22 + rng.next() * 18);
    const style = glass ? SkyStyle.Glass : SkyStyle.Condo;
    let y = SHORE_Y;
    if (!back && row <= 2 && rng.next() < 0.55) {
      const ph = 9 + rng.next() * 7;
      box(u, cv, lotW, lotD, y, ph, SkyStyle.LowRise);
      y += ph;
    }
    const cylinder = glass && !slab && rng.next() < 0.16;
    if (cylinder) {
      w = d = Math.min(w, d, 34);
      box(u, cv, w, w, y, h - y, style, 'cylinder');
      y = h;
    } else {
      const tiers = h > 130 && rng.next() < 0.6 ? 2 + (rng.next() < 0.4 ? 1 : 0) : 1;
      let left = h - y;
      for (let t = 0; t < tiers; t++) {
        const th = t === tiers - 1 ? left : left * (0.5 + rng.next() * 0.2);
        box(u, cv, w, d, y, th, style);
        y += th;
        left -= th;
        w *= 0.72 + rng.next() * 0.12;
        d *= 0.72 + rng.next() * 0.12;
      }
    }
    const top = rng.next();
    if (h > 110 && top < 0.22) {
      // A lit crown: a band of LED panels round the top, the Miami way.
      const ch = 7 + rng.next() * 6;
      box(u, cv, w * 0.92, d * 0.92, y, ch, SkyStyle.Crown, cylinder ? 'cylinder' : 'box');
      y += ch;
    } else if (top < 0.75) {
      const mh = 4 + rng.next() * 4;
      box(u + (rng.next() - 0.5) * w * 0.2, cv, w * 0.5, d * 0.45, y, mh, SkyStyle.Plant);
      y += mh;
    }
    if (h > 170 && rng.next() < 0.18) {
      const sh = 18 + rng.next() * 30;
      box(u, cv, 1.6, 1.6, y, sh, SkyStyle.Plant);
      y += sh;
    }
    // Aviation beacon: big enough to read as a red dot a kilometre off.
    if (h > (fill ? 110 : 150)) box(u, cv, 3.5, 3.5, y, 3.5, SkyStyle.Beacon);
    return;
  }
  if (back) return;
  // Low draws no mid-rises, but rolls them all the same, so its towers are exactly Medium's.
  if (roll < towerOdds + 0.45) {
    // A mid-rise.
    const h = 14 + rng.next() * 30 * (0.5 + I);
    const style = s.stucco ? (rng.next() < 0.75 ? SkyStyle.Stucco : SkyStyle.Condo) : rng.next() < 0.45 ? SkyStyle.Glass : rng.next() < 0.5 ? SkyStyle.Condo : SkyStyle.Stucco;
    const w = lotW * (0.7 + rng.next() * 0.3);
    const d = lotD * (0.6 + rng.next() * 0.4);
    if (fill) box(u, cv, w, d, SHORE_Y, h, style);
    if (rng.next() < 0.5) box(u + (rng.next() - 0.5) * w * 0.3, cv, w * 0.3, d * 0.3, SHORE_Y + h, 3 + rng.next() * 2, SkyStyle.Plant);
    return;
  }
  // Low-rise: shops and houses, two to four storeys.
  const h = 5 + rng.next() * 9;
  box(u, cv, lotW * (0.75 + rng.next() * 0.25), lotD * (0.7 + rng.next() * 0.3), SHORE_Y, h, SkyStyle.LowRise);
}
