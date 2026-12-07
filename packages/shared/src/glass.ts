import { BANK_LAYOUT } from './bank/building';
import { BANK } from './bank/geometry';
import { TICK_HZ } from './constants';
import { bespokeGlass, boxPanes, doorGlassBox, glazedDoors, overlookGlass } from './glass-sources';
import { OVERLOOK } from './world/lantern-park';
import { HOUSES } from './estates/houses';
import type { BlockLayout, Footprint } from './world/block';
import { MODULE, plannedPieces, sides, storeys, towerWalkIn, type Storeys } from './world/kit-plan';

/**
 * Breakable glass on the kit buildings. Every facade is a grid of cells, one wall module wide and one storey tall
 * (the ground floor is storey 0), exactly as `planBuilding` lays its pieces. A cell whose piece is glazed holds one
 * pane. Pane ids are global and stable for a layout: the building's index in `layout.buildings` in the high bits and
 * the cell's index within the building in the low 16, so the server and every client name the same pane alike.
 *
 * Each pane has a level, as car windows do (car-glass.ts): 0 whole, 1 holed, 2 spider-webbed, 3 gone. Levels are the
 * room's state, sent as changes (a pane id with its level packed into one u32); a pane mended after GLASS_REPAIR_TICKS
 * goes back to 0. Where the holes sit, the shards and the sound are the clients'.
 *
 * Only buildings the kit draws have kit panes; walk-in and bespoke buildings draw their own glass, so they have no grid
 * of panes. The bank has its own: its ground-storey windows on the avenue and the street (BANK_LAYOUT's 'pane' parts).
 */

/** A pane's levels, like a car window's. */
export const PANE_WHOLE = 0;
export const PANE_HOLED = 1;
export const PANE_WEBBED = 2;
export const PANE_GONE = 3;

/** A broken or cracked pane is mended this long after its last hit (ticks), like the mansions' walls: ten minutes. */
export const GLASS_REPAIR_TICKS = 600 * TICK_HZ;
/** ...once nobody is within this many metres of it to watch the glass come back. */
export const GLASS_REPAIR_CLEAR = 120;

/** Pane ids fit in 30 bits; the level rides in the top two of the u32 on the wire. */
const ID_BITS = 0x3fffffff;
/** One pane's level, as the snapshot carries it. */
export const glassEntry = (id: number, level: number): number => ((level & 3) * 0x40000000) + (id & ID_BITS);
export const entryPane = (entry: number): number => entry % 0x40000000;
export const entryLevel = (entry: number): number => Math.floor(entry / 0x40000000) & 3;

/** Kit pieces with glazing (the kit's `windows: 1` pieces, tools/assets/src/kit.ts). */
export const GLASS_PIECES: ReadonlySet<string> = new Set([
  'wall-window', 'wall-window-wide', 'wall-window-eyebrow', 'wall-porthole', 'wall-balcony', 'wall-curtain',
  'ground-storefront', 'ground-storefront-door', 'ground-storefront-door-open', 'ground-door', 'ground-window', 'ground-window-house',
]);

/**
 * Where the glass is in each glazed piece (x along the facade from the module's start, y up, in the piece's own frame
 * before the placement's stretch): the hole in the wall a round can go through. Everywhere else in the cell is wall.
 * Mirrors tools/assets/src/kit.ts (the porthole by the square round its circle).
 */
export const GLASS_OPENINGS: Readonly<Record<string, { x0: number; x1: number; y0: number; y1: number }>> = {
  'wall-window': { x0: 0.8, x1: 2.2, y0: 0.9, y1: 2.6 },
  'wall-window-wide': { x0: 0.35, x1: 2.65, y0: 1.0, y1: 2.5 },
  'wall-window-eyebrow': { x0: 0.4, x1: 2.6, y0: 1.0, y1: 2.5 },
  'wall-porthole': { x0: 1.05, x1: 1.95, y0: 1.35, y1: 2.25 },
  'wall-balcony': { x0: 0.6, x1: 2.4, y0: 0, y1: 2.5 },
  'wall-curtain': { x0: 0, x1: 3, y0: 0.7, y1: 3.5 },
  'ground-storefront': { x0: 0.2, x1: 2.8, y0: 0.5, y1: 3.2 },
  'ground-storefront-door': { x0: 0.2, x1: 2.8, y0: 0, y1: 3.2 },
  'ground-storefront-door-open': { x0: 1.3, x1: 2.8, y0: 0.5, y1: 3.2 },
  'ground-door': { x0: 0.8, x1: 2.2, y0: 0, y1: 2.7 },
  'ground-window': { x0: 0.6, x1: 2.4, y0: 1.0, y1: 3.0 },
  'ground-window-house': { x0: 0.4, x1: 2.6, y0: 0.7, y1: 2.5 },
};
/** A round this close outside a window's hole (m) still goes through it: the frame is thin. */
const OPENING_MARGIN = 0.05;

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

