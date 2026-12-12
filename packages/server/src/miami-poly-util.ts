import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { polySource, type PolySource } from '@game/shared/miami-poly';
import { decodeBlockout, POLY_INDEX, type MiamiBlockout } from '@game/shared';
import type { Room } from './room';

/**
 * Helpers for the tests and perf scripts that destroy real Miami buildings in a real Room (F6 #1574). Not imported by
 * the server itself: it reads the blockout eagerly.
 */
export const MIAMI: MiamiBlockout = decodeBlockout(MIAMI_BLOCKOUT_DATA);
export const SOURCE: PolySource = polySource(MIAMI);

/** A building's blockout index from its id. */
export const polyAt = (id: string): number => {
  const b = MIAMI.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
/** A building's index in Destruction (POLY_INDEX + its blockout index). */
export const polyIndex = (id: string): number => POLY_INDEX + polyAt(id);

/** A point on a building's outline with the outward normal there: the middle of its first prism's longest (or `edge`th longest) wall. */
export function facade(b: number, edge = 0): { x: number; z: number; nx: number; nz: number; length: number } {
  const ring = SOURCE.prisms(b)[0]!.rings[0]!;
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return { ax: p[0], az: p[1], bx: q[0], bz: q[1], length: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  });
  edges.sort((p, q) => q.length - p.length);
  const e = edges[edge]!;
  const x = (e.ax + e.bx) / 2;
  const z = (e.az + e.bz) / 2;
  let nx = (e.bz - e.az) / e.length;
  let nz = -(e.bx - e.ax) / e.length;
  // Outward: a step along it leaves the footprint.
  if (SOURCE.distance(b, x + nx * 0.5, z + nz * 0.5) === 0) [nx, nz] = [-nx, -nz];
  return { x, z, nx, nz, length: e.length };
}

/** A point `out` m outside a building's wall (facade), at height `y`. */
export function outside(b: number, out: number, y = 1.5, edge = 0): { x: number; y: number; z: number } {
  const f = facade(b, edge);
  return { x: f.x + f.nx * out, y, z: f.z + f.nz * out };
}

/**
 * Wakes a room's Miami zone with a watcher standing `out` m outside a building's wall and steps until the polygon
 * source is given (the blockout loads between ticks at the first wake). Returns the watcher's player id.
 */
export async function wakeAt(room: Room, b: number, out = 25): Promise<number> {
  const at = outside(b, out);
  const f = facade(b);
  const player = room.addPlayer({ x: at.x, z: at.z, yaw: Math.atan2(f.nx, f.nz) });
  room.step();
  await room.miami.ready();
  for (let i = 0; i < 3; i++) room.step();
  return player.id;
}
