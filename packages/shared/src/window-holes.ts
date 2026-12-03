import type { Chunk } from './destruction';
import type { GlassMap } from './glass';

/**
 * Shot-out windows a person can climb through. A walk-in building's wall panel is one solid box (destruction.ts), glass
 * and all. Once a pane's glass is gone, its hole is cut out of the panel's collision (PhysicsWorld.setChunkHoles), so
 * the ledge climb finds the sill and vaults over it like any thin wall (ledge.ts), and a hole down to the floor (a
 * balcony door, a shop's glass door) is walked through. Server and client both cut it from the glass state they have.
 */

/** A hole smaller than this stays solid: nobody fits through a porthole (m). */
export const HOLE_MIN_WIDTH = 0.7;
export const HOLE_MIN_HEIGHT = 1.0;

/**
 * Pieces whose glass hole isn't all open once the glass goes: a shop front's door and display glass share one pane,
 * but the display glass stands on a tiled bulkhead (piece frames as in tools/assets/src/kit.ts).
 */
const PARTS: Readonly<Record<string, readonly { x0: number; x1: number; y0: number; y1: number }[]>> = {
  'ground-storefront-door': [
    { x0: 0.2, x1: 1.3, y0: 0, y1: 3.2 },
    { x0: 1.3, x1: 2.8, y0: 0.5, y1: 3.2 },
  ],
};

/** A hole through a wall panel: its span along the facade's axis, and its heights. */
export interface WallHole {
  axis: 'x' | 'z';
  a0: number;
  a1: number;
  y0: number;
  y1: number;
  /** The facade's plane (z for a hole along x, x for one along z): only the panels in that facade are cut. */
  at?: number;
}

/**
 * The holes a gone pane opens, or none when nobody fits through it. Only a destructible building's wall panels are cut
 * (WindowHoles finds them), so a kit shell's windows, with nothing behind them, stay solid.
 */
export function paneHoles(map: GlassMap, id: number): WallHole[] {
  if (map.exact(id)) {
    // Hand-placed glass (a mansion's glass walls) is its own wall panel: once it's gone the whole pane is open, however
    // narrow, so a run of broken panes walks through as one gap. Only its height has to fit a person.
    const r = map.rect(id);
    if (!r || r.height < HOLE_MIN_HEIGHT) return [];
    const axis = Math.abs(r.dx) > 0.5 ? 'x' : 'z';
    const [p, q] = axis === 'x' ? [r.x, r.x + r.dx * r.width] : [r.z, r.z + r.dz * r.width];
    return [{ axis, a0: Math.min(p, q), a1: Math.max(p, q), y0: r.y, y1: r.y + r.height, at: axis === 'x' ? r.z : r.x }];
  }
  const whole = map.opening(id);
  if (!whole) return [];
  const parts = PARTS[whole.piece];
  const holes = parts ? parts.map((r) => map.opening(id, r)!) : [whole];
  const rect = map.rect(id);
  const at = rect ? (whole.axis === 'x' ? rect.z : rect.x) : undefined;
  return holes.filter((h) => h.a1 - h.a0 >= HOLE_MIN_WIDTH && h.y1 - h.y0 >= HOLE_MIN_HEIGHT).map(({ axis, a0, a1, y0, y1 }) => ({ axis, a0, a1, y0, y1, ...(at !== undefined && { at }) }));
}

/** Boxes as centre and half extents. */
export interface PanelBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/** How far (m) past a panel's own thickness a pane's plane may sit and still be in it (panes sit in the wall's middle). */
const HOLE_PLANE = 0.35;

/** Whether a hole passes through a wall panel: in its facade, on the panel's long axis, overlapping it there and in height. */
export function holeCuts(c: PanelBox, h: WallHole): boolean {
  const thin = h.axis === 'x' ? c.hz : c.hx;
  const long = h.axis === 'x' ? c.hx : c.hz;
  if (thin > long) return false;
  const [m, e] = h.axis === 'x' ? [c.x, c.hx] : [c.z, c.hz];
  // In the pane's own facade, not the one across the building at the same height and run.
  if (h.at !== undefined && Math.abs((h.axis === 'x' ? c.z : c.x) - h.at) > thin + HOLE_PLANE) return false;
  return h.a1 > m - e + 0.02 && h.a0 < m + e - 0.02 && h.y1 > c.y - c.hy + 0.02 && h.y0 < c.y + c.hy - 0.02;
}

/**
 * A wall panel with holes through it, as the solid boxes left: columns along the facade, each split around the holes
 * that cross it. No holes gives the panel itself.
 */
