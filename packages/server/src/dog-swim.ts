import { SHELF_BOUNDS, beachGround, sampleCoast, SEAWALL_THICKNESS, WATER_LEVEL, type Land } from '@game/shared';

/**
 * Where a dog in the bay can get out, and the way there by water. A dog can't haul itself up a seawall, a pier's edge
 * or a bridge (the street stands 0.9 m over the water and the parapet higher still), so it paddles round to a beach
 * and walks up out of the shallows. One distance field over the bay's plateau, built the first time a dog goes in, says how far
 * each water cell is from a beach's shallows by water; a swimmer heads down it.
 */

/** The field's cell (m): fine enough for the gaps between the marina's fingers. */
const CELL = 2;
/** How far a swimmer keeps off a seawall or a pier (m): its body, and a little room. */
const CLEARANCE = 0.6;
/** Water this shallow (m) a dog stands in: it walks the rest of the way out. */
export const DOG_WADE_DEPTH = 0.35;
/** How far up the sand (m) the dog makes for before it's out. */
const BEACH_INSET = 2.5;
/** How many cells down the field a swimmer looks for the point it makes for (smooths the stair steps). */
const LOOK_AHEAD = 4;

const COLS = Math.ceil((SHELF_BOUNDS.east - SHELF_BOUNDS.west) / CELL);
const ROWS = Math.ceil((SHELF_BOUNDS.south - SHELF_BOUNDS.north) / CELL);
const centreX = (i: number): number => SHELF_BOUNDS.west + ((i % COLS) + 0.5) * CELL;
const centreZ = (i: number): number => SHELF_BOUNDS.north + (Math.floor(i / COLS) + 0.5) * CELL;
const STEPS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Shallow enough at (x, z) for a dog to stand: a beach's slope near its waterline, or the sand itself. */
export function dogCanWade(lands: readonly Land[], x: number, z: number): boolean {
  if (onSand(lands, x, z)) return true;
  const g = beachGround(lands, x, z);
  return g !== undefined && g >= WATER_LEVEL - DOG_WADE_DEPTH;
}

/** On a beach's sand, at least `inset` in from its edges. */
export function onSand(lands: readonly Land[], x: number, z: number, inset = 0): boolean {
  return lands.some((l) => {
    if (l.coast) {
      const s = sampleCoast(l.coast, x, z);
      return s.edge === 'sand' && s.distance <= -inset;
    }
    return l.kind === 'sand' && x >= l.west + inset && x <= l.east - inset && z >= l.north + inset && z <= l.south - inset;
  });
}

/** Up out of the water onto the beach: far enough up the sand to be out. */
export const dogOutOnBeach = (lands: readonly Land[], x: number, z: number): boolean => onSand(lands, x, z, BEACH_INSET - CELL);

/**
 * The field for a world's lands. It depends on nothing but the lands, which never change, so every room on them shares
 * one (a pure lookup table, built once per process: ~35 ms, kept out of the tick by building it with the room).
 */
const fields = new WeakMap<readonly Land[], DogSwimField>();
export function dogSwimField(lands: readonly Land[]): DogSwimField {
  let f = fields.get(lands);
  if (!f) fields.set(lands, (f = new DogSwimField(lands)));
  return f;
}

export class DogSwimField {
  /** Metres by water to the nearest shallows, per cell (Infinity: land, or water with no way out). */
  private readonly dist = new Float32Array(COLS * ROWS).fill(Infinity);

