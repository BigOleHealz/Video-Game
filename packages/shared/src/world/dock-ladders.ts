import { shoreEdges, type Land, type ShoreEdge } from './block';
import { DOCK_LANDS } from './city';

/**
 * The boarding ladders on the timber docks: one at each open end and tip of a dock (the client hangs the sourced
 * ladder model there, dock-view.ts), and swimmers who swim into one climb straight up it (swim.ts).
 */
export interface DockLadder {
  /** The middle of the ladder where it meets the deck's edge. */
  x: number;
  z: number;
  /** Out from the deck, toward the water (a unit vector along x or z). */
  nx: number;
  nz: number;
  /** The deck's top it climbs to (game y; left out, the street's 0, as the city's timber docks). */
  top?: number;
}

/** A fixture on an open dock edge: the point on the land's edge, the edge's axis, and which way the water is. */
export interface DockFixture {
  x: number;
  z: number;
  axis: 'x' | 'z';
  out: 1 | -1;
}

const inside = (l: Land, x: number, z: number, tol = 0) => x > l.west - tol && x < l.east + tol && z > l.north - tol && z < l.south + tol;

/** True when the shore edge is the dock's own (not the island's seawall it joins). */
export function isDockEdge(e: ShoreEdge, dock: readonly Land[]): boolean {
  const mid = (e.from + e.to) / 2;
  const [x, z] = e.axis === 'x' ? [mid, e.at - e.out * 0.02] : [e.at - e.out * 0.02, mid];
  return dock.some((l) => inside(l, x, z));
}

export const dockEdges = (all: readonly Land[], dock: readonly Land[]): ShoreEdge[] => shoreEdges(all).filter((e) => isDockEdge(e, dock));

/** A dock edge that gets a ladder rather than cleats: a short open end or tip. */
export const isLadderEdge = (e: ShoreEdge): boolean => {
  const len = e.to - e.from;
  return len <= 6 && ((e.axis === 'z' && e.out === 1) || (e.axis === 'x' && e.out === -1 && len >= 3.5));
};

export const fixtureAt = (e: ShoreEdge, t: number): DockFixture => (e.axis === 'x' ? { x: t, z: e.at, axis: 'x', out: e.out } : { x: e.at, z: t, axis: 'z', out: e.out });

/** Every dock ladder in a layout with these lands (none when it has no docks). */
export function dockLadders(all: readonly Land[], dock: readonly Land[] = DOCK_LANDS): DockLadder[] {
  const present = dock.filter((d) => all.some((l) => l.name === d.name));
  if (!present.length) return [];
  return dockEdges(all, present)
    .filter(isLadderEdge)
    .map((e) => {
      const f = fixtureAt(e, (e.from + e.to) / 2);
      return { x: f.x, z: f.z, nx: f.axis === 'z' ? f.out : 0, nz: f.axis === 'x' ? f.out : 0 };
    });
}

/** Half the width a swimmer can take a ladder from (m): its rails are 0.58 m apart. */
export const LADDER_TAKE_HALF = 0.45;

/** The ladder a swimmer at (x, z) is in front of, within `reach` of the deck's edge (and no further in than `inner`), or null. */
export function ladderAhead(ladders: readonly DockLadder[], x: number, z: number, reach: number, half = LADDER_TAKE_HALF, inner = -0.05): DockLadder | null {
  for (const l of ladders) {
    const out = (x - l.x) * l.nx + (z - l.z) * l.nz;
    const across = Math.abs((x - l.x) * l.nz - (z - l.z) * l.nx);
    if (out >= inner && out <= reach && across <= half) return l;
  }
  return null;
}
