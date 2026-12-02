import type * as THREE from 'three/webgpu';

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
