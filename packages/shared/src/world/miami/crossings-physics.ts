import { CROSSING_BOX, type ZonePiece, type ZoneCrossings } from '../../physics';
import { runQuat, viaductColliders } from '../../viaduct-physics';
import { crossingBoxes, type MiamiCrossing } from './crossings';
import { marinaLayout, marinaPieces } from './marina';

/**
 * Miami's crossings as the physics takes them (Physics.openZone): their collider pieces and roads. Its own module, with
 * crossings.ts, behind `@game/shared/miami-crossings-code`, so the client's entry chunk carries none of it (F10).
 */

/**
 * A crossing's deck and barrier pieces (viaductRuns): a piece turns up to this much (rad) and keeps the road within this
 * (m) of it. Looser than the city's flyovers: Miami's curves are long and gentle, and its barrier joints glance
 * (joinedWallNormal), so a few centimetres more between the drawn and the solid face buy a third fewer colliders.
 */
const CROSSING_RUN_TURN = 0.04;
const CROSSING_RUN_FIT = 0.08;
/** The squares (m) a crossing's colliders are grouped in by their centre: a few dozen each, under a fill tick's budget. */
const CROSSING_BIN = 48;

const CROSSING_PIECES = new WeakMap<readonly MiamiCrossing[], readonly ZonePiece[]>();

/**
 * A zone's crossings as pieces (Physics.openZone): every deck and barrier box of their viaducts (viaductColliders), and
 * their piers, fill and end walls (crossingBoxes), grouped in CROSSING_BIN squares, each piece's box the union of its
 * colliders'. A pure function of the data: worked out once a process (cached on the crossings list, itself cached on the
 * data, crossings.ts miamiCrossings) and shared by every room; Rapier copies what it's given.
 */
export function crossingPieces(crossings: readonly MiamiCrossing[]): readonly ZonePiece[] {
  const known = CROSSING_PIECES.get(crossings);
  if (known) return known;
  const bins = new Map<string, { nums: number[]; west: number; east: number; north: number; south: number }>();
  const add = (x: number, y: number, z: number, hx: number, hy: number, hz: number, q: { x: number; y: number; z: number; w: number }, ground: boolean, joined = 0): void => {
    // A collider bin, not a Miami grid cell (world/miami/grid.ts): sized for the fill's per-tick budget.
    const key = `${Math.floor(x / CROSSING_BIN)},${Math.floor(z / CROSSING_BIN)}`;
    let bin = bins.get(key);
    if (!bin) bins.set(key, (bin = { nums: [], west: Infinity, east: -Infinity, north: Infinity, south: -Infinity }));
    bin.nums.push(x, y, z, hx, hy, hz, q.x, q.y, q.z, q.w, (ground ? 1 : 0) | (joined << 1));
    // The box's plan reach: its half diagonal (enough for nearest-first and the `now` reach).
    const r = Math.hypot(hx, hz);
    bin.west = Math.min(bin.west, x - r);
    bin.east = Math.max(bin.east, x + r);
    bin.north = Math.min(bin.north, z - r);
    bin.south = Math.max(bin.south, z + r);
  };
  for (const c of viaductColliders(crossings.map((m) => m.viaduct), CROSSING_RUN_TURN, CROSSING_RUN_FIT)) add(c.x, c.y, c.z, c.hx, c.hy, c.hz, c.q, c.kind === 'deck', c.joined ?? 0);
  for (const m of crossings)
    for (const b of crossingBoxes(m)) {
      const q = b.grade ? runQuat(Math.cos(b.yaw), Math.sin(b.yaw), b.grade) : { x: 0, y: Math.sin(-b.yaw / 2), z: 0, w: Math.cos(-b.yaw / 2) };
      // Piers, fill and end walls stop things (the deck's slab over the fill is the ground: a sweep skips ground, so
      // fill as ground let a car on the street drive into an embankment).
      add(b.x, b.y, b.z, b.sx / 2, b.sy / 2, b.sz / 2, q, false, b.joined ?? 0);
    }
  const out = [...bins.values()].map((b) => ({ west: b.west, east: b.east, north: b.north, south: b.south, cost: b.nums.length / CROSSING_BOX, boxes: Float32Array.from(b.nums) }));
  CROSSING_PIECES.set(crossings, out);
  return out;
}

const ZONE_CROSSINGS = new WeakMap<readonly MiamiCrossing[], ZoneCrossings>();

/** The crossings as Physics.openZone takes them: their pieces and roads (once a process per list). */
export function zoneCrossings(crossings: readonly MiamiCrossing[]): ZoneCrossings {
  let z = ZONE_CROSSINGS.get(crossings);
  // With them Miami Beach Marina's docks, fingers and gangways (marina.ts): ground boxes, loaded and freed per tile.
  // And its ladders out of the water, which swimmers climb while the zone is open.
  if (!z) ZONE_CROSSINGS.set(crossings, (z = { pieces: [...crossingPieces(crossings), ...marinaPieces()], viaducts: crossings.map((m) => m.viaduct), ladders: marinaLayout().ladders }));
  return z;
}
