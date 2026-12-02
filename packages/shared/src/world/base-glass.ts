import type { GlassBox } from '../glass-sources';
import type { Footprint } from './block';

/**
 * The military base's glass: the punched windows of the barracks and headquarters, the hangars' clerestories, the
 * glazed entrances and the control tower's operations band. The base is drawn by client/base-view.ts, which takes the
 * window grid from `windowSpots` here, so the panes the server breaks are the glass the client draws.
 */

/** A run of windows on one facade: `cols` along it from its middle, storeys up, each `w` by `h`. */
export interface WindowRun {
  side: 'w' | 'e' | 'n' | 's';
  storeys: number;
  storey: number;
  base: number;
  w: number;
  h: number;
  sill: number;
  spacing: number;
  /** The ground floor skips windows this close (m) to the facade's middle (the entrance is there). */
  doorGap?: number;
}

const BARRACKS: WindowRun[] = [
  { side: 'w', storeys: 3, storey: 3.3, base: 0.45, w: 1.5, h: 1.45, sill: 0.95, spacing: 3, doorGap: 2.5 },
  { side: 'e', storeys: 3, storey: 3.3, base: 0.45, w: 1.5, h: 1.45, sill: 0.95, spacing: 3 },
  { side: 'n', storeys: 3, storey: 3.3, base: 0.45, w: 1.2, h: 1.45, sill: 0.95, spacing: 4 },
  { side: 's', storeys: 3, storey: 3.3, base: 0.45, w: 1.2, h: 1.45, sill: 0.95, spacing: 4 },
];
const HQ: WindowRun[] = [
  { side: 'w', storeys: 2, storey: 3.4, base: 0.45, w: 2.2, h: 1.6, sill: 0.9, spacing: 2.6, doorGap: 4 },
  { side: 'e', storeys: 2, storey: 3.4, base: 0.45, w: 2.2, h: 1.6, sill: 0.9, spacing: 2.6 },
  { side: 'n', storeys: 2, storey: 3.4, base: 0.45, w: 2.2, h: 1.6, sill: 0.9, spacing: 2.6 },
  { side: 's', storeys: 2, storey: 3.4, base: 0.45, w: 2.2, h: 1.6, sill: 0.9, spacing: 2.6 },
];

/** The window runs of a base building (none for those without punched windows). */
export function windowRuns(b: Footprint): readonly WindowRun[] {
  return b.id.startsWith('base-barracks') ? BARRACKS : b.id === 'base-hq' ? HQ : [];
}

export interface WindowSpot {
  /** Storey and column. */
  f: number;
  i: number;
  /** Where its glass is: along the facade from a0 to a1 (world x or z), from y0 to y1, and out from d0 to d1 across it. */
  a0: number;
  a1: number;
  y0: number;
  y1: number;
  d0: number;
  d1: number;
  /** The facade runs along X (north and south faces), and which way is out across it. */
  alongX: boolean;
  out: 1 | -1;
  /** The window's centre along the facade (m from the building's middle), and the facade's plane. */
  u: number;
  face: number;
  c: number;
}

/** Every window of a run, in the order the client draws them. */
export function windowSpots(b: Footprint, run: WindowRun): WindowSpot[] {
  const alongX = run.side === 'n' || run.side === 's';
  const length = alongX ? b.w : b.d;
  const n = Math.max(1, Math.floor((length - 2) / run.spacing));
  const start = -((n - 1) * run.spacing) / 2;
  const face = run.side === 'w' ? b.x - b.w / 2 : run.side === 'e' ? b.x + b.w / 2 : run.side === 'n' ? b.z - b.d / 2 : b.z + b.d / 2;
  const out = run.side === 'w' || run.side === 'n' ? -1 : 1;
  const spots: WindowSpot[] = [];
  for (let f = 0; f < run.storeys; f++) {
    for (let i = 0; i < n; i++) {
      const u = start + i * run.spacing;
      if (run.doorGap !== undefined && Math.abs(u) < run.doorGap && f === 0) continue;
      const y0 = run.base + f * run.storey + run.sill;
      const c = (alongX ? b.x : b.z) + u;
      // Glass set just proud of the wall.
      const [d0, d1] = out < 0 ? [face - 0.04, face - 0.01] : [face + 0.01, face + 0.04];
      spots.push({ f, i, a0: c - run.w / 2, a1: c + run.w / 2, y0, y1: y0 + run.h, d0, d1, alongX, out, u, face, c });
    }
  }
  return spots;
}

