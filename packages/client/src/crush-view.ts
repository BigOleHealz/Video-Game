import { CRUSH_CELLS, CRUSH_COLS, CRUSH_ROWS, Crush, crushLevel, isTank, stampCrush } from '@game/shared';

/**
 * How crushed each cell of a car's footprint is drawn (0 untouched, BELLY_AMOUNT under the hull's belly, 1 mashed under
 * a track), eased in so the car caves in under the tank instead of popping flat. The server's grid (shared crush.ts)
 * says where the tanks went; a tank drawn over a crushed car also stamps it here at once, so the dents land under the
 * tracks as you see them, not a round trip later. The server's grid catches up to the same cells.
 */
export const BELLY_AMOUNT = 0.5;
/** Seconds a cell takes to cave in all the way. */
export const COLLAPSE_TIME = 0.22;

/** A cell's drawn amount for a grid level. */
export const crushAmount = (level: number): number => (level >= Crush.Track ? 1 : level === Crush.Belly ? BELLY_AMOUNT : 0);

/**
 * The crush at a point in the car's footprint, blended between cell centres. `nx`, `nz` run -1..1 across (left to
 * right) and along (front to back) the footprint.
 */
export function sampleCrush(cells: ArrayLike<number>, nx: number, nz: number): number {
  const u = Math.min(CRUSH_COLS - 1, Math.max(0, ((nx + 1) / 2) * CRUSH_COLS - 0.5));
  const v = Math.min(CRUSH_ROWS - 1, Math.max(0, ((nz + 1) / 2) * CRUSH_ROWS - 0.5));
  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const c1 = Math.min(CRUSH_COLS - 1, c0 + 1);
  const r1 = Math.min(CRUSH_ROWS - 1, r0 + 1);
  const fu = u - c0;
  const fv = v - r0;
  const at = (c: number, r: number): number => cells[r * CRUSH_COLS + c] ?? 0;
  return (at(c0, r0) * (1 - fu) + at(c1, r0) * fu) * (1 - fv) + (at(c0, r1) * (1 - fu) + at(c1, r1) * fu) * fv;
}

interface CrushedCar {
  id: number;
  x: number;
  z: number;
  yaw: number;
  crushed?: boolean;
  crush?: number;
  crushCells?: ArrayLike<number>;
}

interface Hull {
  model?: number;
  x: number;
  z: number;
  yaw: number;
}

export class CrushView {
  private cells = new Map<number, { grid: number; now: Float32Array }>();
  /** Cars drawn whole last frame: one crushed from here on caves in; one first seen crushed (a joiner) starts caved in. */
  private whole = new Set<number>();
  private seen = new Set<number>();

  /** Sets `crushCells` on every crushed car, from its grid and the tanks drawn over it, eased on by `dt` (s). */
  update(cars: CrushedCar[], hulls: readonly Hull[], dt: number): void {
    this.seen.clear();
    const step = dt / COLLAPSE_TIME;
    for (const car of cars) {
      if (!car.crushed) {
        this.whole.add(car.id);
        continue;
      }
      this.seen.add(car.id);
      let grid = car.crush ?? 0;
      for (const t of hulls) if (isTank(t) && Math.abs(t.x - car.x) < 8 && Math.abs(t.z - car.z) < 8) grid = stampCrush(grid, car, t);
      let entry = this.cells.get(car.id);
      if (!entry) {
        entry = { grid: 0, now: new Float32Array(CRUSH_CELLS) };
        this.cells.set(car.id, entry);
        if (!this.whole.has(car.id)) for (let i = 0; i < CRUSH_CELLS; i++) entry.now[i] = crushAmount(crushLevel(grid, i));
      }
      // Never lower than either grid: the local stamp only runs ahead of the server's.
      entry.grid = grid;
      for (let i = 0; i < CRUSH_CELLS; i++) {
        const target = crushAmount(crushLevel(grid, i));
        const was = entry.now[i]!;
        if (was < target) entry.now[i] = Math.min(target, was + step);
      }
      car.crushCells = entry.now;
      this.whole.delete(car.id);
    }
    for (const id of this.cells.keys()) if (!this.seen.has(id)) this.cells.delete(id);
    // Forget whole cars that left view long ago; keep this frame's.
    if (this.whole.size > 512) this.whole.clear();
  }

  dispose(): void {
    this.cells.clear();
    this.whole.clear();
  }
}
