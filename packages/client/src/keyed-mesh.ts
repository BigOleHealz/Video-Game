import type * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Where each key's triangles are in an index: runs of `count` indices from `start` (keys are chunk ids, -1 never falls). */
export interface KeyedRuns {
  keys: Int32Array;
  start: Uint32Array;
  count: Uint32Array;
}

/**
 * A merged mesh whose triangles belong to destructible chunks (MergeBuilder with keys): `write` packs the index with
 * only the standing chunks' runs and draws that much, so a fallen piece of a house vanishes without rebuilding any
 * geometry. The full index is kept to put pieces back (a rebuild).
 */
export class KeyedIndex {
  private readonly full: Uint32Array;
  /** Indices drawn since the last write (all of them until one). */
  drawn: number;

  constructor(
    readonly geometry: THREE.BufferGeometry,
    readonly runs: KeyedRuns,
  ) {
    this.full = Uint32Array.from(geometry.index!.array as ArrayLike<number>);
    this.drawn = this.full.length;
  }

  /** Every index it has. */
  get total(): number {
    return this.full.length;
  }

  /** Draws only the runs whose key is visible; returns how many indices are drawn. */
  write(visible: (key: number) => boolean): number {
    const index = this.geometry.index!;
    const out = index.array as Uint32Array | Uint16Array;
    let o = 0;
    for (let i = 0; i < this.runs.keys.length; i++) {
      const key = this.runs.keys[i]!;
      if (key >= 0 && !visible(key)) continue;
      const s = this.runs.start[i]!;
      out.set(this.full.subarray(s, s + this.runs.count[i]!), o);
      o += this.runs.count[i]!;
    }
    index.needsUpdate = true;
    this.geometry.setDrawRange(0, o);
    this.drawn = o;
    return o;
  }
}

/** The runs of several keyed meshes laid end to end (a shadow proxy merged from them), each offset by what's before it. */
export function concatRuns(list: readonly { runs: KeyedRuns | undefined; indices: number }[]): KeyedRuns {
  const keys: number[] = [];
  const start: number[] = [];
  const count: number[] = [];
  let at = 0;
  for (const { runs, indices } of list) {
    if (!runs) {
      keys.push(-1);
      start.push(at);
      count.push(indices);
    } else {
      for (let i = 0; i < runs.keys.length; i++) {
        keys.push(runs.keys[i]!);
        start.push(at + runs.start[i]!);
        count.push(runs.count[i]!);
      }
    }
    at += indices;
  }
  return { keys: Int32Array.from(keys), start: Uint32Array.from(start), count: Uint32Array.from(count) };
}

/**
 * Hides the instances whose chunk has fallen, for every instanced mesh under `root` that carries `userData.owners`
 * (the chunk each instance goes with, -1 for none), and puts them back when it stands again.
 */
export function hideFallenInstances(root: THREE.Object3D, alive: (id: number) => boolean): void {
  root.traverse((o) => {
    const inst = o as THREE.InstancedMesh;
    const owners = inst.userData?.owners as readonly number[] | undefined;
    if (!inst.isInstancedMesh || !owners) return;
    const array = inst.instanceMatrix.array as Float32Array;
    const full: Float32Array = (inst.userData.fullMatrices ??= array.slice());
    let changed = false;
    for (let i = 0; i < owners.length; i++) {
      const owner = owners[i]!;
      const down = owner >= 0 && !alive(owner);
      const at = i * 16;
      const hidden = array[at] === 0 && array[at + 5] === 0 && array[at + 10] === 0;
      if (down === hidden) continue;
      if (down) array.fill(0, at, at + 16);
      else array.set(full.subarray(at, at + 16), at);
      changed = true;
    }
    if (changed) inst.instanceMatrix.needsUpdate = true;
  });
}

/** How much of a house's keyed meshes is drawn: the share of their indices left standing (1 when whole). */
export function drawnShare(list: readonly KeyedIndex[]): number {
  let drawn = 0;
  let total = 0;
  for (const k of list) {
    drawn += k.drawn;
    total += k.total;
  }
  return total ? drawn / total : 1;
}

/** A part's cut piece: its box and the chunk it goes with (-1: none). */
export interface CutPiece {
  box: { x0: number; x1: number; z0: number; z1: number };
  owner: number;
}

/**
 * The key for trim (a post, a fin) at (x, z) on a part cut into chunks: that of the piece it stands in, so it falls with
 * its own panel and not with whichever panel was biggest (-2, never falls, for a piece with no chunk). `fallback` when
 * no piece holds the point.
 */
export function pieceKeyAt(pieces: readonly CutPiece[], x: number, z: number, fallback: number): number {
  const e = 0.02;
  const at = pieces.find((q) => x >= q.box.x0 - e && x <= q.box.x1 + e && z >= q.box.z0 - e && z <= q.box.z1 + e);
  if (!at) return fallback;
  return at.owner === -1 ? -2 : at.owner;
}

/** A rail along a part cut into chunks, as one length per piece (between `lo` and `hi` along the run), each with its key. */
export function pieceSpans(pieces: readonly CutPiece[], alongX: boolean, lo: number, hi: number, fallback: number): { a: number; b: number; owner: number }[] {
  if (pieces.length < 2) return [{ a: lo, b: hi, owner: pieces.length ? (pieces[0]!.owner === -1 ? -2 : pieces[0]!.owner) : fallback }];
  return pieces
    .map((q) => ({ a: Math.max(lo, alongX ? q.box.x0 : q.box.z0), b: Math.min(hi, alongX ? q.box.x1 : q.box.z1), owner: q.owner === -1 ? -2 : q.owner }))
    .filter((sp) => sp.b - sp.a > 0.01);
}

/**
 * Merges indexed geometries laid out in key order (each key's triangles one run of the index) and disposes them; `runs`
 * is null when nothing has a key (nothing to hide).
 */
export function mergeKeyed(geos: readonly THREE.BufferGeometry[], keys: readonly number[]): { geometry: THREE.BufferGeometry; runs: KeyedRuns | null } {
  const order = geos.map((_, i) => i).sort((a, b) => keys[a]! - keys[b]! || a - b);
  const list = order.map((i) => geos[i]!);
  const geometry = mergeGeometries(list, false)!;
  const k: number[] = [];
  const start: number[] = [];
  const count: number[] = [];
  let at = 0;
  list.forEach((g, i) => {
    const key = keys[order[i]!]!;
    const n = g.index!.count;
    if (k.length && k[k.length - 1] === key) count[count.length - 1]! += n;
    else {
      k.push(key);
      start.push(at);
      count.push(n);
    }
    at += n;
  });
  for (const g of geos) g.dispose();
  return { geometry, runs: k.some((x) => x >= 0) ? { keys: Int32Array.from(k), start: Uint32Array.from(start), count: Uint32Array.from(count) } : null };
}
