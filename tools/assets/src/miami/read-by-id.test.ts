import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #1551: game code reads Miami's data only by table id (loadMiamiTable / MiamiTables.load, MiamiTablesClient.load), never
 * from assets/miami/ or a Miami JSON file: those are the offline sources `pnpm assets` builds from, not in the image.
 * Comments may name them; code (imports and string literals) may not. Tests are exempt.
 */
const repo = resolve(import.meta.dirname, '../../../..');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules' || name === 'dist') continue;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** The code with comments blanked (good enough for this check: no regex literal in the game holds a comment opener). */
export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

export function namesMiamiSource(code: string): boolean {
  return /assets\/miami\b/.test(code) || /(?:from|import\()\s*['"][^'"]*miami[^'"]*\.json['"]/.test(code);
}

describe('Miami data is read by table id only (#1551)', () => {
  it('flags a source path or a Miami JSON import in code, not in a comment', () => {
    expect(namesMiamiSource(stripComments("// built from assets/miami/ground\nconst x = 1;"))).toBe(false);
    expect(namesMiamiSource(stripComments("const f = 'assets/miami/ground/ground.bin';"))).toBe(true);
    expect(namesMiamiSource(stripComments("import data from '../../assets/miami/civic.json';"))).toBe(true);
    expect(namesMiamiSource(stripComments("const m = await import('./miami-port.json');"))).toBe(true);
  });

  it('no file under packages/ names assets/miami/ or imports a Miami JSON', () => {
    const offenders = sources(join(repo, 'packages')).filter((f) => namesMiamiSource(stripComments(readFileSync(f, 'utf8'))));
    expect(offenders.map((f) => relative(repo, f))).toEqual([]);
  });
});