  constructor(private readonly lands: readonly Land[]) {
    const water = new Uint8Array(COLS * ROWS).fill(1);
    const heap = new Heap(4096);
    // Land and its seawall (with room for the dog) is no water; a bridge stands over the bay on its piers, so the bay
    // goes on under it. Sand is where it gets out.
    const span = (l: Land, pad: number, each: (i: number, x: number, z: number) => void): void => {
      const c0 = Math.max(0, Math.floor((l.west - pad - SHELF_BOUNDS.west) / CELL - 0.5));
      const c1 = Math.min(COLS - 1, Math.ceil((l.east + pad - SHELF_BOUNDS.west) / CELL - 0.5));
      const r0 = Math.max(0, Math.floor((l.north - pad - SHELF_BOUNDS.north) / CELL - 0.5));
      const r1 = Math.min(ROWS - 1, Math.ceil((l.south + pad - SHELF_BOUNDS.north) / CELL - 0.5));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) each(r * COLS + c, centreX(c), centreZ(r * COLS));
    };
    for (const l of lands) {
      if (l.kind === 'bridge') continue;
      const pad = l.coast ? CLEARANCE : l.kind === 'land' ? SEAWALL_THICKNESS + CLEARANCE : 0;
      span(l, pad, (i, x, z) => {
        if (l.coast ? sampleCoast(l.coast, x, z).distance <= pad : x >= l.west - pad && x <= l.east + pad && z >= l.north - pad && z <= l.south + pad) water[i] = 0;
      });
    }
    // Up the beach: its sand is walkable, and the goal is a little way up it, clear of the waterline.
    for (const l of lands) {
      if (l.kind !== 'sand' && !l.coast) continue;
      span(l, 0, (i, x, z) => {
        if (l.coast) {
          const s = sampleCoast(l.coast, x, z);
          if (s.edge !== 'sand' || s.distance > 0 || s.distance < -BEACH_INSET - CELL) return;
          water[i] = 1;
          if (s.distance > -BEACH_INSET) return;
          this.dist[i] = 0;
          heap.push(i, 0);
          return;
        }
        if (x < l.west || x > l.east || z < l.north || z > l.south) return;
        water[i] = 1;
        if (x - l.west < BEACH_INSET || l.east - x < BEACH_INSET || z - l.north < BEACH_INSET || l.south - z < BEACH_INSET) return;
        // Sand that meets other land along an edge is the promenade's side, not the waterline: still fine to stand on.
        this.dist[i] = 0;
        heap.push(i, 0);
      });
    }
    // Dijkstra over the water cells, eight ways.
    while (heap.size) {
      const [i, d] = heap.pop();
      if (d > this.dist[i]!) continue;
      const c = i % COLS;
      const r = (i - c) / COLS;
      for (const [dc, dr, w] of STEPS) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        const j = nr * COLS + nc;
        // No cutting a corner of land on a diagonal.
        if (!water[j] || (dc && dr && (!water[r * COLS + nc] || !water[nr * COLS + c]))) continue;
        const nd = d + w * CELL;
        if (nd < this.dist[j]!) {
          this.dist[j] = nd;
          heap.push(j, nd);
        }
      }
    }
  }

  private cell(x: number, z: number): number {
    const c = Math.floor((x - SHELF_BOUNDS.west) / CELL);
    const r = Math.floor((z - SHELF_BOUNDS.north) / CELL);
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1;
    return r * COLS + c;
  }

  /** Metres by water from (x, z) to the nearest place a dog gets out (Infinity: no way out from there). */
  distance(x: number, z: number): number {
    const i = this.nearestWater(x, z);
    return i < 0 ? Infinity : this.dist[i]!;
  }

  /** The cell at (x, z), or the nearest with a way out within a few metres (a swimmer hard by a seawall or a pier). */
  private nearestWater(x: number, z: number): number {
    const i = this.cell(x, z);
    if (i >= 0 && this.dist[i]! < Infinity) return i;
    let best = -1;
    let bestD = Infinity;
    for (let dr = -3; dr <= 3; dr++) {
      for (let dc = -3; dc <= 3; dc++) {
        const j = this.cell(x + dc * CELL, z + dr * CELL);
        if (j < 0 || this.dist[j] === Infinity) continue;
        const dd = Math.hypot(centreX(j) - x, centreZ(j) - z);
        if (dd < bestD) {
          bestD = dd;
          best = j;
        }
      }
    }
    return best;
  }

  /** The point a swimmer at (x, z) makes for next on its way out, or null when there's no way out from there. */
  next(x: number, z: number): { x: number; z: number } | null {
    let i = this.nearestWater(x, z);
    if (i < 0) return null;
    for (let k = 0; k < LOOK_AHEAD && this.dist[i]! > 0; k++) {
      const c = i % COLS;
      const r = (i - c) / COLS;
      let best = i;
      for (const [dc, dr] of STEPS) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        const j = nr * COLS + nc;
        if (this.dist[j]! < this.dist[best]!) best = j;
      }
      // Only as far down as it can swim straight to, by water (not round a seawall's corner).
      if (best === i || (k > 0 && !this.clear(x, z, best))) break;
      i = best;
    }
    return { x: centreX(i), z: centreZ(i) };
  }

  /** Whether the straight line from (x, z) to cell `i`'s middle stays over water. */
  private clear(x: number, z: number, i: number): boolean {
    const tx = centreX(i);
    const tz = centreZ(i);
    const n = Math.ceil(Math.hypot(tx - x, tz - z) / (CELL * 0.25));
    for (let k = 1; k < n; k++) {
      const j = this.cell(x + ((tx - x) * k) / n, z + ((tz - z) * k) / n);
      if (j < 0 || this.dist[j] === Infinity) return false;
    }
    return true;
  }
}

/** A binary min-heap of cell indices by distance. */
class Heap {
  private ids: Int32Array;
  private keys: Float32Array;
  size = 0;

  constructor(capacity: number) {
    this.ids = new Int32Array(capacity);
    this.keys = new Float32Array(capacity);
  }

  push(id: number, key: number): void {
    if (this.size === this.ids.length) {
      const ids = new Int32Array(this.size * 2);
      const keys = new Float32Array(this.size * 2);
      ids.set(this.ids);
      keys.set(this.keys);
      this.ids = ids;
      this.keys = keys;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.ids[i] = this.ids[p]!;
      this.keys[i] = this.keys[p]!;
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }

  pop(): [number, number] {
    const id = this.ids[0]!;
    const key = this.keys[0]!;
    const lastId = this.ids[--this.size]!;
    const lastKey = this.keys[this.size]!;
    let i = 0;
    for (;;) {
      let m = i * 2 + 1;
      if (m >= this.size) break;
      if (m + 1 < this.size && this.keys[m + 1]! < this.keys[m]!) m++;
      if (this.keys[m]! >= lastKey) break;
      this.ids[i] = this.ids[m]!;
      this.keys[i] = this.keys[m]!;
      i = m;
    }
    this.ids[i] = lastId;
    this.keys[i] = lastKey;
    return [id, key];
  }
}
