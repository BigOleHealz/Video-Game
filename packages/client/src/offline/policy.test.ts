import { describe, expect, it } from 'vitest';
import { ASSET_CACHE, SHELL_CACHE, cacheFor, cacheKey, downloadBlocked, optedIn, QUOTA_MARGIN, staleEntries, strategyFor, worldFiles, type RequestInfo } from './policy';

const O = 'https://game.example';
const get = (path: string, extra: Partial<RequestInfo> = {}): RequestInfo => ({ url: O + path, method: 'GET', navigate: false, range: false, ...extra });

describe('offline cache opt-in', () => {
  it('is on only for pages with ?offline', () => {
    expect(optedIn(`${O}/?offline`)).toBe(true);
    expect(optedIn(`${O}/?play&offline`)).toBe(true);
    expect(optedIn(`${O}/?offline=1&quality=low`)).toBe(true);
    expect(optedIn(`${O}/`)).toBe(false);
    expect(optedIn(`${O}/?play`)).toBe(false);
    expect(optedIn(`${O}/?play#offline`)).toBe(false);
    expect(optedIn('not a url')).toBe(false);
  });
});

describe('offline cache strategy', () => {
  it('serves content-hashed files from disk', () => {
    expect(strategyFor(get('/game-assets/models/cars__sedan.lod0.0123abcdef.glb'), O)).toBe('cache-first');
    expect(strategyFor(get('/game-assets/materials/asphalt.color.1024.a1b2c3d4e5.webp'), O)).toBe('cache-first');
    expect(strategyFor(get('/game-assets/audio/shotgun.9f8e7d6c5b.ogg'), O)).toBe('cache-first');
    expect(strategyFor(get('/assets/index-BxY7_a-Q.js'), O)).toBe('cache-first');
  });

  it('always asks the network first for files that keep their name (the manifest, the page, the transcoder)', () => {
    // A stale manifest once drew every building as a grey box (server static.ts UNHASHED).
    expect(strategyFor(get('/game-assets/manifest.json'), O)).toBe('network-first');
    expect(strategyFor(get('/?offline&play', { navigate: true }), O)).toBe('network-first');
    expect(strategyFor(get('/basis/basis_transcoder.wasm'), O)).toBe('network-first');
    expect(strategyFor(get('/game-assets/something-unhashed.bin'), O)).toBe('network-first');
    expect(strategyFor(get('/assets/unhashed.js'), O)).toBe('network-first');
  });

  it('leaves the socket, the API, other sites, writes, dev modules and ranged media alone', () => {
    expect(strategyFor(get('/ws?v=80'), O)).toBe('bypass');
    expect(strategyFor(get('/api/rooms'), O)).toBe('bypass');
    expect(strategyFor(get('/healthz'), O)).toBe('bypass');
    expect(strategyFor(get('/src/main.ts'), O)).toBe('bypass');
    expect(strategyFor(get('/offline-sw.js'), O)).toBe('bypass');
    expect(strategyFor({ ...get('/game-assets/x.0123abcdef.glb'), url: 'https://cdn.other/game-assets/x.0123abcdef.glb' }, O)).toBe('bypass');
    expect(strategyFor(get('/game-assets/x.0123abcdef.glb', { method: 'POST' }), O)).toBe('bypass');
    expect(strategyFor(get('/game-assets/audio/song.0123abcdef.mp3', { range: true }), O)).toBe('bypass');
  });

  it('keys the page without its query and assets with theirs', () => {
    expect(cacheKey(get('/?offline&play=zombies', { navigate: true }))).toBe(`${O}/`);
    expect(cacheKey(get('/game-assets/a.0123abcdef.glb'))).toBe(`${O}/game-assets/a.0123abcdef.glb`);
    expect(cacheFor('cache-first')).toBe(ASSET_CACHE);
    expect(cacheFor('network-first')).toBe(SHELL_CACHE);
  });
});

describe('offline world download', () => {
  it('lists every model LOD, clip set, material size, environment and sound, but no songs', () => {
    const files = worldFiles({
      models: { car: { lods: [{ file: 'models/car.lod0.a.glb' }, { file: 'models/car.lod1.b.glb' }] } },
      clips: { walk: { file: 'animations/walk.c.glb' } },
      materials: { asphalt: { sizes: { 1024: { color: 'materials/a.1024.d.webp' }, 512: { color: 'materials/a.512.e.webp' } } } },
      environments: { hall: 'environments/hall.f.hdr' },
      audio: { sounds: { shot: { files: [{ ogg: 'audio/shot.g.ogg', m4a: 'audio/shot.h.m4a' }] } } },
    });
    expect(files.sort()).toEqual(
      ['animations/walk.c.glb', 'audio/shot.g.ogg', 'audio/shot.h.m4a', 'environments/hall.f.hdr', 'materials/a.1024.d.webp', 'materials/a.512.e.webp', 'models/car.lod0.a.glb', 'models/car.lod1.b.glb'].map((f) => '/game-assets/' + f).sort(),
    );
  });

  it('drops only files under the listed prefixes that the build no longer lists', () => {
    const cached = [`${O}/game-assets/old.glb`, `${O}/game-assets/new.glb`, `${O}/assets/index-old.js`];
    expect(staleEntries(cached, new Set([`${O}/game-assets/new.glb`]), [`${O}/game-assets/`])).toEqual([`${O}/game-assets/old.glb`]);
    // A missing list (failed fetch) never empties the cache.
    expect(staleEntries(cached, new Set(), [`${O}/game-assets/`])).toEqual([]);
  });

  it('runs only on a visible tab with an unmetered, fast connection and room in the quota', () => {
    const need = 100e6;
    expect(downloadBlocked({ need, hidden: false })).toBeNull();
    expect(downloadBlocked({ need, hidden: true })).toBe('hidden');
    expect(downloadBlocked({ need, hidden: false, connection: { saveData: true } })).toBe('save-data');
    expect(downloadBlocked({ need, hidden: false, connection: { type: 'cellular', effectiveType: '4g' } })).toBe('cellular');
    expect(downloadBlocked({ need, hidden: false, connection: { effectiveType: '3g' } })).toBe('slow-network');
    expect(downloadBlocked({ need, hidden: false, connection: { type: 'wifi', effectiveType: '4g' } })).toBeNull();
    expect(downloadBlocked({ need, hidden: false, storage: { usage: 0, quota: need + QUOTA_MARGIN - 1 } })).toBe('quota');
    expect(downloadBlocked({ need, hidden: false, storage: { usage: 10e6, quota: 2e9 } })).toBeNull();
  });
});
