import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_HASH, miamiDataMismatch, MIAMI_RANGE, MIAMI_RANGE_SLACK, MIAMI_ZONE_REACH } from '../../../packages/shared/src';
import { computeMiamiDataHash, shippedDataFiles } from './data-hash';

describe('MIAMI_DATA_HASH (F10 guards)', () => {
  it('covers the generated blockout and coast modules', () => {
    const files = shippedDataFiles();
    expect(files).toContain('packages/shared/src/world/miami/blockout-data.ts');
    expect(files).toContain('packages/shared/src/world/miami/coast-data.ts');
  });

  it('matches the shipped data: regenerated data needs `pnpm miami:hash` and a commit of data-hash.ts', () => {
    expect(MIAMI_DATA_HASH.toString(16).padStart(8, '0'), 'data changed without `pnpm miami:hash`').toBe(computeMiamiDataHash());
  });

  it('makes a client refuse a server whose Miami data differs, and accept its own', () => {
    expect(miamiDataMismatch({ miamiData: MIAMI_DATA_HASH })).toBe(false);
    expect(miamiDataMismatch({ miamiData: (MIAMI_DATA_HASH ^ 1) >>> 0 })).toBe(true);
  });

  it('has one MIAMI_RANGE: frame.ts defines it, nothing else restates a number', () => {
    expect(MIAMI_RANGE).toBe(1800);
    expect(MIAMI_RANGE + MIAMI_RANGE_SLACK).toBeLessThan(2067);
    expect(MIAMI_ZONE_REACH).toBeLessThanOrEqual(MIAMI_RANGE);
    for (const doc of ['docs/miami/ARCHITECTURE.md', 'docs/miami/NORTH.md', 'docs/miami/ROADMAP.md', 'docs/MIAMI-ISLAND.md']) {
      const text = readFileSync(new URL(`../../../${doc}`, import.meta.url), 'utf8');
      expect(text, doc).not.toMatch(/MIAMI_RANGE`?\s*(\(|=|is|:)?\s*(about\s*)?2,?000/);
    }
  });

  // The world move (reframe.py, ARCHITECTURE section 3) only shifts files in its FILES map, so a world-metre data file
  // that records its miamiOrigin and isn't listed there would silently stay on the old frame. Skipped until reframe.py lands.
  it.skipIf(!existsSync(new URL('./../py/reframe.py', import.meta.url)))('lists every data file that records miamiOrigin in reframe.py FILES', () => {
    const reframe = readFileSync(new URL('./../py/reframe.py', import.meta.url), 'utf8');
    const dir = new URL('../../../assets/miami/', import.meta.url).pathname;
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n.endsWith('.json') ? [join(d, n)] : []));
    const unlisted = walk(dir)
      .filter((f) => readFileSync(f, 'utf8').includes('"miamiOrigin"'))
      .map((f) => f.slice(dir.length))
      .filter((rel) => !reframe.includes(rel.includes('/') ? rel.split('/').pop()! : rel));
    expect(unlisted).toEqual([]);
  });
});
