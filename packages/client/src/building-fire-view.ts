import { cellHeat, type BuildingFireMessage, type FireCells } from '@game/shared';

/** What the view draws with (fx.ts cellFire and fireColumn). */
export interface BuildingFireFx {
  cellFire(key: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, heat: number, dt: number): void;
  column(key: number, x: number, y: number, z: number, strength: number, spread: number, dt: number): void;
}

/** Rooms drawn in flames at once, nearest the camera first, and buildings with a smoke column, by tier. */
export const FIRE_BUDGET = { low: { rooms: 4, columns: 2 }, medium: { rooms: 10, columns: 6 }, high: { rooms: 16, columns: 8 } } as const;
/** Rooms further than this (m) from the camera aren't drawn in flames (their building's column shows the fire). */
const FLAME_RANGE = 160;

/** A small integer hash to 0..1 (each room's flames stand in the same spots every frame). */
function spot(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

interface Column {
  building: number;
  x: number;
  y: number;
  z: number;
  strength: number;
  spread: number;
  d: number;
}

/**
 * The burning buildings, drawn from the server's fire state (building-fire.ts): flames in the nearest burning rooms
 * and a smoke column over each burning building, all from the shared particle layers (no meshes, no lights of its
 * own: the effects' one fire light follows the nearest flames where the tier has it).
 */
export class BuildingFireView {
  /** Burning cells: the tick each was lit. */
  readonly lit = new Map<number, number>();
  /** Burnt-out cells. */
  readonly burnt = new Set<number>();
  private readonly drawn = new Set<number>();
  /** The rooms drawn in flames this frame and how hot, for the flame sheets (flames). */
  private readonly drawnHeat = new Map<number, number>();
  private readonly columns = new Set<number>();

  constructor(
    private readonly cells: FireCells,
    private readonly fx: BuildingFireFx,
    private readonly budget: { rooms: number; columns: number },
  ) {}

  /** The server's state: every burning cell (burnt-out ones draw nothing yet). */
  apply(message: BuildingFireMessage): void {
    this.lit.clear();
    this.burnt.clear();
    for (const c of message.cells) {
      if (c.id >= this.cells.cells.length) continue;
      if (c.burnt) this.burnt.add(c.id);
      else this.lit.set(c.id, c.lit);
    }
  }

  /** How many cells burn. */
  get burning(): number {
    return this.lit.size;
  }

  /** A building stood up again: its fire is out. */
  restore(index: number): void {
    for (const id of this.cells.inBuilding(index)) {
      this.lit.delete(id);
      this.burnt.delete(id);
    }
  }

  update(tick: number, cx: number, cy: number, cz: number, dt: number): void {
    const rooms: { id: number; heat: number; d: number }[] = [];
    const byBuilding = new Map<number, Column & { heat: number; n: number; x0: number; x1: number; z0: number; z1: number }>();
    for (const [id, at] of this.lit) {
      const heat = cellHeat(at, tick);
      if (heat <= 0) continue;
      const c = this.cells.cells[id]!;
      const x = (c.x0 + c.x1) / 2;
      const z = (c.z0 + c.z1) / 2;
      const d = Math.hypot(x - cx, (c.y0 + c.y1) / 2 - cy, z - cz);
      if (d < FLAME_RANGE) rooms.push({ id, heat, d });
      let col = byBuilding.get(c.building);
      if (!col) byBuilding.set(c.building, (col = { building: c.building, x: 0, y: -Infinity, z: 0, strength: 0, spread: 0, d: 0, heat: 0, n: 0, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
      col.heat += heat;
      col.n++;
      col.y = Math.max(col.y, c.y1);
      col.x0 = Math.min(col.x0, c.x0);
      col.x1 = Math.max(col.x1, c.x1);
      col.z0 = Math.min(col.z0, c.z0);
      col.z1 = Math.max(col.z1, c.z1);
    }
    // Nearest first, a room dying away counting as further off than one in full blaze beside it.
    rooms.sort((a, b) => a.d * (1.6 - a.heat) - b.d * (1.6 - b.heat));
    const now = new Set<number>();
    for (const r of rooms.slice(0, this.budget.rooms)) {
      const c = this.cells.cells[r.id]!;
      this.fx.cellFire(r.id, c.x0, c.x1, c.y0, c.y1, c.z0, c.z1, r.heat, dt);
      now.add(r.id);
    }
    for (const id of this.drawn) if (!now.has(id)) this.fx.cellFire(id, 0, 0, 0, 0, 0, 0, 0, dt);
    this.drawnHeat.clear();
    for (const r of rooms.slice(0, this.budget.rooms)) this.drawnHeat.set(r.id, r.heat);
    this.drawn.clear();
    for (const id of now) this.drawn.add(id);

    const columns: Column[] = [];
    for (const col of byBuilding.values()) {
      const total = this.cells.inBuilding(col.building).length;
      // Strength: how much of the building is alight, a few rooms already a good column.
      const strength = Math.min(1, 0.35 + col.heat / Math.max(3, total * 0.5));
      const x = (col.x0 + col.x1) / 2;
      const z = (col.z0 + col.z1) / 2;
      columns.push({ building: col.building, x, y: col.y, z, strength, spread: Math.min(10, Math.max(3, Math.min(col.x1 - col.x0, col.z1 - col.z0) * 0.6)), d: Math.hypot(x - cx, z - cz) });
    }
    columns.sort((a, b) => a.d - b.d);
    const shown = new Set<number>();
    for (const c of columns.slice(0, this.budget.columns)) {
      this.fx.column(c.building, c.x, c.y, c.z, c.strength, c.spread, dt);
      shown.add(c.building);
    }
    for (const b of this.columns) if (!shown.has(b)) this.fx.column(b, 0, 0, 0, 0, 0, dt);
    this.columns.clear();
    for (const b of shown) this.columns.add(b);
  }

  /** Where the nearest burning rooms roar (at most `most`), for the fire sound: ids clear of the other fires'. */
  sounds(most = 3): { id: number; x: number; y: number; z: number }[] {
    const out: { id: number; x: number; y: number; z: number }[] = [];
    for (const id of this.drawnHeat.keys()) {
      if (out.length >= most) break;
      const c = this.cells.cells[id]!;
      out.push({ id: 0x40000 + id, x: (c.x0 + c.x1) / 2, y: c.y0 + 1, z: (c.z0 + c.z1) / 2 });
    }
    return out;
  }

  /**
   * The flame sheets (fire-sheets.ts) in the rooms drawn in flames: a fire spread over each room's floor, licking up
   * toward its ceiling, seen through the windows and the breaches, and one out at a seeded window of its facade.
   * `add` takes a pool-like fire (id, a point, its radius, its heat). Ids sit far above the Molotov pools' (u16).
   */
  flames(add: (id: number, x: number, y: number, z: number, radius: number, heat: number) => void): void {
    for (const [id, heat] of this.drawnHeat) {
      const c = this.cells.cells[id]!;
      const w = c.x1 - c.x0;
      const d = c.z1 - c.z0;
      const r = Math.min(1.6, Math.max(0.8, Math.min(w, d) * 0.22));
      const base = 0x10000 + id * 4;
      // Three fires over the floor, at seeded spots, so a room's flames stand still frame to frame.
      for (let i = 0; i < 3; i++) {
        const u = spot(id * 7 + i);
        const v = spot(id * 13 + i + 5);
        add(base + i, c.x0 + w * (0.2 + 0.6 * u), c.y0 + 0.15, c.z0 + d * (0.2 + 0.6 * v), r, heat * (0.8 + 0.2 * u));
      }
      // And one licking out of the facade at half height, where a window would be.
      const side = Math.floor(spot(id * 29) * 4);
      const along = 0.25 + 0.5 * spot(id * 31);
      const x = side === 0 ? c.x0 - 0.3 : side === 1 ? c.x1 + 0.3 : c.x0 + w * along;
      const z = side === 2 ? c.z0 - 0.3 : side === 3 ? c.z1 + 0.3 : c.z0 + d * along;
      if (heat > 0.6) add(base + 3, x, c.y0 + Math.min(1.6, (c.y1 - c.y0) * 0.45), z, r * 0.6, heat);
    }
  }

  dispose(): void {
    this.drawnHeat.clear();
    for (const id of this.drawn) this.fx.cellFire(id, 0, 0, 0, 0, 0, 0, 0, 0);
    for (const b of this.columns) this.fx.column(b, 0, 0, 0, 0, 0, 0);
    this.lit.clear();
    this.burnt.clear();
    this.drawn.clear();
    this.columns.clear();
  }
}
