import type { BlockLayout, Footprint } from './block';

/** Streaming cell edge in metres (docs/PLAN.md: about 64 m). Cell (0, 0) spans x 0..64, z 0..64. */
export const CELL_SIZE = 64;

export interface CellId {
  cx: number;
  cz: number;
}

export const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

export function cellOf(x: number, z: number): CellId {
  return { cx: Math.floor(x / CELL_SIZE), cz: Math.floor(z / CELL_SIZE) };
}

/** Distance from a point to the nearest edge of a cell (0 inside it). */
export function cellDistance(cx: number, cz: number, x: number, z: number): number {
  const dx = Math.max(cx * CELL_SIZE - x, 0, x - (cx + 1) * CELL_SIZE);
  const dz = Math.max(cz * CELL_SIZE - z, 0, z - (cz + 1) * CELL_SIZE);
  return Math.hypot(dx, dz);
}

/** Every cell with any part within `radius` of the point, nearest first. A negative radius gives none. */
export function cellsInRadius(x: number, z: number, radius: number): CellId[] {
  if (radius < 0) return [];
  const out: (CellId & { d: number })[] = [];
  const min = cellOf(x - radius, z - radius);
  const max = cellOf(x + radius, z + radius);
  for (let cx = min.cx; cx <= max.cx; cx++) {
    for (let cz = min.cz; cz <= max.cz; cz++) {
      const d = cellDistance(cx, cz, x, z);
      if (d <= radius) out.push({ cx, cz, d });
    }
  }
  out.sort((a, b) => a.d - b.d || a.cx - b.cx || a.cz - b.cz);
  return out.map(({ cx, cz }) => ({ cx, cz }));
}

/** The buildings owned by each cell: a building belongs to the cell holding its centre. */
export function buildingsByCell(layout: BlockLayout): Map<string, Footprint[]> {
  const out = new Map<string, Footprint[]>();
  for (const b of layout.buildings) {
    const { cx, cz } = cellOf(b.x, b.z);
    const key = cellKey(cx, cz);
    const list = out.get(key);
    if (list) list.push(b);
    else out.set(key, [b]);
  }
  return out;
}