const box = (s: { alongX: boolean; a0: number; a1: number; y0: number; y1: number; d0: number; d1: number; out: 1 | -1 }): GlassBox =>
  s.alongX
    ? { x0: s.a0, x1: s.a1, y0: s.y0, y1: s.y1, z0: s.d0, z1: s.d1, side: s.out }
    : { x0: s.d0, x1: s.d1, y0: s.y0, y1: s.y1, z0: s.a0, z1: s.a1, side: s.out };

/** The hangars' clerestory band on each long wall, in panes this wide (m). */
export const HANGAR_PANE = 4.2;
/** Where a hangar's clerestory glass is: its x range (the wall's length less a bay at each end), and its band. */
export const HANGAR_CLERESTORY = { inset: 0.6, bottom: 6.2, top: 7.3, inner: 0.05 } as const;

/** The glazed entrance on a barracks' (and headquarters') west face. */
export const ENTRANCE = { barracks: { width: 3.2, canopyY: 3.0 }, hq: { width: 6.4, top: 6.6 } } as const;

/** One building's glass boxes. */
export function baseGlass(b: Footprint): GlassBox[] {
  const out: GlassBox[] = [];
  if (b.id === 'base-hangar-1' || b.id === 'base-hangar-2') {
    const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
    const c = HANGAR_CLERESTORY;
    const [a, e] = [x0 + c.inset, x1 - c.inset];
    const n = Math.max(1, Math.round((e - a) / HANGAR_PANE));
    for (const [za, zb, side] of [[z0, z0 + 0.25, -1], [z1 - 0.25, z1, 1]] as const) {
      for (let k = 0; k < n; k++) out.push({ x0: a + ((e - a) * k) / n, x1: a + ((e - a) * (k + 1)) / n, y0: c.bottom, y1: c.top, z0: za + c.inner, z1: zb - c.inner, side });
    }
    return out;
  }
  for (const run of windowRuns(b)) for (const s of windowSpots(b, run)) out.push(box(s));
  const x0 = b.x - b.w / 2;
  if (b.id.startsWith('base-barracks')) {
    const e = ENTRANCE.barracks;
    out.push({ x0: x0 - 0.05, x1: x0 - 0.01, y0: 0.45, y1: e.canopyY - 0.25, z0: b.z - e.width / 2, z1: b.z + e.width / 2, side: -1 });
  } else if (b.id === 'base-hq') {
    const e = ENTRANCE.hq;
    out.push({ x0: x0 - 0.05, x1: x0 - 0.01, y0: 0.45, y1: e.top, z0: b.z - e.width / 2, z1: b.z + e.width / 2, side: -1 });
  } else if (b.id === 'base-tower') {
    // The operations block's band of glass, all round (a solid glass box in the view): a pane on each face.
    const h = 4.25;
    out.push(
      { x0: b.x - h, x1: b.x + h, y0: 1.3, y1: 2.6, z0: b.z - h - 0.03, z1: b.z - h + 0.03, side: -1 },
      { x0: b.x - h, x1: b.x + h, y0: 1.3, y1: 2.6, z0: b.z + h - 0.03, z1: b.z + h + 0.03, side: 1 },
      { x0: b.x - h - 0.03, x1: b.x - h + 0.03, y0: 1.3, y1: 2.6, z0: b.z - h, z1: b.z + h, side: -1 },
      { x0: b.x + h - 0.03, x1: b.x + h + 0.03, y0: 1.3, y1: 2.6, z0: b.z - h, z1: b.z + h, side: 1 },
    );
  }
  return out;
}
