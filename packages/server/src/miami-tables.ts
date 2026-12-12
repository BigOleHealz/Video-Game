import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { inflateRaw } from 'node:zlib';
import { MiamiGroundStore, readMiamiLamps, readMiamiTable, readMiamiTrees, type Inflate, type MiamiLampRecords, type MiamiTreeRecords, type MiamiTableEntry, type MiamiTableFile, type MiamiTableId } from '@game/shared/miami-tables';

/** zlib's raw inflate on libuv's pool (a table's sections). */
export const inflate: Inflate = (bytes) => new Promise((done, fail) => inflateRaw(bytes, (error, out) => (error ? fail(error) : done(new Uint8Array(out.buffer, out.byteOffset, out.byteLength)))));

/**
 * Real Miami's data tables on the server (#1551, docs/miami/ARCHITECTURE.md section 2 "Data tables"): one loader a
 * process, made by the game server and passed to every room (online-ready rule 1: no module-level state), so a table is
 * read and decoded at most once a process and every room shares it. Nothing is read at start-up or by the warm-up's
 * rooms (they get none): a table loads the first time a room's Miami zone wakes and asks for it, with async file I/O
 * between ticks (zlib's inflate runs on libuv's pool). Files come from the built assets on disk (the manifest's
 * `miami` ids, under STATIC_DIR's game-assets/ in the production image, or dist-assets/ in development), never over HTTP.
 */
export class MiamiTables {
  private manifest: Promise<Record<string, MiamiTableEntry>> | null = null;
  private readonly files = new Map<MiamiTableId, Promise<MiamiTableFile>>();
  private ground: Promise<MiamiGroundStore> | null = null;
  private lampRecords: Promise<MiamiLampRecords> | null = null;
  private treeRecords: Promise<MiamiTreeRecords> | null = null;
  /** Tables read and decoded so far (tests: once a process, however many rooms). */
  reads = 0;

  /** `dir` holds manifest.json and the built tables (game-assets/ or dist-assets/). */
  constructor(readonly dir: string) {}

  private entries(): Promise<Record<string, MiamiTableEntry>> {
    this.manifest ??= readFile(join(this.dir, 'manifest.json'), 'utf8').then((text) => (JSON.parse(text) as { miami?: Record<string, MiamiTableEntry> }).miami ?? {});
    return this.manifest;
  }

  /** Whether the build has the table (a build without Miami's data, or before `pnpm assets`, has none). */
  async has(id: MiamiTableId): Promise<boolean> {
    return !!(await this.entries())[id];
  }

  /** A table by its manifest id: read once a process, then shared. Rejects if the build lacks it. */
  load(id: MiamiTableId): Promise<MiamiTableFile> {
    let p = this.files.get(id);
    if (!p) {
      p = this.entries().then(async (entries) => {
        const entry = entries[id];
        if (!entry) throw new Error(`Miami table ${id} is not in the asset manifest (run pnpm assets)`);
        const file = readMiamiTable(await readFile(join(this.dir, entry.file)));
        if (file.schemaVersion !== entry.schemaVersion || file.sourceSha256 !== entry.sourceSha256) throw new Error(`Miami table ${id} doesn't match its manifest entry`);
        this.reads++;
        return file;
      });
      // A failed read may be retried (a later wake asks again).
      p.catch(() => this.files.delete(id));
      this.files.set(id, p);
    }
    return p;
  }

  /** The real ground's tiles (miami/ground), as one store every room's zone holds tiles in. */
  groundStore(): Promise<MiamiGroundStore> {
    this.ground ??= this.load('miami/ground').then((file) => new MiamiGroundStore(file, inflate));
    this.ground.catch(() => (this.ground = null));
    return this.ground;
  }

  /** The street lights (miami/lamps, #1440), decoded once a process (~14k records, a few hundred KB) and shared. */
  lamps(): Promise<MiamiLampRecords> {
    this.lampRecords ??= this.load('miami/lamps').then((file) => readMiamiLamps(file, inflate));
    this.lampRecords.catch(() => (this.lampRecords = null));
    return this.lampRecords;
  }

  /** The street trees (miami/trees, #1445), decoded once a process (~30k records) and shared. */
  trees(): Promise<MiamiTreeRecords> {
    this.treeRecords ??= this.load('miami/trees').then((file) => readMiamiTrees(file, inflate));
    this.treeRecords.catch(() => (this.treeRecords = null));
    return this.treeRecords;
  }
}

/**
 * Where the built tables are: STATIC_DIR's game-assets/ (the production image: the client's dist copied to ./public),
 * else the repo's dist-assets/ (development, tests), else null (no build: Miami has its datum ground).
 */
export function miamiTablesDir(staticDir: string | undefined): string | null {
  const candidates = [staticDir && join(resolve(staticDir), 'game-assets'), resolve(import.meta.dirname, '../../../dist-assets')];
  for (const c of candidates) if (c && existsSync(join(c, 'manifest.json'))) return c;
  return null;
}
