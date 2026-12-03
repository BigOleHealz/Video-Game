/** Wire body for the burning buildings' state (building-fire.ts). codec.ts owns the header and dispatches here. */
export const BUILDING_FIRE_TYPE = 30;

/** Most cells one message carries. */
export const MAX_FIRE_CELLS = 4096;

/**
 * Server → everyone, when it changes (and to a newcomer): every fire cell that is burning or burnt out, with the tick
 * it was lit (its heat follows from that, fireHeat). Cells not listed are untouched. 6 bytes plus 7 a cell.
 */
export interface BuildingFireMessage {
  type: typeof BUILDING_FIRE_TYPE;
  revision: number;
  cells: { id: number; lit: number; burnt: boolean }[];
}

const CELL_BYTES = 2 + 4 + 1;

export class FireCodecError extends Error {}

export const buildingFireSize = (m: BuildingFireMessage): number => 4 + 2 + Math.min(m.cells.length, MAX_FIRE_CELLS) * CELL_BYTES;

export function writeBuildingFire(m: BuildingFireMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.revision >>> 0); o += 4;
  const list = m.cells.slice(0, MAX_FIRE_CELLS);
  view.setUint16(o, list.length); o += 2;
  for (const c of list) {
    view.setUint16(o, c.id); o += 2;
    view.setUint32(o, c.lit >>> 0); o += 4;
    view.setUint8(o, c.burnt ? 1 : 0); o += 1;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readBuildingFire(view: DataView, start: number, need: (bytes: number) => void): BuildingFireMessage {
  let o = start;
  need(6);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint16(o); o += 2;
  if (count > MAX_FIRE_CELLS) throw new FireCodecError('bad cell count');
  if (o + count * CELL_BYTES > view.byteLength) throw new FireCodecError('message truncated');
  const cells: BuildingFireMessage['cells'] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const lit = view.getUint32(o); o += 4;
    const burnt = view.getUint8(o) === 1; o += 1;
    cells.push({ id, lit, burnt });
  }
  return { type: BUILDING_FIRE_TYPE, revision, cells };
}
