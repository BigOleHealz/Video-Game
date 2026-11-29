import type { BlockLayout, Footprint } from './world/block';

/** One pre-fractured piece of a destructible building: an axis-aligned box. */
export interface Chunk {
  /** Index into Destruction.chunks; stable for a given layout, so it is the network id. */
  id: number;
  building: string;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

const WALL = 0.3;
const PANEL = 2;
const ROOF_TILE = 3.5;
const TOUCH = 0.05;

/**
 * Splits a building into wall panels (about 2 m square, 0.3 m thick) and roof tiles.
 * Deterministic: the same footprint always gives the same chunks in the same order.
 */
export function fracture(b: Footprint, firstId: number): Chunk[] {
  const chunks: Chunk[] = [];
  const add = (x: number, y: number, z: number, hx: number, hy: number, hz: number): void => {
    chunks.push({ id: firstId + chunks.length, building: b.id, x, y, z, hx, hy, hz });
  };
  const rows = Math.max(1, Math.round((b.h - WALL) / PANEL));
  const rowH = (b.h - WALL) / rows;
  // North and south walls span the full width; east and west fit between them.
  const along = (length: number): { n: number; size: number } => {
    const n = Math.max(1, Math.round(length / PANEL));
    return { n, size: length / n };
  };
  for (let r = 0; r < rows; r++) {
    const y = rowH * (r + 0.5);
    const x0 = b.x - b.w / 2;
    const ns = along(b.w);
    for (const z of [b.z - b.d / 2 + WALL / 2, b.z + b.d / 2 - WALL / 2]) {
      for (let i = 0; i < ns.n; i++) add(x0 + ns.size * (i + 0.5), y, z, ns.size / 2, rowH / 2, WALL / 2);
    }
    const z0 = b.z - b.d / 2 + WALL;
    const ew = along(b.d - 2 * WALL);
    for (const x of [b.x - b.w / 2 + WALL / 2, b.x + b.w / 2 - WALL / 2]) {
      for (let i = 0; i < ew.n; i++) add(x, y, z0 + ew.size * (i + 0.5), WALL / 2, rowH / 2, ew.size / 2);
    }
  }
  const tilesX = Math.max(1, Math.round(b.w / ROOF_TILE));
  const tilesZ = Math.max(1, Math.round(b.d / ROOF_TILE));
  for (let i = 0; i < tilesX; i++) {
    for (let k = 0; k < tilesZ; k++) {
      const sx = b.w / tilesX;
      const sz = b.d / tilesZ;
      add(b.x - b.w / 2 + sx * (i + 0.5), b.h - WALL / 2, b.z - b.d / 2 + sz * (k + 0.5), sx / 2, WALL / 2, sz / 2);
    }
  }
  return chunks;
}

/** Rubble is a low heap with sloped sides, so a player walks up onto it without catching an edge. */
export const RUBBLE_HEIGHT = 0.25;
const RUBBLE_SPREAD = 0.6;
/** How far each side slopes in from the base to the top: about 35 degrees. */
const RUBBLE_SLOPE = 0.35;

/** A ground footprint, centred at (x, z) with half extents (hx, hz). */
export interface RubbleBox {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

/**
 * The coarse rubble a fallen chunk leaves: a slab RUBBLE_HEIGHT tall under the chunk's footprint,
 * spread outward so a thin wall panel leaves a strip a player can stand on. Shared, so the server's
 * collision, the client's prediction and the drawn rubble all agree.
 */
export function rubbleBox(c: Chunk): RubbleBox {
  return { x: c.x, z: c.z, hx: Math.max(c.hx, RUBBLE_SPREAD), hz: Math.max(c.hz, RUBBLE_SPREAD) };
}

/**
 * The heap's eight corners, relative to (r.x, 0, r.z), as flat xyz triples: the base rectangle
 * on the ground and a smaller top. Physics builds its convex hull from these and the client
 * draws the same shape.
 */
export function rubbleHull(r: RubbleBox): number[] {
  const tx = r.hx - RUBBLE_SLOPE;
  const tz = r.hz - RUBBLE_SLOPE;
  return [
    -r.hx, 0, -r.hz, r.hx, 0, -r.hz, r.hx, 0, r.hz, -r.hx, 0, r.hz,
    -tx, RUBBLE_HEIGHT, -tz, tx, RUBBLE_HEIGHT, -tz, tx, RUBBLE_HEIGHT, tz, -tx, RUBBLE_HEIGHT, tz,
  ];
}

function touching(a: Chunk, b: Chunk): boolean {
  return Math.abs(a.x - b.x) <= a.hx + b.hx + TOUCH && Math.abs(a.y - b.y) <= a.hy + b.hy + TOUCH && Math.abs(a.z - b.z) <= a.hz + b.hz + TOUCH;
}

/**
 * Which chunks of the destructible buildings still stand. Chunks only ever go from standing
 * to destroyed. After damage, anything no longer connected to the ground through standing
 * chunks collapses too. Runs identically on the server and in the client's prediction.
 */
export class Destruction {
  readonly chunks: Chunk[] = [];
  private alive: Uint8Array;
  private neighbours: number[][];
  /** Every destroyed chunk id, in the order it fell. The server streams this to clients. */
  readonly order: number[] = [];

