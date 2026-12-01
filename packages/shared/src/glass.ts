import type { BlockLayout, Footprint } from './world/block';
import { MODULE, planBuilding, sides, storeys } from './world/kit-plan';

/**
 * Breakable glass on the kit buildings. Every facade is a grid of cells, one wall module wide and one storey tall
 * (the ground floor is storey 0), exactly as `planBuilding` lays its pieces. A cell whose piece is glazed holds one
 * pane. Pane ids are global and stable for a layout: the building's index in `layout.buildings` in the high bits and
 * the cell's index within the building in the low 16, so the server and every client name the same pane alike.
 *
 * Only which panes are broken is state (the room's, sent as an append-only log like destroyed chunks). Shards are
 * client-only and seeded from the pane id.
 */

/** Kit pieces with glazing (the kit's `windows: 1` pieces, tools/assets/src/kit.ts). */
export const GLASS_PIECES: ReadonlySet<string> = new Set([
  'wall-window', 'wall-window-wide', 'wall-window-eyebrow', 'wall-porthole', 'wall-balcony', 'wall-curtain',
  'ground-storefront', 'ground-storefront-door', 'ground-door', 'ground-window',
]);

/** How far off a facade's plane (m) a point may be and still be on it: a bullet stops at the wall's collider, a little proud of the glass. */
const FACADE_TOLERANCE = 0.6;
/** Buildings are found through a grid of this cell size, m. */
const GRID = 32;

export const paneId = (building: number, local: number): number => building * 65536 + local;
export const paneBuilding = (id: number): number => Math.floor(id / 65536);
export const paneLocal = (id: number): number => id % 65536;

/** Where a pane sits: the cell's lower start corner on the facade, which way the facade runs and faces, and its size. */
export interface PaneRect {
  /** Start corner, at the bottom of the cell. */
  x: number;
  y: number;
  z: number;
  /** Unit direction the facade runs along. */
  dx: number;
  dz: number;
  /** Outward normal. */
  nx: number;
  nz: number;
  width: number;
  height: number;
}

interface Facade {
  ox: number;
  oz: number;
  dx: number;
  dz: number;
  length: number;
  /** Modules along it. */
  n: number;
  /** Index of its first column among the building's columns. */
  base: number;
}

interface Building {
  index: number;
  footprint: Footprint;
  facades: Facade[];
  ground: number;
  floors: number;
  floorHeight: number;
  /** Local cell indices that hold glass. */
  glass: Set<number>;
}

export class GlassMap {
  private buildings: Building[] = [];
  private grid = new Map<string, Building[]>();

  constructor(layout: BlockLayout) {
    layout.buildings.forEach((b, index) => {
      const s = storeys(b.h);
      let base = 0;
      const facades = sides(b, layout).map((side) => {
        const n = Math.max(1, Math.round(side.length / MODULE));
        const f: Facade = { ox: side.ox, oz: side.oz, dx: side.dx, dz: side.dz, length: side.length, n, base };
        base += n;
        return f;
      });
      const building: Building = { index, footprint: b, facades, ground: s.ground, floors: s.floors, floorHeight: s.floorHeight, glass: new Set() };
      // A glazed piece's origin is its cell's start corner: find the cell from a point just inside it.
      // The military base's buildings are drawn by their own module, with no kit windows to break, and `unbreakableGlass` ones keep theirs whole.
      for (const p of b.kind === 'base' || b.unbreakableGlass ? [] : planBuilding(b, layout)) {
        if (!GLASS_PIECES.has(p.piece)) continue;
        const along = 0.5;
        const local = this.cellOf(building, p.x + Math.cos(p.yaw) * along, p.y + 1, p.z - Math.sin(p.yaw) * along);
        if (local !== null) building.glass.add(local);
      }
      this.buildings.push(building);
      const [x0, x1, z0, z1] = [b.x - b.w / 2 - 1, b.x + b.w / 2 + 1, b.z - b.d / 2 - 1, b.z + b.d / 2 + 1];
      for (let gx = Math.floor(x0 / GRID); gx <= Math.floor(x1 / GRID); gx++) {
        for (let gz = Math.floor(z0 / GRID); gz <= Math.floor(z1 / GRID); gz++) {
          const key = `${gx},${gz}`;
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(building);
        }
      }
    });
  }

