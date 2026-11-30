import { createRng, shoreEdges, type Land, type ShoreEdge } from '@game/shared';

/**
 * Where everything on a timber dock goes: pure numbers, so the layout is testable without Three.js.
 * The deck keeps the walking surface the physics already uses (street level, y 0.01 over the old slab);
 * the planks, the fascia boards and the pilings all hang off the land rectangles in `shared/world/city.ts`,
 * and nothing here reaches onto the water side of the seawall's 0.5 m collider.
 */

/** Top of the deck, the walking surface. */
export const DECK_TOP = 0.01;
export const PLANK_THICKNESS = 0.045;
export const PLANK_GAP = 0.018;
/** A plank run longer than this is butt-jointed over a stringer. */
export const PLANK_MAX_LENGTH = 2.6;
export const STRINGER_WIDTH = 0.09;
export const STRINGER_DROP = 0.18;
/** The fascia board along the deck's open edges: its thickness outside the land, and how far it stands over / hangs below the deck. */
export const FASCIA_THICKNESS = 0.05;
export const FASCIA_RISE = 0.015;
export const FASCIA_DROP = 0.3;
export const PILE_RADIUS = 0.14;
/** Seabed shelf under the quay is at about -3.5; the piles go in just short of it. */
export const PILE_FOOT = -3.4;
export const PILE_TOP = 0.36;
/** Piles stand at most this far apart along an edge. */
export const PILE_SPACING = 2.6;
export const LADDER_HALF_WIDTH = 0.22;

export interface Plank {
  /** The rectangle in plan; the grain runs along `along`. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  along: 'x' | 'z';
  /** Brightness and warmth of this board's weathering, and a hair of height so the surface isn't a sheet of glass. */
  tone: number;
  warmth: number;
  dy: number;
  /** Texture offsets in metres, so no two boards show the same grain. */
  u: number;
  v: number;
}

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** A fixture on an open edge: `at` is the point on the land's edge, `edge` says which way the water is. */
export interface Fixture {
  x: number;
  z: number;
  axis: 'x' | 'z';
  out: 1 | -1;
}

export interface DockPlan {
  planks: Plank[];
  /** Stringers under the deck, running the long way. */
  stringers: Rect[];
  /** Fascia boards, outside the open edges. */
  fascia: Rect[];
  piles: { x: number; z: number }[];
  cleats: Fixture[];
  bumpers: Fixture[];
  ladders: Fixture[];
}

const inside = (l: Land, x: number, z: number, tol = 0) => x > l.west - tol && x < l.east + tol && z > l.north - tol && z < l.south + tol;

/** True when the shore edge is the dock's own (not the island's seawall it joins). */
export function isDockEdge(e: ShoreEdge, dock: readonly Land[]): boolean {
  const mid = (e.from + e.to) / 2;
  const [x, z] = e.axis === 'x' ? [mid, e.at - e.out * 0.02] : [e.at - e.out * 0.02, mid];
  return dock.some((l) => inside(l, x, z));
}

export const dockEdges = (all: readonly Land[], dock: readonly Land[]): ShoreEdge[] => shoreEdges(all).filter((e) => isDockEdge(e, dock));