  constructor(layout: BlockLayout) {
    for (const b of layout.buildings) if (b.destructible) this.chunks.push(...fracture(b, this.chunks.length));
    this.alive = new Uint8Array(this.chunks.length).fill(1);
    this.neighbours = this.chunks.map((a) => this.chunks.filter((b) => b !== a && b.building === a.building && touching(a, b)).map((b) => b.id));
  }

  isAlive(id: number): boolean {
    return this.alive[id] === 1;
  }

  get destroyedCount(): number {
    return this.order.length;
  }

  /** Standing chunks whose box comes within `radius` of a point. */
  near(x: number, y: number, z: number, radius: number): number[] {
    const out: number[] = [];
    for (const c of this.chunks) {
      if (!this.alive[c.id]) continue;
      const dx = Math.max(0, Math.abs(x - c.x) - c.hx);
      const dy = Math.max(0, Math.abs(y - c.y) - c.hy);
      const dz = Math.max(0, Math.abs(z - c.z) - c.hz);
      if (dx * dx + dy * dy + dz * dz <= radius * radius) out.push(c.id);
    }
    return out;
  }

  /** Breaks chunks, then collapses whatever lost its support. Returns every newly destroyed id. */
  destroy(ids: readonly number[]): number[] {
    const fallen = this.mark(ids);
    if (fallen.length === 0) return fallen;
    const buildings = new Set(fallen.map((id) => this.chunks[id]!.building));
    const supported = new Uint8Array(this.chunks.length);
    const queue: number[] = [];
    for (const c of this.chunks) {
      if (this.alive[c.id] && buildings.has(c.building) && c.y - c.hy <= TOUCH) {
        supported[c.id] = 1;
        queue.push(c.id);
      }
    }
    while (queue.length) {
      const id = queue.pop()!;
      for (const n of this.neighbours[id]!) {
        if (this.alive[n] && !supported[n]) {
          supported[n] = 1;
          queue.push(n);
        }
      }
    }
    const unsupported = this.chunks.filter((c) => this.alive[c.id] && buildings.has(c.building) && !supported[c.id]).map((c) => c.id);
    return fallen.concat(this.mark(unsupported));
  }

  /** Applies destruction the server already resolved (collapse included). Returns ids that were still standing. */
  apply(ids: readonly number[]): number[] {
    return this.mark(ids);
  }

  private mark(ids: readonly number[]): number[] {
    const out: number[] = [];
    for (const id of ids) {
      if (id < 0 || id >= this.chunks.length || !this.alive[id]) continue;
      this.alive[id] = 0;
      this.order.push(id);
      out.push(id);
    }
    return out;
  }
}
