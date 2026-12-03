import { planBuilding, type BlockLayout, type Chunk, type DestructibleBuilding } from '@game/shared';
import { assemble, type KitPieces } from './assemble';
import { buildCaps, chunkPart, VERTEX_STRIDE, type Caps, type ChunkedPart } from './chunk-skin';

/**
 * One building's kit walls cut along its chunks (`shell`, by material) and the core caps for its chunks' cut faces: the
 * costly part of drawing a walk-in building chunked (tens of milliseconds for a tower). Pure data, no three.js, so the
 * skin worker (skin-worker.ts) can work it out off the main thread, and a cell's ChunkSkin concatenates its buildings'.
 */
export interface BuildingShell {
  shell: Map<string, ChunkedPart>;
  caps: Caps;
}

/** The kit placements ChunkSkin draws chunked for `b`: a tower's upper floors only (its storeys below are the kit city's). */
export function chunkedPlacements(b: DestructibleBuilding, layout: BlockLayout) {
  return planBuilding(b.footprint, layout, b.plan.stairwell ? [b.plan.stairwell.shaft] : []).filter((p) => p.y >= b.ground - 0.01);
}

export function buildingShell(pieces: KitPieces, layout: BlockLayout, b: DestructibleBuilding, chunks: readonly Chunk[]): BuildingShell {
  const own = chunks.slice(b.first, b.first + b.count);
  // The kit's triangles belong to the exterior walls, the parapet and the roof; floors and partitions are drawn by
  // the interior builder.
  const outer = own.filter((c) => c.kind === 'wall' || c.kind === 'roof');
  const parts = assemble(pieces, chunkedPlacements(b, layout).filter((p) => !p.interior));
  // The kit's roof deck is whole; the stairwell's opening through it is cut out of the drawing (as the chunks leave it out).
  const w = b.plan.stairwell;
  const roof = b.plan.storeys.roof;
  const inHole = w?.roof ? (x: number, y: number, z: number) => x > w.hole.x0 && x < w.hole.x1 && z > w.hole.z0 && z < w.hole.z1 && y > roof - 0.32 && y < roof + 0.02 : undefined;
  const shell = new Map<string, ChunkedPart>();
  for (const [name, merged] of parts) shell.set(name, chunkPart(merged, outer, inHole));
  return { shell, caps: buildCaps(own.filter((c) => c.kind !== 'partition')) };
}

/**
 * Several chunked parts as one (their keys never overlap: each is one building's). `view(i, part)` hands back each input
 * as a view into the result (no copy), so a cache of the inputs can share the result's memory instead of keeping its own.
 */
export function concatParts(parts: readonly ChunkedPart[], view?: (i: number, part: ChunkedPart) => void): ChunkedPart {
  if (parts.length === 1) return parts[0]!;
  let total = 0;
  for (const p of parts) total += p.vertices.length;
  const vertices = new Float32Array(total);
  const out: ChunkedPart = { vertices, keys: [], start: [], count: [] };
  let o = 0;
  parts.forEach((p, i) => {
    vertices.set(p.vertices, o);
    const base = o / VERTEX_STRIDE / 3;
    for (let k = 0; k < p.keys.length; k++) {
      out.keys.push(p.keys[k]!);
      out.start.push(p.start[k]! + base);
      out.count.push(p.count[k]!);
    }
    view?.(i, { vertices: vertices.subarray(o, o + p.vertices.length), keys: p.keys, start: p.start, count: p.count });
    o += p.vertices.length;
  });
  return out;
}

/**
 * Each material's parts from several buildings, concatenated, materials in the order they first appear. The input maps
 * are re-pointed at views into the result (concatParts), so whoever keeps them shares the result's memory.
 */
export function mergeByMaterial<K>(maps: readonly Map<K, ChunkedPart>[]): Map<K, ChunkedPart> {
  const lists = new Map<K, { part: ChunkedPart; from: Map<K, ChunkedPart> }[]>();
  for (const m of maps) for (const [k, part] of m) {
    const list = lists.get(k);
    if (list) list.push({ part, from: m });
    else lists.set(k, [{ part, from: m }]);
  }
  return new Map([...lists].map(([k, list]) => [k, concatParts(list.map((e) => e.part), (i, v) => list[i]!.from.set(k, v))] as const));
}

/** Several buildings' caps as one; like mergeByMaterial, each input's part is re-pointed at a view into the result. */
export function mergeCaps(caps: readonly Caps[]): Caps {
  const across = new Map<number, number[]>();
  for (const c of caps) for (const [k, v] of c.across) across.set(k, v);
  return { part: concatParts(caps.map((c) => c.part), (i, v) => ((caps[i] as { part: ChunkedPart }).part = v)), across };
}
