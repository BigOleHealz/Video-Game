import { MIAMI_TILE, tileAt, tileKey } from '@game/shared';
import { MiamiGroundStore, readMiamiTable, type Inflate, type MiamiTableEntry, type MiamiTableFile, type MiamiTableId } from '@game/shared/miami-tables';

/** A table's manifest entry and its URL (AssetLibrary.miamiTable), or null when the build has none. */
export type MiamiTableLookup = (id: MiamiTableId) => { url: string; entry: MiamiTableEntry } | null;

/** Raw deflate in the browser: the platform's DecompressionStream (no inflate library in the bundle). */
export const browserInflate: Inflate = async (bytes) => {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/** Ground tiles kept decoded round the camera (m to a tile's square): the server's collider reach. */
const GROUND_TILE_REACH = 600;

/**
 * Real Miami's data tables on the client (#1551): in the lazy Miami chunk only (miami-view.ts makes one; nothing of it is
 * in the first download), fetched by manifest id from game-assets/ (content-hashed, served immutable) the first time
 * something asks, decoded once, and dropped with the view (leaving Miami or the room frees them; a late fetch is ignored).
 */
export class MiamiTablesClient {
  private readonly files = new Map<MiamiTableId, Promise<MiamiTableFile>>();
  private ground: MiamiGroundStore | null = null;
  private groundLoad: Promise<MiamiGroundStore | null> | null = null;
  private groundAt = Number.NaN;
  private disposed = false;
  /** Table ids fetched so far (__game.miami.tables). */
  readonly fetched: MiamiTableId[] = [];

  constructor(
    private readonly lookup: MiamiTableLookup,
    private readonly fetchImpl: (url: string) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }> = (url) => fetch(url),
    private readonly inflate: Inflate = browserInflate,
  ) {}

  /** A table by manifest id: fetched and read once. Rejects when the build lacks it or after dispose. */
  load(id: MiamiTableId): Promise<MiamiTableFile> {
    let p = this.files.get(id);
    if (!p) {
      const found = this.lookup(id);
      p = !found
        ? Promise.reject(new Error(`Miami table ${id} is not in the asset manifest`))
        : this.fetchImpl(found.url)
            .then(async (res) => {
              if (!res.ok) throw new Error(`Miami table ${id}: HTTP error`);
              const file = readMiamiTable(new Uint8Array(await res.arrayBuffer()));
              if (file.schemaVersion !== found.entry.schemaVersion || file.sourceSha256 !== found.entry.sourceSha256) throw new Error(`Miami table ${id} doesn't match its manifest entry`);
              if (this.disposed) throw new Error('Miami tables were dropped');
              this.fetched.push(id);
              return file;
            });
      this.files.set(id, p);
    }
    return p;
  }

  /** The real ground's store (miami/ground), or null when the build has no ground table. */
  groundStore(): Promise<MiamiGroundStore | null> {
    this.groundLoad ??= this.load('miami/ground').then(
      (file) => (this.disposed ? null : (this.ground = new MiamiGroundStore(file, this.inflate))),
      (error: unknown) => {
        console.warn('Miami ground table', error);
        return null;
      },
    );
    return this.groundLoad;
  }

  /** The ground tiles in the field now (heights by tileKey), or null before the table is in. */
  get groundField(): MiamiGroundStore['field'] | null {
    return this.ground?.field ?? null;
  }

  /** Each frame: keeps the ground tiles round (x, z) decoded (worked out again only when the camera crosses a tile). */
  update(x: number, z: number): void {
    if (!this.ground) {
      void this.groundStore();
      return;
    }
    const t = tileAt(x, z);
    const key = tileKey(t.tx, t.tz);
    if (key === this.groundAt) return;
    this.groundAt = key;
    const keys: number[] = [];
    const r = Math.ceil(GROUND_TILE_REACH / MIAMI_TILE);
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const x0 = (t.tx + dx) * MIAMI_TILE;
        const z0 = (t.tz + dz) * MIAMI_TILE;
        const ex = Math.max(x0 - x, 0, x - x0 - MIAMI_TILE);
        const ez = Math.max(z0 - z, 0, z - z0 - MIAMI_TILE);
        if (ex * ex + ez * ez <= GROUND_TILE_REACH * GROUND_TILE_REACH) keys.push(tileKey(t.tx + dx, t.tz + dz));
      }
    }
    void this.ground.want(this, keys).catch((error: unknown) => console.warn('Miami ground tiles', error));
  }

  /** What's loaded (the debug readout). */
  get counts(): { fetched: readonly string[]; groundTiles: number } {
    return { fetched: [...this.fetched], groundTiles: this.ground?.size ?? 0 };
  }

  /** Drops every table and decoded tile (the view's dispose). */
  dispose(): void {
    this.disposed = true;
    this.ground?.release(this);
    this.ground = null;
    this.files.clear();
    this.fetched.length = 0;
  }
}
