import { decodeGroundTile, groundPackTileKey, type GroundPackMeta } from './ground-pack';
import { squareSize, tileAt, tileCentre, tileKey } from './grid';
import { sectionData, WHOLE_TABLE, type Inflate, type MiamiTableFile } from './tables';

/**
 * The real ground (#1338's 4 m DEM tables) as a MiamiGroundField whose tiles come and go (#1551): the `miami/ground`
 * table stays in memory as its compressed per-tile sections (0.5 MB for all 505 tiles), and a tile is inflated and
 * decoded (17 KB of float32) only while a holder wants it. One store per process (the server's MiamiTables, the
 * client's Miami chunk), shared by every room; each holder (a room's zone, the client's view) says which tiles it wants
 * and the store keeps the union. Decoding happens in `want`'s promise, between ticks and frames, never inside them.
 *
 * The decoded tiles are never written after decoding (typed arrays with elements can't be frozen; nothing writes them).
 * Pure (no zlib: `inflate` comes from the platform) and no module state: everything hangs on the instance.
 */
/**
 * The keys of every tile whose square lies within `reach` m of (x, z): the tiles a holder wants round a player or the
 * camera. (Here, not grid.ts, which is in the eager bundle; built on grid.ts's own tile math.)
 */
export function tilesWithin(x: number, z: number, reach: number): number[] {
  const a = tileAt(x - reach, z - reach);
  const b = tileAt(x + reach, z + reach);
  const half = squareSize(1) / 2;
  const out: number[] = [];
  for (let tx = a.tx; tx <= b.tx; tx++) {
    for (let tz = a.tz; tz <= b.tz; tz++) {
      const key = tileKey(tx, tz);
      const c = tileCentre(key);
      const ex = Math.max(Math.abs(c.x - x) - half, 0);
      const ez = Math.max(Math.abs(c.z - z) - half, 0);
      if (ex * ex + ez * ez <= reach * reach) out.push(key);
    }
  }
  return out;
}

/** Structurally ground.ts's MiamiGroundField (step and tiles by grid.ts tileKey). */
export interface GroundStoreField {
  readonly step: number;
  readonly tiles: ReadonlyMap<number, Float32Array>;
}

export class MiamiGroundStore {
  /** The field Miami's lands carry: its `tiles` fill and empty as holders want them. */
  readonly field: GroundStoreField;
  private readonly tiles = new Map<number, Float32Array>();
  /** Field key -> the tile's section index. Keys with no section are open water: the datum, nothing to load. */
  private readonly sections = new Map<number, number>();
  private readonly meta: Pick<GroundPackMeta, 'samplesPerSide' | 'scale'>;
  private readonly holders = new Map<object, ReadonlySet<number>>();
  private readonly loading = new Map<number, Promise<void>>();
  /** Tiles decoded so far (tests and the perf readout). */
  decoded = 0;

  constructor(
    private readonly file: MiamiTableFile,
    private readonly inflate: Inflate,
  ) {
    const m = file.meta as unknown as GroundPackMeta;
    if (!(m.stepM > 0) || !(m.samplesPerSide > 1) || !(m.scale > 0)) throw new Error('Miami ground: table meta is missing stepM, samplesPerSide or scale');
    this.meta = { samplesPerSide: m.samplesPerSide, scale: m.scale };
    file.sections.forEach((s, i) => {
      if (s.tx !== WHOLE_TABLE) this.sections.set(groundPackTileKey(s), i);
    });
    this.field = { step: m.stepM, tiles: this.tiles };
  }

  /** Whether the table holds heights for the tile (grid.ts tileKey). */
  has(key: number): boolean {
    return this.sections.has(key);
  }

  /** Every tile the table holds (field keys). */
  keys(): IterableIterator<number> {
    return this.sections.keys();
  }

  /** Whether every tile in `keys` that has data is in the field now. */
  ready(keys: Iterable<number>): boolean {
    for (const k of keys) if (this.sections.has(k) && !this.tiles.has(k)) return false;
    return true;
  }

  /**
   * Sets what `holder` wants (replacing what it wanted before), frees tiles nobody wants any more, and resolves once
   * every wanted tile is in the field.
   */
  want(holder: object, keys: Iterable<number>): Promise<void> {
    const set = new Set<number>();
    for (const k of keys) if (this.sections.has(k)) set.add(k);
    this.holders.set(holder, set);
    this.trim();
    const waits: Promise<void>[] = [];
    for (const k of set) if (!this.tiles.has(k)) waits.push(this.load(k));
    return Promise.all(waits).then(() => undefined);
  }

  /** The holder wants nothing (its zone slept, its view closed). */
  release(holder: object): void {
    this.holders.delete(holder);
    this.trim();
  }

  private wanted(key: number): boolean {
    for (const s of this.holders.values()) if (s.has(key)) return true;
    return false;
  }

  private trim(): void {
    for (const k of [...this.tiles.keys()]) if (!this.wanted(k)) this.tiles.delete(k);
  }

  private load(key: number): Promise<void> {
    let p = this.loading.get(key);
    if (!p) {
      const section = this.file.sections[this.sections.get(key)!]!;
      p = sectionData(this.file, section, this.inflate)
        .then((data) => {
          // Wanted still (a holder may have moved on while it inflated)?
          if (this.wanted(key) && !this.tiles.has(key)) {
            const h = decodeGroundTile(data, this.meta);
            this.tiles.set(key, h);
            this.decoded++;
          }
        })
        .finally(() => this.loading.delete(key));
      this.loading.set(key, p);
    }
    return p;
  }

  /** Tiles in the field now. */
  get size(): number {
    return this.tiles.size;
  }
}
