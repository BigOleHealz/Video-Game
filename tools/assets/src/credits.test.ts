import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCredits, CREDITS_JSON, REPO_ROOT, serialize } from './credits';

const data = buildCredits(REPO_ROOT);
const entries = data.groups.flatMap((g) => g.entries);

/** Model files whose name is not in CREDITS.md, with the credited title that covers each. */
const ALIASES: Record<string, string> = {
  'army-man-fitted': 'Army Man',
  chainlink_fence_tileable: 'chainlink fence',
  'cheetah-supercar': 'Cheetah',
  coral_fish: 'coral fish',
  'j-type-hangar': 'j type hanger',
  'mike-alger': 'Rigged T-Pose Human Male',
  'palma-lounge-chair': 'Mid Century Lounge Chair',
  'young-centaur-far': 'Young Centaur',
  'young-centaur': 'Young Centaur',
};

describe('credits screen data', () => {
  it('is up to date with CREDITS.md (run pnpm assets:credits)', () => {
    expect(readFileSync(CREDITS_JSON, 'utf8')).toBe(serialize(data));
  });

  it('gives every entry a title, an author, a licence and (but for the artist-supplied music) a source link', () => {
    for (const e of entries) {
      expect(e.title.trim(), JSON.stringify(e)).not.toBe('');
      expect(e.author.trim(), e.title).not.toBe('');
      expect(e.author, e.title).not.toBe('unknown');
      expect(e.license.trim(), e.title).not.toBe('');
    }
    const music = data.groups.find((g) => g.id === 'music')!;
    for (const e of entries.filter((x) => !music.entries.includes(x))) expect(e.url, e.title).toMatch(/^https?:\/\//);
  });

  it('lists no source twice', () => {
    const urls = entries.map((e) => e.url).filter(Boolean);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('credits every model file: its credit record names the file or one of its words', () => {
    const records = [readFileSync(join(REPO_ROOT, 'CREDITS.md'), 'utf8')];
    const models = join(REPO_ROOT, 'assets/models');
    const missing: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          walk(p);
          continue;
        }
        if (!name.endsWith('.glb')) continue;
        const rel = relative(models, p).replace(/\.glb$/, '');
        const base = rel.split('/').pop()!;
        const sidecar = join(dir, `${base}-credits.txt`);
        const alias = ALIASES[base];
        const inRecord = records.some((r) => r.includes(base) || r.includes(rel)) || (alias !== undefined && entries.some((e) => e.title.includes(alias)));
        // Rocketbox characters are credited as a set (assets/models/characters/SOURCES.txt, LICENSE.txt).
        if (!inRecord && !existsSync(sidecar) && !rel.startsWith('characters/')) missing.push(rel);
      }
    };
    walk(models);
    expect(missing).toEqual([]);
  });
});
