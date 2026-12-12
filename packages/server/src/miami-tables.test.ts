import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, miamiToWorld, tileAt, tileKey } from '@game/shared';
import { buildMiamiTables } from '../../../tools/assets/src/miami/build';
import { MiamiTables, miamiTablesDir } from './miami-tables';
import { Room } from './room';
import { startGameServer } from './game-server';

/** #1551: the server reads Miami's tables from its own built files, once a process, only when a zone wakes. */
const repo = resolve(import.meta.dirname, '../../..');
const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0 } as const;
let staticDir = '';
let assets = '';

beforeAll(async () => {
  await initPhysics();
  // A production-shaped static dir: the client's dist with the built assets under game-assets/.
  staticDir = mkdtempSync(join(tmpdir(), 'miami-static-'));
  assets = join(staticDir, 'game-assets');
  mkdirSync(assets);
  const miami = buildMiamiTables(repo, assets, {}, () => {});
  writeFileSync(join(assets, 'manifest.json'), JSON.stringify({ version: 1, models: {}, miami }));
});
afterAll(() => rmSync(staticDir, { recursive: true, force: true }));

describe('Miami data tables on the server (#1551)', () => {
  it('finds the built tables under STATIC_DIR and reads a table by its manifest id', async () => {
    expect(miamiTablesDir(staticDir)).toBe(assets);
    const tables = new MiamiTables(assets);
    expect(await tables.has('miami/ground')).toBe(true);
    const ground = await tables.load('miami/ground');
    expect(ground.records).toBeGreaterThan(400);
    expect(ground.meta['stepM']).toBe(4);
    await expect(new MiamiTables(join(staticDir, 'nowhere')).load('miami/ground')).rejects.toThrow();
  });

  it('two rooms waking Miami read and decode each table once, and share the ground tiles', async () => {
    const tables = new MiamiTables(assets);
    const a = new Room(undefined, { ...quiet, miamiTables: tables });
    const b = new Room(undefined, { ...quiet, miamiTables: tables });
    const open = new Set([a, b]);
    const drop = (r: Room) => open.delete(r) && r.dispose();
    try {
      expect(tables.reads).toBe(0);
      const at = miamiToWorld(80, -335); // Ocean Drive at 8th Street
      a.miami.wakeFor(at.x, at.z);
      b.miami.wakeFor(at.x, at.z);
      await Promise.all([a.miami.ready(), b.miami.ready()]);
      // Two tables, each read once for both rooms: the ground and the street furniture (#1442).
      expect(tables.reads).toBe(2);
      expect(a.miami.tiles.furniture.total).toBeGreaterThan(0);
      expect(b.miami.tiles.furniture.total).toBe(a.miami.tiles.furniture.total);
      // A tick later each zone holds the tiles round its player.
      a.miami.wakeFor(at.x, at.z);
      b.miami.wakeFor(at.x, at.z);
      const store = await tables.groundStore();
      const here = tileAt(at.x, at.z);
      const key = tileKey(here.tx, here.tz);
      expect(store.has(key)).toBe(true);
      await store.want({}, []);
      await new Promise((r) => setTimeout(r, 50));
      expect(a.miami.groundField?.tiles.has(key)).toBe(true);
      expect(b.miami.groundField).toBe(a.miami.groundField);
      const decoded = store.decoded;
      expect(decoded).toBe(store.size);
      // The Ocean Drive tile is real ground: about 1 to 2 m above the sea.
      const h = a.miami.groundField!.tiles.get(key)!;
      expect(Math.max(...h)).toBeGreaterThan(0.5);
      // One room leaves: the other still holds the tiles. Both gone: nothing decoded is kept.
      drop(a);
      expect(store.size).toBe(decoded);
      drop(b);
      expect(store.size).toBe(0);
    } finally {
      for (const r of [...open]) drop(r);
    }
  });

  it('reads nothing at start-up or in the warm-up rooms', async () => {
    const server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir, warmUpTicks: 30 });
    try {
      expect(server.miamiTables?.dir).toBe(assets);
      expect(server.miamiTables?.reads).toBe(0);
    } finally {
      await server.close();
    }
  });
});
