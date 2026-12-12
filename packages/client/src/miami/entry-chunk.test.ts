import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * F10: Miami's data and code stay out of the entry chunk. The graph is what the bundler would put in it: every file
 * reachable from main.ts through static imports and re-exports (dynamic `import()` starts a lazy chunk and is not
 * followed). A static import of a Miami data module or the Miami view fails here.
 */
const SRC = resolve(__dirname, '..');
const SHARED = resolve(SRC, '../../shared/src');
const FORBIDDEN = [/\/miami\/(blockout|coast)-data\.ts$/, /miami\/miami-(view|blockout-view|far|ground|poly-view|poly-mesh)\.ts$/, /\/miami\/coast\.ts$/, /deco-kit/, /facade[^/]*\.json$/, /\/miami\/[^/]*-data\.ts$/, /\/miami\/poly-(source|fracture)\.ts$/];
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'"\n;]*?\sfrom\s*)?['"]([^'"]+)['"]/g;

function resolveSpec(spec: string, from: string): string | null {
  if (spec === '@game/shared') return join(SHARED, 'index.ts');
  if (spec === '@game/shared/miami-blockout') return join(SHARED, 'world/miami/blockout-data.ts');
  if (spec === '@game/shared/miami-blockout-physics') return join(SHARED, 'world/miami/blockout-physics.ts');
  if (spec === '@game/shared/miami-coast') return join(SHARED, 'world/miami/coast-data.ts');
  // The polygon fracture (F6 #1574): 44 KB with poly-fracture.ts, fetched beside the blockout, never eagerly.
  if (spec === '@game/shared/miami-poly') return join(SHARED, 'world/miami/poly-source.ts');
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, join(base, 'index.ts')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** The files a static import walk from `entry` reaches. */
export function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length > 0) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (!f.endsWith('.ts')) continue;
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(STATIC_IMPORT)) {
      const r = resolveSpec(m[1]!, f);
      if (r) todo.push(r);
    }
  }
  return seen;
}

const rel = (f: string) => f.replace(resolve(SRC, '../../..') + '/', '');
/** Miami's share of the entry chunk, in source bytes: the lands table, frame, hulls and map points (all small). */
const MIAMI_SHARE_CAP = 70_000;

describe('Miami stays out of the entry chunk', () => {
  const graph = staticGraph(join(SRC, 'main.ts'));

  it('reaches no Miami data module, facade JSON, deco kit or Miami view code statically', () => {
    expect([...graph].map(rel).filter((f) => FORBIDDEN.some((re) => re.test(f)))).toEqual([]);
  });

  it('keeps Miami\'s statically imported source under its byte cap', () => {
    const miami = [...graph].filter((f) => /\/world\/miami\/|\/client\/src\/miami\//.test(f));
    const bytes = miami.reduce((n, f) => n + statSync(f).size, 0);
    expect(bytes, `Miami share of the entry graph: ${(bytes / 1024).toFixed(1)} KB across ${miami.length} files`).toBeLessThanOrEqual(MIAMI_SHARE_CAP);
  });

  it('would catch an eager import of the polygon fracture (the walker knows `@game/shared/miami-poly`)', () => {
    // A file that does import it statically (this folder's test of the cut buildings' view): the walk reaches both
    // of its files, so an import of it from the entry chunk would fail the first test.
    const probe = [...staticGraph(join(SRC, 'miami/miami-poly-view.test.ts'))].map(rel);
    expect(probe.some((f) => /world\/miami\/poly-source\.ts$/.test(f))).toBe(true);
    expect(probe.some((f) => /world\/miami\/poly-fracture\.ts$/.test(f))).toBe(true);
    expect(probe.filter((f) => FORBIDDEN.some((re) => re.test(f))).length).toBeGreaterThan(3);
    // The session's wiring of it (poly-session.ts, in the entry chunk) only names its types.
    const wiring = [...staticGraph(join(SRC, 'poly-session.ts'))].map(rel);
    expect(wiring.filter((f) => FORBIDDEN.some((re) => re.test(f)))).toEqual([]);
  });

  it('would catch an eager import of a Miami data module (the walker follows it)', () => {
    const probe = staticGraph(join(SRC, 'miami/coast.ts'));
    expect([...probe].map(rel).some((f) => /miami\/coast-data\.ts$/.test(f))).toBe(true);
  });
});