export function planDock(all: readonly Land[], dock: readonly Land[]): DockPlan {
  const rng = createRng(0xd0c4);
  const planks: Plank[] = [];
  const stringers: Rect[] = [];

  for (const l of dock) {
    // Boards run across the short way, stacked along the long one.
    const across = l.east - l.west >= l.south - l.north ? 'z' : 'x';
    const [a0, a1, s0, s1] = across === 'z' ? [l.north, l.south, l.west, l.east] : [l.west, l.east, l.north, l.south];
    const span = a1 - a0;
    const rails = Math.max(2, Math.ceil(span / 0.7) + 1);
    const rail = (k: number) => a0 + 0.09 + (k * (span - 0.18)) / (rails - 1);
    for (let k = 0; k < rails; k++) {
      const p = rail(k);
      stringers.push(across === 'z' ? { x0: s0, x1: s1, z0: p - STRINGER_WIDTH / 2, z1: p + STRINGER_WIDTH / 2 } : { x0: p - STRINGER_WIDTH / 2, x1: p + STRINGER_WIDTH / 2, z0: s0, z1: s1 });
    }
    const pieces = Math.ceil(span / PLANK_MAX_LENGTH);
    for (let pos = s0; pos < s1 - 0.06; ) {
      const width = Math.min(0.135 + rng.next() * 0.03, s1 - pos);
      const lo = pos;
      const hi = Math.min(s1, pos + width - PLANK_GAP);
      pos += width;
      if (hi - lo < 0.05) continue;
      // Long runs are butt-jointed over one of the inner stringers, a different one board to board.
      const cuts: number[] = [a0];
      if (pieces > 1) cuts.push(rail(1 + rng.int(0, rails - 2)));
      cuts.push(a1);
      const tone = 0.78 + rng.next() * 0.4;
      const warmth = rng.next();
      for (let i = 0; i < cuts.length - 1; i++) {
        const from = cuts[i]! + (i > 0 ? PLANK_GAP / 2 : 0);
        const to = cuts[i + 1]! - (i < cuts.length - 2 ? PLANK_GAP / 2 : 0);
        planks.push({
          ...(across === 'z' ? { x0: lo, x1: hi, z0: from, z1: to } : { x0: from, x1: to, z0: lo, z1: hi }),
          along: across,
          tone: tone * (0.94 + rng.next() * 0.1),
          warmth,
          dy: (rng.next() - 0.5) * 0.004,
          u: rng.next() * 2,
          v: rng.next() * 2,
        });
      }
    }
  }

  const edges = dockEdges(all, dock);
  const fascia: Rect[] = [];
  const piles: { x: number; z: number }[] = [];
  const cleats: Fixture[] = [];
  const bumpers: Fixture[] = [];
  const ladders: Fixture[] = [];
  const at = (e: ShoreEdge, t: number): Fixture => (e.axis === 'x' ? { x: t, z: e.at, axis: 'x', out: e.out } : { x: e.at, z: t, axis: 'z', out: e.out });
  const offset = FASCIA_THICKNESS + PILE_RADIUS;

  for (const e of edges) {
    const len = e.to - e.from;
    const [lo, hi] = e.out > 0 ? [e.at, e.at + FASCIA_THICKNESS] : [e.at - FASCIA_THICKNESS, e.at];
    fascia.push(e.axis === 'x' ? { x0: e.from, x1: e.to, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: e.from, z1: e.to });

    const n = Math.max(1, Math.ceil(len / PILE_SPACING));
    for (let i = 0; i <= n; i++) {
      const f = at(e, e.from + (i / n) * len);
      const [x, z] = e.axis === 'x' ? [f.x, f.z + e.out * offset] : [f.x + e.out * offset, f.z];
      // Not where another stretch of deck already stands, and not on top of a pile placed at a corner.
      if (all.some((l) => inside(l, x, z, 0.05))) continue;
      if (piles.some((p) => Math.hypot(p.x - x, p.z - z) < 0.35)) continue;
      piles.push({ x, z });
    }

    // A ladder at the open ends and tips; cleats and fenders in the bays between piles elsewhere.
    const end = len <= 6 && ((e.axis === 'z' && e.out === 1) || (e.axis === 'x' && e.out === -1 && len >= 3.5));
    if (end) {
      ladders.push(at(e, (e.from + e.to) / 2));
      continue;
    }
    if (len < 1.6) continue;
    for (let i = 0; i < n; i++) {
      const f = at(e, e.from + ((i + 0.5) / n) * len);
      cleats.push(f);
      bumpers.push(f);
    }
  }

  return { planks, stringers, fascia, piles, cleats, bumpers, ladders };
}