export function cutPanel(c: PanelBox, holes: readonly WallHole[]): PanelBox[] {
  const cuts = holes.filter((h) => holeCuts(c, h));
  if (!cuts.length) return [{ ...c }];
  const alongX = cuts[0]!.axis === 'x';
  const [m, e] = alongX ? [c.x, c.hx] : [c.z, c.hz];
  const lo = m - e;
  const hi = m + e;
  const [y0, y1] = [c.y - c.hy, c.y + c.hy];
  const edges = [...new Set([lo, hi, ...cuts.flatMap((h) => [Math.max(lo, h.a0), Math.min(hi, h.a1)])])].sort((p, q) => p - q);
  const out: PanelBox[] = [];
  const add = (a0: number, a1: number, b0: number, b1: number): void => {
    if (a1 - a0 < 0.02 || b1 - b0 < 0.02) return;
    const [a, ea] = [(a0 + a1) / 2, (a1 - a0) / 2];
    out.push(alongX ? { x: a, y: (b0 + b1) / 2, z: c.z, hx: ea, hy: (b1 - b0) / 2, hz: c.hz } : { x: c.x, y: (b0 + b1) / 2, z: a, hx: c.hx, hy: (b1 - b0) / 2, hz: ea });
  };
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a0, a1] = [edges[i]!, edges[i + 1]!];
    const mid = (a0 + a1) / 2;
    const gaps = cuts.filter((h) => h.a0 <= mid && h.a1 >= mid).map((h) => [Math.max(y0, h.y0), Math.min(y1, h.y1)] as const).sort((p, q) => p[0] - q[0]);
    let at = y0;
    for (const [g0, g1] of gaps) {
      add(a0, a1, at, g0);
      at = Math.max(at, g1);
    }
    add(a0, a1, at, y1);
  }
  return out;
}

/**
 * Which windows are open, and the holes that cuts in each wall panel. A room's simulation owns one; `open` and `close`
 * return the panels whose holes changed, for the physics to recut.
 */
/** Wall panels are filed by their plane in steps this size (m): a pane's plane finds them within a step either side. */
const PLANE_STEP = 0.5;
const planeKey = (building: string, axis: 'x' | 'z', at: number): string => `${building}|${axis}|${Math.round(at / PLANE_STEP)}`;

export class WindowHoles {
  /** Gone panes' holes and the wall panels they cut, worked out once per pane. */
  private panes = new Map<number, { holes: WallHole[]; chunks: number[] }>();
  private open = new Map<number, Set<number>>();
  /** Wall panels by building and facade plane (`planeKey`), worked out on first use. */
  private wallsByPlane: Map<string, Chunk[]> | null = null;

  constructor(
    private readonly map: GlassMap,
    private readonly chunks: readonly Chunk[],
  ) {}

  private paneOf(id: number): { holes: WallHole[]; chunks: number[] } {
    let p = this.panes.get(id);
    if (p) return p;
    const holes = paneHoles(this.map, id);
    const found: number[] = [];
    if (holes.length) {
      if (!this.wallsByPlane) {
        this.wallsByPlane = new Map();
        for (const c of this.chunks) {
          if (c.kind !== 'wall') continue;
          // A panel runs along x (thin in z) or along z: filed under its building, that axis and its plane.
          const axis = c.hx >= c.hz ? 'x' : 'z';
          const key = planeKey(c.building, axis, axis === 'x' ? c.z : c.x);
          const list = this.wallsByPlane.get(key);
          if (list) list.push(c);
          else this.wallsByPlane.set(key, [c]);
        }
      }
      const building = this.map.buildingOf(id);
      const seen = new Set<number>();
      for (const h of building ? holes : []) {
        const keys = h.at === undefined ? [...this.wallsByPlane.keys()].filter((k) => k.startsWith(`${building}|${h.axis}|`)) : [-1, 0, 1].map((d) => planeKey(building!, h.axis, h.at! + d * PLANE_STEP));
        for (const k of keys) {
          for (const c of this.wallsByPlane.get(k) ?? []) {
            if (seen.has(c.id) || !holeCuts(c, h)) continue;
            seen.add(c.id);
            found.push(c.id);
          }
        }
      }
      found.sort((a, b) => a - b);
    }
    p = { holes, chunks: found };
    this.panes.set(id, p);
    return p;
  }

  /** A pane's glass is gone (or back, `gone` false): the wall panels to recut. */
  set(id: number, gone: boolean): number[] {
    const pane = this.paneOf(id);
    const changed: number[] = [];
    for (const c of pane.chunks) {
      let set = this.open.get(c);
      if (gone) {
        if (!set) this.open.set(c, (set = new Set()));
        if (set.has(id)) continue;
        set.add(id);
      } else {
        if (!set?.delete(id)) continue;
        if (!set.size) this.open.delete(c);
      }
      changed.push(c);
    }
    return changed;
  }

  /** Whether any window of a building is open (a tower then draws its upper floors as chunks, with their rooms). */
  openIn(building: string): boolean {
    for (const c of this.open.keys()) if (this.chunks[c]?.building === building) return true;
    return false;
  }

  /** The holes through a wall panel now. */
  holesIn(chunk: number): WallHole[] {
    const set = this.open.get(chunk);
    if (!set) return [];
    return [...set].sort((p, q) => p - q).flatMap((id) => this.panes.get(id)!.holes);
  }
}