/**
 * Where an intact tower's glass stops having its rooms drawn behind it (its top third, two to four storeys: they show
 * only once it is damaged, or from inside), or Infinity for a low-rise walk-in.
 */
function towerUpper(b: Footprint, s: Storeys): number {
  if (!towerWalkIn(b, s)) return Infinity;
  const levels = s.floors + 1;
  const upper = Math.min(4, Math.max(2, Math.round(levels / 3)));
  return s.ground + (levels - upper - 1) * s.floorHeight;
}

interface Building {
  index: number;
  /** Panes placed by hand (the bank's), by local index, instead of the kit's grid. */
  custom?: Map<number, PaneRect>;
  /**
   * The kit's buildings are hollow behind their glass; walk-in ones have a real room there. Panes from this height up
   * are hollow: 0 for a kit shell, never for a low-rise walk-in, and a tower's upper floors only (its lobby and lower
   * floors are walk-in rooms; its upper floors' rooms are drawn only once it is damaged).
   */
  hollowFrom: number;
  footprint: Footprint;
  facades: Facade[];
  ground: number;
  floors: number;
  floorHeight: number;
  /** Local cell indices that hold glass. */
  glass: Set<number>;
  /** Where each kit pane's glass is in its cell, by local index: along the facade (m from the facade's start) and up (m). */
  openings: Map<number, { a0: number; a1: number; y0: number; y1: number; piece: string; start: number; sx: number; py: number; sy: number }>;
  /** Of those, the cells whose glass you see through (the storefronts' clear shop glass, not the mirrored windows). */
  clear: Set<number>;
  /** Where its glass is (x0, x1, z0, z1): the footprint, or for hand-placed panes the panes themselves (a mansion's glass runs out into its grounds). */
  bounds: [number, number, number, number];
}

