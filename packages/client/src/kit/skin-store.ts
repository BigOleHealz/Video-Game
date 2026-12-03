import type { BlockLayout, DestructibleBuilding, Destruction } from '@game/shared';
import type { KitPieces } from './assemble';
import type { ChunkedPart } from './chunk-skin';
import { buildInteriors, NO_MODELS, type Modelled } from './interior';
import { buildingShell, type BuildingShell } from './skin-data';

export type SkinRequest = { kind: 'init'; pieces: KitPieces; layout: BlockLayout } | { kind: 'shell'; index: number };
export interface ShellReply {
  kind: 'shell';
  index: number;
  shell: [string, ChunkedPart][];
  caps: { part: ChunkedPart; across: [number, number[]][] };
}

/** What ChunkSkin draws per building: worked out once and kept while a loaded cell draws it (SkinStore). */
export interface SkinSource {
  shell(b: DestructibleBuilding): BuildingShell;
  interiors(b: DestructibleBuilding): Map<string, ChunkedPart>;
}

/**
 * Each walk-in building's chunked walls and rooms, kept while a loaded cell draws the building, so rebuilding a cell
 * (a tower's first damage, its rebuild) reuses what didn't change instead of working all of it out again on the main
 * thread. A tower whose walls aren't cut yet has them cut by a worker (`prepare`) before its cell is rebuilt. Belongs to
 * the world session: `dispose` ends the worker.
 */
export class SkinStore implements SkinSource {
  private shells = new Map<number, BuildingShell>();
  private rooms = new Map<number, Map<string, ChunkedPart>>();
  private pending = new Map<number, ((ok: boolean) => void)[]>();
  private worker: Worker | null = null;
  /** For tests and the debug readout: walls cut by the worker, and on the main thread. */
  readonly counts = { worker: 0, main: 0, rooms: 0 };

  constructor(
    private pieces: KitPieces,
    private layout: BlockLayout,
    private destruction: Destruction,
    private modelled: Modelled = NO_MODELS,
    makeWorker: (() => Worker) | null = null,
  ) {
    this.makeWorker = makeWorker;
  }

  private makeWorker: (() => Worker) | null;

  /** Whether walls can be cut off the main thread (a worker, started on first use, that hasn't failed). */
  get async(): boolean {
    return !!this.makeWorker || !!this.worker;
  }

  /** The worker, started the first time a building is prepared (so it costs nothing to load until a tower is hit). */
  private start(): Worker | null {
    if (this.worker || !this.makeWorker) return this.worker;
    const make = this.makeWorker;
    this.makeWorker = null;
    try {
      this.worker = make();
      this.worker.onmessage = (e: MessageEvent<ShellReply>) => this.received(e.data);
      // Without the worker, everything is worked out on the main thread as before.
      this.worker.onerror = () => this.fail();
      this.worker.postMessage({ kind: 'init', pieces: this.pieces, layout: this.layout } satisfies SkinRequest);
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  shell(b: DestructibleBuilding): BuildingShell {
    let s = this.shells.get(b.index);
    if (!s) {
      s = buildingShell(this.pieces, this.layout, b, this.destruction.chunks);
      this.shells.set(b.index, s);
      this.counts.main++;
    }
    return s;
  }

  interiors(b: DestructibleBuilding): Map<string, ChunkedPart> {
    let r = this.rooms.get(b.index);
    if (!r) {
      r = buildInteriors([b], this.destruction.chunks.slice(b.first, b.first + b.count), this.modelled);
      this.rooms.set(b.index, r);
      this.counts.rooms++;
    }
    return r;
  }

  /** Whether `b`'s walls are cut already (drawing it chunked costs no cutting). */
  ready(b: DestructibleBuilding): boolean {
    return this.shells.has(b.index);
  }

  /**
   * Has `b`'s walls cut off the main thread; resolves true once they are here (at once if they already are), false when
   * there's no worker (the caller then just goes ahead, and the walls are cut on the main thread as before).
   */
  prepare(b: DestructibleBuilding): Promise<boolean> {
    if (this.shells.has(b.index)) return Promise.resolve(true);
    const worker = this.start();
    if (!worker) return Promise.resolve(false);
    return new Promise((resolve) => {
      const waiting = this.pending.get(b.index);
      if (waiting) return waiting.push(resolve);
      this.pending.set(b.index, [resolve]);
      worker.postMessage({ kind: 'shell', index: b.index } satisfies SkinRequest);
    });
  }

  /** Forgets every building not in `keep` (by index): the cells drawing them have gone. */
  retain(keep: ReadonlySet<number>): void {
    for (const k of [...this.shells.keys()]) if (!keep.has(k) && !this.pending.has(k)) this.shells.delete(k);
    for (const k of [...this.rooms.keys()]) if (!keep.has(k)) this.rooms.delete(k);
  }

  /**
   * What's kept: buildings' walls and rooms, and the vertex memory under them (MB, each buffer once). Most of it is the
   * loaded skins' own buffers, which the entries are views into (skin-data.ts mergeByMaterial), not memory of their own.
   */
  get cached(): { shells: number; rooms: number; mb: number } {
    const buffers = new Set<ArrayBufferLike>();
    for (const s of this.shells.values()) {
      for (const p of s.shell.values()) buffers.add(p.vertices.buffer);
      buffers.add(s.caps.part.vertices.buffer);
    }
    for (const r of this.rooms.values()) for (const p of r.values()) buffers.add(p.vertices.buffer);
    let bytes = 0;
    for (const b of buffers) bytes += b.byteLength;
    return { shells: this.shells.size, rooms: this.rooms.size, mb: Math.round(bytes / 1e4) / 100 };
  }

  private received(r: ShellReply): void {
    this.shells.set(r.index, { shell: new Map(r.shell), caps: { part: r.caps.part, across: new Map(r.caps.across) } });
    this.counts.worker++;
    const waiting = this.pending.get(r.index) ?? [];
    this.pending.delete(r.index);
    for (const resolve of waiting) resolve(true);
  }

  private fail(): void {
    this.worker?.terminate();
    this.worker = null;
    this.makeWorker = null;
    for (const waiting of this.pending.values()) for (const resolve of waiting) resolve(false);
    this.pending.clear();
  }

  dispose(): void {
    this.fail();
    this.shells.clear();
    this.rooms.clear();
  }
}
