import { createRng } from '@game/shared';
import { BLAST_PARTS } from './dismember';

/** What the crush gore draws with: all optional but the blood, so reduced gore (no limbs, no chunks) still bleeds. */
export interface CrushSinks {
  /** A wide burst of drops thrown out along (dx, dz) and up from (x, y, z), landing at `floor` (fx.burst). */
  burst(x: number, y: number, z: number, dx: number, dz: number, amount: number, floor: number): void;
  /** A splat of blood `size` across on the ground at (x, ground, z). */
  splat(x: number, y: number, z: number, size: number): void;
  /** The body bleeds out wide (a big pool spreading from under it). */
  bleedOut(): void;
  /** Takes a part off the body and throws it along `dir` (dismember.cut), or bursts the head: false if it couldn't. */
  cut?(part: string, dir: readonly [number, number, number], force: number): boolean;
  /** `count` chunks of meat and bone thrown out from (x, y, z), `size` big (Gibs.burst). */
  chunks?(x: number, y: number, z: number, count: number, size: number): void;
}

/** What one crush does to a body, worked out from its key alone so every client sees the same mess. */
export interface CrushPlan {
  /** The parts torn off and flung out from under the weight (the head always: it bursts). */
  parts: string[];
  /** Each part's direction out (unit, flat) with a little lift. */
  dirs: [number, number, number][];
  /** Blood bursts out round the body: directions (angle, rad) and strengths. */
  sprays: { a: number; amount: number }[];
  /** Splats on the ground round it: offset (m) and size. */
  splats: { dx: number; dz: number; size: number }[];
  /** Chunks of meat and bone. */
  chunks: number;
}

/** Limbs torn off besides the head, out of BLAST_PARTS. */
export const CRUSH_LIMBS = 3;

function seedOf(key: string): number {
  let h = 0x2545f491;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The crush of `key`'s body: the head bursts under the weight, three limbs tear off and fly out from under it, blood
 * blows out all round in a ring of bursts and splats, and chunks of meat and bone scatter. The same for one body on
 * every client.
 */
export function crushPlan(key: string, low = false): CrushPlan {
  const rng = createRng(seedOf(key));
  const pool = BLAST_PARTS.filter((p) => p !== 'head');
  const parts: string[] = ['head'];
  for (let i = 0; i < CRUSH_LIMBS && pool.length; i++) parts.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  const dirs = parts.map((): [number, number, number] => {
    const a = rng.next() * Math.PI * 2;
    return [Math.cos(a) * 0.95, 0.3, Math.sin(a) * 0.95];
  });
  const sprays = Array.from({ length: low ? 3 : 6 }, (_, i) => ({ a: (i / (low ? 3 : 6)) * Math.PI * 2 + rng.next() * 0.8, amount: 0.7 + rng.next() * 0.6 }));
  const splats = Array.from({ length: low ? 5 : 10 }, () => {
    const a = rng.next() * Math.PI * 2;
    const d = 0.3 + rng.next() * 1.9;
    return { dx: Math.cos(a) * d, dz: Math.sin(a) * d, size: 0.5 + rng.next() * 0.9 };
  });
  return { parts, dirs, sprays, splats, chunks: low ? 8 : 18 };
}

/**
 * Draws a crush at the body lying at (x, y, z) on the ground at `ground`: the plan's limbs and head first (taken off
 * the whole body before it is flattened), then the blood and the chunks.
 */
export function crushGore(key: string, x: number, y: number, z: number, ground: number, sinks: CrushSinks, low = false): CrushPlan {
  const plan = crushPlan(key, low);
  if (sinks.cut) plan.parts.forEach((part, i) => sinks.cut!(part, plan.dirs[i]!, part === 'head' ? 1.6 : 2.4));
  const at = Math.max(ground + 0.25, Math.min(y, ground + 0.6));
  for (const s of plan.sprays) sinks.burst(x, at, z, Math.cos(s.a), Math.sin(s.a), s.amount, ground);
  // A big splat right under them, and the ring of spatter round it.
  sinks.splat(x, ground, z, 2.2);
  for (const s of plan.splats) sinks.splat(x + s.dx, ground, z + s.dz, s.size);
  sinks.bleedOut();
  sinks.chunks?.(x, at, z, plan.chunks, 1.4);
  return plan;
}

/**
 * A fatal fall: the body hits the ground and bursts open where it lands. Blood blows out all round in a ring of bursts
 * (more, and wider, than a bullet's), a big pool splats right under them with spatter round it, and the pool spreads
 * (bleedOut). The limbs stay on: from FALL_GIB_DROP the server sends the full crush instead. Seeded by `key`, so every
 * client draws the same mess.
 */
export function splatGore(key: string, x: number, y: number, z: number, ground: number, sinks: CrushSinks, low = false): void {
  const rng = createRng(seedOf('splat' + key));
  const at = Math.max(ground + 0.2, Math.min(y, ground + 0.5));
  const bursts = low ? 4 : 8;
  for (let i = 0; i < bursts; i++) sinks.burst(x, at, z, Math.cos((i / bursts) * Math.PI * 2 + rng.next() * 0.7), Math.sin((i / bursts) * Math.PI * 2 + rng.next() * 0.7), 0.9 + rng.next() * 0.7, ground);
  sinks.splat(x, ground, z, 2.4);
  for (let i = 0; i < (low ? 5 : 9); i++) {
    const a = rng.next() * Math.PI * 2;
    const d = 0.4 + rng.next() * 2;
    sinks.splat(x + Math.cos(a) * d, ground, z + Math.sin(a) * d, 0.5 + rng.next() * 0.9);
  }
  sinks.bleedOut();
}