export class GlassMap {
  private buildings: Building[] = [];
  private grid = new Map<string, Building[]>();
  /** Panes with no collider behind them (a mansion's glass doors, the overlook's balustrade): rounds meet them by ray test. */
  private free: { id: number; rect: PaneRect }[] = [];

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
      const building: Building = { index, footprint: b, facades, ground: s.ground, floors: s.floors, floorHeight: s.floorHeight, glass: new Set(), openings: new Map(), clear: new Set(), hollowFrom: !b.destructible ? 0 : towerUpper(b, s), bounds: [b.x - b.w / 2 - 1, b.x + b.w / 2 + 1, b.z - b.d / 2 - 1, b.z + b.d / 2 + 1] };
      // A glazed piece's origin is its cell's start corner: find the cell from a point just inside it.
      // Only the kit's own buildings: the military base, the walk-in buildings and the bespoke ones draw their own
      // glass (a kit pane there would break nothing but stamp a hole in the air), and `unbreakableGlass` ones keep theirs whole.
      const kitDrawn = b.kind !== 'base' && !b.unbreakableGlass && !b.open && !b.bespoke;
      if (b.id === 'bank' && !b.unbreakableGlass && Math.abs(b.x - (BANK.west + BANK.east) / 2) < 0.5) {
        building.custom = bankPanes();
        building.hollowFrom = Infinity;
        for (const local of building.custom.keys()) building.glass.add(local);
      }
      // The mansions, the club and the café draw their own glass: hand-placed panes, with real rooms behind them.
      const own = bespokeGlass(b);
      if (own) {
        building.custom = new Map();
        // The mansions' and the club's have real rooms behind them; the base's buildings are solid blocks.
        building.hollowFrom = b.kind === 'base' ? 0 : Infinity;
        for (const g of own) {
          const rect = boxPanes(g, { x: b.x, z: b.z });
          if (rect) building.custom.set(building.custom.size, rect);
        }
        // A mansion's glazed doors: a pane each, hit by their own ray test (a doorway has no collider for a round to meet).
        const house = HOUSES.find((h) => h.buildings[0] === b.id);
        for (const d of house ? glazedDoors(house) : []) {
          const rect = boxPanes(doorGlassBox(d), { x: b.x, z: b.z });
          if (!rect) continue;
          this.free.push({ id: paneId(index, building.custom.size), rect });
          building.custom.set(building.custom.size, rect);
        }
        for (const local of building.custom.keys()) building.glass.add(local);
      }
      for (const p of kitDrawn ? plannedPieces(b, layout) : []) {
        if (!GLASS_PIECES.has(p.piece)) continue;
        const along = 0.5;
        const local = this.cellOf(building, p.x + Math.cos(p.yaw) * along, p.y + 1, p.z - Math.sin(p.yaw) * along);
        if (local === null) continue;
        building.glass.add(local);
        if (p.piece.startsWith('ground-storefront')) building.clear.add(local);
        const o = GLASS_OPENINGS[p.piece];
        const f = facades.find((side) => Math.abs(side.dx - Math.cos(p.yaw)) < 1e-6 && Math.abs(side.dz + Math.sin(p.yaw)) < 1e-6);
        if (o && f) {
          const start = (p.x - f.ox) * f.dx + (p.z - f.oz) * f.dz;
          building.openings.set(local, { a0: start + o.x0 * p.sx, a1: start + o.x1 * p.sx, y0: p.y + o.y0 * p.sy, y1: p.y + o.y1 * p.sy, piece: p.piece, start, sx: p.sx, py: p.y, sy: p.sy });
        }
      }
      this.buildings.push(building);
      this.register(building, !!own);
    });
    // Lantern Point's overlook: a glass balustrade on the seawall, its panes hit by their own ray test.
    if (layout.buildings.some((b) => b.id === 'estate-palazzo-mare')) {
      const centre = { x: (OVERLOOK.west + OVERLOOK.east) / 2, z: (OVERLOOK.north + OVERLOOK.south) / 2 };
      const footprint: Footprint = { id: 'lantern-overlook', kind: 'house', x: centre.x, z: centre.z, w: OVERLOOK.east - OVERLOOK.west, d: OVERLOOK.south - OVERLOOK.north, h: 1 };
      const building: Building = { index: this.buildings.length, footprint, facades: [], ground: 0, floors: 0, floorHeight: 3, glass: new Set(), openings: new Map(), clear: new Set(), hollowFrom: Infinity, bounds: [0, 0, 0, 0], custom: new Map() };
      for (const g of overlookGlass()) {
        const rect = boxPanes(g, centre);
        if (!rect) continue;
        this.free.push({ id: paneId(building.index, building.custom!.size), rect });
        building.custom!.set(building.custom!.size, rect);
      }
      for (const local of building.custom!.keys()) building.glass.add(local);
      this.buildings.push(building);
      this.register(building, true);
    }
  }

  /** Files a building in the grid by where its glass is: its footprint, or for hand-placed panes the panes themselves (a mansion's glass runs out into its grounds). */
  private register(building: Building, hand: boolean): void {
    if (building.custom?.size && hand) {
      const xs = [...building.custom.values()].flatMap((r) => [r.x, r.x + r.dx * r.width]);
      const zs = [...building.custom.values()].flatMap((r) => [r.z, r.z + r.dz * r.width]);
      building.bounds = [Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...zs) - 1, Math.max(...zs) + 1];
    }
    const [x0, x1, z0, z1] = building.bounds;
    for (let gx = Math.floor(x0 / GRID); gx <= Math.floor(x1 / GRID); gx++) {
      for (let gz = Math.floor(z0 / GRID); gz <= Math.floor(z1 / GRID); gz++) {
        const key = `${gx},${gz}`;
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, (list = []));
        list.push(building);
      }
    }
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
      if (b.custom) {
        for (const [local, r] of b.custom) if (onRect(r, x, y, z)) return paneId(b.index, local);
        continue;
      }
      const local = this.cellOf(b, x, y, z);
      if (local !== null && b.glass.has(local)) return paneId(b.index, local);
    }
    return null;
  }

  /**
   * Whether a point on a pane's cell (a round's hit point on its wall, either face) is in the hole the glass fills, not
   * the wall round it. Hand-placed panes are their glass exactly, so any point on one is.
   */
  inOpening(id: number, x: number, y: number, z: number): boolean {
    const b = this.buildings[paneBuilding(id)];
    if (!b || !b.glass.has(paneLocal(id))) return false;
    if (b.custom) return true;
    const o = b.openings.get(paneLocal(id));
    if (!o) return true;
    if (y < o.y0 - OPENING_MARGIN || y > o.y1 + OPENING_MARGIN) return false;
    const column = Math.floor(paneLocal(id) / (b.floors + 1));
    const f = b.facades.find((s) => column >= s.base && column < s.base + s.n)!;
    const along = (x - f.ox) * f.dx + (z - f.oz) * f.dz;
    return along >= o.a0 - OPENING_MARGIN && along <= o.a1 + OPENING_MARGIN;
  }

  /**
   * A kit pane's glass hole in world space: the axis its facade runs along, the hole's span on it, its heights and the
   * kit piece. Null for hand-placed panes and panes without a kit opening.
   */
  opening(id: number, rect?: { x0: number; x1: number; y0: number; y1: number }): { axis: 'x' | 'z'; a0: number; a1: number; y0: number; y1: number; piece: string } | null {
    const b = this.buildings[paneBuilding(id)];
    if (!b || b.custom || !b.glass.has(paneLocal(id))) return null;
    const o = b.openings.get(paneLocal(id));
    if (!o) return null;
    const column = Math.floor(paneLocal(id) / (b.floors + 1));
    const f = b.facades.find((s) => column >= s.base && column < s.base + s.n);
    if (!f) return null;
    const alongX = Math.abs(f.dx) > 0.5;
    const [o0, d] = alongX ? [f.ox, f.dx] : [f.oz, f.dz];
    // `rect`: another part of the piece than its glass, in the piece's own frame (m along it from its start, m up).
    const [a0, a1, y0, y1] = rect ? [o.start + rect.x0 * o.sx, o.start + rect.x1 * o.sx, o.py + rect.y0 * o.sy, o.py + rect.y1 * o.sy] : [o.a0, o.a1, o.y0, o.y1];
    const [p, q] = [o0 + d * a0, o0 + d * a1];
    return { axis: alongX ? 'x' : 'z', a0: Math.min(p, q), a1: Math.max(p, q), y0, y1, piece: o.piece };
  }

  /** Every pane whose middle is within `r` of (x, z) in plan, any height. */
  panesNearFlat(x: number, z: number, r: number): number[] {
    return this.panesNear(x, 0, z, r, true);
  }

  /** Every pane with its middle within `r` of a point (a blast, or something falling past); `flat`: in plan only. */
  panesNear(x: number, y: number, z: number, r: number, flat = false): number[] {
    const out: number[] = [];
    const seen = new Set<Building>();
    for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) {
      for (let gz = Math.floor((z - r) / GRID); gz <= Math.floor((z + r) / GRID); gz++) {
        for (const b of this.grid.get(`${gx},${gz}`) ?? []) {
          if (seen.has(b)) continue;
          seen.add(b);
          // Too far from the whole building (or its glass): skip its panes.
          const [bx0, bx1, bz0, bz1] = b.bounds;
          const ex = Math.max(0, bx0 - x, x - bx1);
          const ez = Math.max(0, bz0 - z, z - bz1);
          if (Math.hypot(ex, ez) > r) continue;
          for (const local of b.glass) {
            const p = this.rectOf(b, local);
            const cx = p.x + p.dx * p.width / 2;
            const cy = p.y + p.height / 2;
            const cz = p.z + p.dz * p.width / 2;
            if (Math.hypot(cx - x, flat ? 0 : cy - y, cz - z) <= r) out.push(paneId(b.index, local));
          }
        }
      }
    }
    return out.sort((a, b) => a - b);
  }

  /**
   * The doors' glass a ray (a unit direction from a point) meets within `max` m, nearest first. A doorway has no
   * collider, so a round meets its glass here rather than in the physics world.
   */
  doorsAlong(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { id: number; t: number }[] {
    const out: { id: number; t: number }[] = [];
    for (const { id, rect: r } of this.free) {
      const den = dx * r.nx + dz * r.nz;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((r.x - ox) * r.nx + (r.z - oz) * r.nz) / den;
      if (t < 0 || t > max) continue;
      const along = (ox + dx * t - r.x) * r.dx + (oz + dz * t - r.z) * r.dz;
      const y = oy + dy * t;
      if (along >= 0 && along <= r.width && y >= r.y && y <= r.y + r.height) out.push({ id, t });
    }
    return out.sort((a, b) => a.t - b.t);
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

  /** Whether a pane has an empty kit shell behind it (true), or a real room (a walk-in building, or a destructible one's floors). */
  hollow(id: number): boolean {
    const b = this.buildings[paneBuilding(id)];
    if (!b || b.hollowFrom === Infinity) return false;
    return b.hollowFrom === 0 || (this.rect(id)?.y ?? 0) >= b.hollowFrom - 0.05;
  }

  /**
   * Whether a pane has a walk-in building's real rooms behind it, which are drawn only near the camera: far away it
   * shows a painted room like a hollow building's (client shop-rooms.ts).
   */
  farRoom(id: number): boolean {
    const b = this.buildings[paneBuilding(id)];
    // The kit's walk-ins only: hand-placed glass (a mansion's) has its own rooms drawn whenever the house is.
    return !!b && !b.custom && !!b.footprint.destructible && !this.hollow(id);
  }

  /** Whether a pane is clear shop glass you see into (a storefront's), rather than a mirrored window. */
  clear(id: number): boolean {
    return this.buildings[paneBuilding(id)]?.clear.has(paneLocal(id)) ?? false;
  }

  /** The kind of building a pane belongs to (its layout footprint's `kind`). */
  kindOf(id: number): string | null {
    return this.buildings[paneBuilding(id)]?.footprint.kind ?? null;
  }

  /** How deep the building goes behind a pane (m), straight in from its facade. */
  depthBehind(id: number): number {
    const b = this.buildings[paneBuilding(id)];
    const r = this.rect(id);
    if (!b || !r) return 0;
    return Math.abs(r.nx) > 0.5 ? b.footprint.w : b.footprint.d;
  }

  /** Whether the pane's rect is its glass exactly (hand-placed panes), not a whole storey-high cell of the facade. */
  exact(id: number): boolean {
    return !!this.buildings[paneBuilding(id)]?.custom;
  }

  /** The building (its layout id) a pane belongs to. */
  buildingOf(id: number): string | null {
    return this.buildings[paneBuilding(id)]?.footprint.id ?? null;
  }

  private rectOf(b: Building, local: number): PaneRect {
    const own = b.custom?.get(local);
    if (own) return own;
    const level = local % (b.floors + 1);
    const column = Math.floor(local / (b.floors + 1));
    const f = b.facades.find((s) => column >= s.base && column < s.base + s.n)!;
    const width = f.length / f.n;
    const along = (column - f.base) * width;
    const y = level === 0 ? 0 : b.ground + (level - 1) * b.floorHeight;
    return { x: f.ox + f.dx * along, y, z: f.oz + f.dz * along, dx: f.dx, dz: f.dz, nx: -f.dz, nz: f.dx, width, height: level === 0 ? b.ground : b.floorHeight };
  }
}

/** A point on a hand-placed pane: within it, and within the facade tolerance of its plane. */
function onRect(r: PaneRect, x: number, y: number, z: number): boolean {
  const rx = x - r.x;
  const rz = z - r.z;
  const along = rx * r.dx + rz * r.dz;
  const off = rx * r.nx + rz * r.nz;
  return along >= 0 && along <= r.width && y >= r.y && y <= r.y + r.height && Math.abs(off) <= FACADE_TOLERANCE;
}

/**
 * The bank's breakable windows: the glass of each ground-storey bay on its outer faces (the 'pane' parts that face out,
 * from sill to head), as rects on the glass's own plane. Local ids are their order in BANK_LAYOUT.parts.
 */
function bankPanes(): Map<number, PaneRect> {
  const out = new Map<number, PaneRect>();
  BANK_LAYOUT.parts.forEach((p, i) => {
    if (p.surface !== 'pane' || !p.face || p.bottom > 1.5) return;
    const { alongX, side } = p.face;
    const width = alongX ? p.w : p.d;
    // Outer faces only (the security partitions are glass too, inside).
    const line = alongX ? (side > 0 ? BANK.south : BANK.north) : side > 0 ? BANK.east : BANK.west;
    if (width < 0.8 || Math.abs((alongX ? p.z : p.x) - line) > 0.3) return;
    // The outward normal, and the run direction that keeps it on the left of up (as the kit's facades do).
    const nx = alongX ? 0 : side;
    const nz = alongX ? side : 0;
    const dx = nz;
    const dz = -nx;
    const half = width / 2;
    out.set(i, { x: p.x - dx * half, y: p.bottom, z: p.z - dz * half, dx, dz, nx, nz, width, height: p.top - p.bottom });
  });
  return out;
}
