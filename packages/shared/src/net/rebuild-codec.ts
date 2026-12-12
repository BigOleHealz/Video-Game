/** Wire body for destructible buildings standing up again (destruction.ts `restore`). codec.ts owns the header. */
export const REBUILD_TYPE = 25;

/** Most buildings one message names. */
export const MAX_REBUILDS = 255;

/**
 * Server → everyone in the room, the moment it happens: these destructible buildings (by index among the layout's
 * destructible buildings) stand whole again. Their chunks leave the room's destroyed list, so a newcomer never hears of
 * them. Sent on the same socket as the snapshots, so it lands before any later break of the same building.
 */
export interface RebuildMessage {
  type: typeof REBUILD_TYPE;
  buildings: number[];
}

export class RebuildCodecError extends Error {}

/**
 * 32-bit building indices: a lazy district's carry its slot over the low 10 bits (destruction.ts DISTRICT_INDEX_SHIFT),
 * and one of Miami's polygon buildings is POLY_INDEX (65536) + its blockout index.
 */
export const rebuildSize = (m: RebuildMessage): number => 1 + Math.min(m.buildings.length, MAX_REBUILDS) * 4;

export function writeRebuild(m: RebuildMessage, view: DataView, start: number): void {
  let o = start;
  const list = m.buildings.slice(0, MAX_REBUILDS);
  view.setUint8(o, list.length); o += 1;
  for (const b of list) {
    view.setUint32(o, b >>> 0); o += 4;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readRebuild(view: DataView, start: number, need: (bytes: number) => void): RebuildMessage {
  let o = start;
  need(1);
  const count = view.getUint8(o); o += 1;
  if (o + count * 4 > view.byteLength) throw new RebuildCodecError('message truncated');
  const buildings: number[] = [];
  for (let i = 0; i < count; i++) {
    buildings.push(view.getUint32(o)); o += 4;
  }
  return { type: REBUILD_TYPE, buildings };
}
