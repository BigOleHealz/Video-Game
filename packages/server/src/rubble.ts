import { chunkLumps, LUMP_GRAVITY, LUMP_LETHAL_SPEED, lumpCrushes, lumpLandTime, OUTER_WALL, TICK_HZ, type Chunk, type LumpPusher, type LumpTarget } from '@game/shared';

/** One lump in flight, kept as where and how it started: its place at any tick is worked out, never stepped. */
interface Flying {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Half its largest size: how far round its middle it reaches. */
  r: number;
  /** Ticks after the batch began that it hits the floor (and stops being dangerous). */
  lands: number;
}

/** The pieces of one collapse (one breakChunks), with the box they can reach and who brought it down. */
interface Batch {
  start: number;
  by: number;
  lumps: Flying[];
  ends: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  floor: number;
  /** Who its lumps have crushed already: once each. */
  crushed: Set<number> | null;
}

/** A person a lump can land on, with their id. */
export interface RubbleTarget extends LumpTarget {
  id: number;
}

/** Most lumps kept in flight at once (a whole tower's floors is a few thousand): past it the oldest batch goes. */
const MAX_LUMPS = 6000;

/**
 * Falling rubble (owner's rule, 2026-12-02): a piece of a collapsing building kills whoever it actually lands on, and
 * only them. Each fallen chunk breaks into the same lumps the clients draw (shared chunkLumps); the server follows
 * each one down on its arc and crushes anyone it comes down on while still falling fast. Nobody near a batch's
 * reach, and it costs nothing but its timer. Owned by the room's combat; holds no engine objects, so it needs no
 * disposal beyond being dropped.
 */
export class FallingRubble {
  private batches: Batch[] = [];
  private count = 0;

  get lumps(): number {
    return this.count;
  }

  /** Chunks just fell at `tick`: their lumps start down, thrown along the path of any car that hit them. */
  add(chunks: readonly Chunk[], pushers: readonly LumpPusher[], by: number, tick: number): void {
    const lumps: Flying[] = [];
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let top = -Infinity;
    let floor = Infinity;
    let ends = 0;
    for (const c of chunks) {
      for (const l of chunkLumps(c, pushers)) {
        const r = Math.max(l.hx, l.hy, l.hz);
        // A tower's pieces land on its floor (or the top of the fixed walls round it), unless they drift out past its
        // edge: then they go on down to the street (as drawn: DestructionView.floorAt).
        let ground = c.on?.y ?? 0;
        if (c.on) {
          const t = lumpLandTime(l, ground, r * 0.9);
          const x = l.x + l.vx * t;
          const z = l.z + l.vz * t;
          if (x < c.on.x0 - OUTER_WALL || x > c.on.x1 + OUTER_WALL || z < c.on.z0 - OUTER_WALL || z > c.on.z1 + OUTER_WALL) ground = 0;
        }
        const lands = Math.ceil(lumpLandTime(l, ground, r * 0.9) * TICK_HZ);
        if (lands <= 0) continue;
        const t = lands / TICK_HZ;
        // The box it can reach on the way down (it only drifts sideways, at a steady speed).
        x0 = Math.min(x0, l.x - r, l.x + l.vx * t - r);
        x1 = Math.max(x1, l.x + r, l.x + l.vx * t + r);
        z0 = Math.min(z0, l.z - r, l.z + l.vz * t - r);
        z1 = Math.max(z1, l.z + r, l.z + l.vz * t + r);
        top = Math.max(top, l.y + r + (l.vy > 0 ? (l.vy * l.vy) / (2 * LUMP_GRAVITY) : 0));
        floor = Math.min(floor, ground);
        ends = Math.max(ends, lands);
        lumps.push({ x: l.x, y: l.y, z: l.z, vx: l.vx, vy: l.vy, vz: l.vz, r, lands });
      }
    }
    if (!lumps.length) return;
    this.batches.push({ start: tick, by, lumps, ends, x0, x1, z0, z1, top, floor, crushed: null });
    this.count += lumps.length;
    while (this.count > MAX_LUMPS && this.batches.length > 1) this.count -= this.batches.shift()!.lumps.length;
  }

  /**
   * Moves every batch on to `tick` and calls `crush` once for each person a lump lands on (who brought it down, or 0).
   * `people` is asked for only while something is falling.
   */
  step(tick: number, people: () => readonly RubbleTarget[], crush: (id: number, by: number) => void): void {
    if (!this.batches.length) return;
    let everyone: readonly RubbleTarget[] | null = null;
    const hit = new Set<number>();
    for (const b of this.batches) {
      const age = tick - b.start;
      if (age > b.ends) continue;
      everyone ??= people();
      // Only those inside the batch's reach are tested against its lumps: usually nobody, and the batch costs nothing.
      let near: RubbleTarget[] | null = null;
      for (const p of everyone) {
        if (hit.has(p.id) || b.crushed?.has(p.id)) continue;
        if (p.x + p.radius < b.x0 || p.x - p.radius > b.x1 || p.z + p.radius < b.z0 || p.z - p.radius > b.z1) continue;
        if (p.y > b.top || p.y + p.height < b.floor) continue;
        (near ??= []).push(p);
      }
      if (!near) continue;
      const t = age / TICK_HZ;
      const fall = 0.5 * LUMP_GRAVITY * t * t;
      const g = LUMP_GRAVITY * t;
      for (const l of b.lumps) {
        // Still slow (just let go) or down already: harmless. Most lumps most ticks stop here.
        if (age > l.lands || l.vy - g > -LUMP_LETHAL_SPEED) continue;
        const y = l.y + l.vy * t - fall;
        const x = l.x + l.vx * t;
        const z = l.z + l.vz * t;
        const vy = l.vy - g;
        for (const p of near) {
          if (hit.has(p.id) || !lumpCrushes(x, y, z, l.r, vy, p)) continue;
          hit.add(p.id);
          (b.crushed ??= new Set()).add(p.id);
          crush(p.id, b.by);
        }
      }
    }
    // Batches whose every lump is down go.
    let i = 0;
    while (i < this.batches.length) {
      const b = this.batches[i]!;
      if (tick - b.start > b.ends) {
        this.count -= b.lumps.length;
        this.batches.splice(i, 1);
      } else i++;
    }
  }

  clear(): void {
    this.batches = [];
    this.count = 0;
  }
}