  /** Panes in the whole layout. */
  get count(): number {
    return this.buildings.reduce((n, b) => n + b.glass.size, 0);
  }

  /** The cell a point on a building's facade falls in (its local index), or null when it's off every facade, or in the parapet. */
  private cellOf(b: Building, x: number, y: number, z: number): number | null {
    let level: number;
    if (y < 0) return null;
    if (y < b.ground) level = 0;
    else {
      const f = Math.floor((y - b.ground) / b.floorHeight);
      if (f >= b.floors) return null;
      level = 1 + f;
    }
    let best: number | null = null;
    let bestOff = FACADE_TOLERANCE;
    for (const f of b.facades) {
      // Outward normal is direction x up.
      const nx = -f.dz;
      const nz = f.dx;
      const rx = x - f.ox;
      const rz = z - f.oz;
      const along = rx * f.dx + rz * f.dz;
      const off = Math.abs(rx * nx + rz * nz);
      if (along < 0 || along > f.length || off > bestOff) continue;
      const col = Math.min(f.n - 1, Math.floor(along / (f.length / f.n)));
      bestOff = off;
      best = (f.base + col) * (b.floors + 1) + level;
    }
    return best;
  }

  /** The pane at a point on a facade (a bullet's or a blow's hit point), or null where there is no glass. */
  paneAt(x: number, y: number, z: number): number | null {
    for (const b of this.grid.get(`${Math.floor(x / GRID)},${Math.floor(z / GRID)}`) ?? []) {
      const local = this.cellOf(b, x, y, z);
      if (local !== null && b.glass.has(local)) return paneId(b.index, local);
    }
    return null;
  }

  /** Every pane with its middle within `r` of a point (a blast, or something falling past). */
  panesNear(x: number, y: number, z: number, r: number): number[] {
    const out: number[] = [];
    const seen = new Set<Building>();
    for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) {
      for (let gz = Math.floor((z - r) / GRID); gz <= Math.floor((z + r) / GRID); gz++) {
        for (const b of this.grid.get(`${gx},${gz}`) ?? []) {
          if (seen.has(b)) continue;
          seen.add(b);
          const fp = b.footprint;
          // Too far from the whole building: skip its panes.
          const ex = Math.max(0, Math.abs(x - fp.x) - fp.w / 2);
          const ez = Math.max(0, Math.abs(z - fp.z) - fp.d / 2);
          if (Math.hypot(ex, ez) > r) continue;
          for (const local of b.glass) {
            const p = this.rectOf(b, local);
            const cx = p.x + p.dx * p.width / 2;
            const cy = p.y + p.height / 2;
            const cz = p.z + p.dz * p.width / 2;
            if (Math.hypot(cx - x, cy - y, cz - z) <= r) out.push(paneId(b.index, local));
          }
        }
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** Every pane id in the layout, ascending. */
  ids(): number[] {
    const out: number[] = [];
    for (const b of this.buildings) for (const local of [...b.glass].sort((x, y) => x - y)) out.push(paneId(b.index, local));
    return out;
  }

  /** Whether an id names a pane in this layout. */
  has(id: number): boolean {
    return this.buildings[paneBuilding(id)]?.glass.has(paneLocal(id)) ?? false;
  }

  /** Where a pane sits, for shards and for finding its glass in the merged meshes. */
  rect(id: number): PaneRect | null {
    const b = this.buildings[paneBuilding(id)];
    if (!b || !b.glass.has(paneLocal(id))) return null;
    return this.rectOf(b, paneLocal(id));
  }

  /** The building (its layout id) a pane belongs to. */
  buildingOf(id: number): string | null {
    return this.buildings[paneBuilding(id)]?.footprint.id ?? null;
  }

  private rectOf(b: Building, local: number): PaneRect {
    const level = local % (b.floors + 1);
    const column = Math.floor(local / (b.floors + 1));
    const f = b.facades.find((s) => column >= s.base && column < s.base + s.n)!;
    const width = f.length / f.n;
    const along = (column - f.base) * width;
    const y = level === 0 ? 0 : b.ground + (level - 1) * b.floorHeight;
    return { x: f.ox + f.dx * along, y, z: f.oz + f.dz * along, dx: f.dx, dz: f.dz, nx: -f.dz, nz: f.dx, width, height: level === 0 ? b.ground : b.floorHeight };
  }
}
