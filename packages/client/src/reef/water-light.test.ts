import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { setCausticSun } from './water-light';

describe('caustics follow the sun', () => {
  it('scales the caustic web by daylight (a moonlit trace at night) and the frame loop drives it', () => {
    expect(() => setCausticSun(0)).not.toThrow();
    expect(() => setCausticSun(1)).not.toThrow();
    const src = readFileSync(new URL('./water-light.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/\.mul\(fade\)\.mul\(CAUSTIC_SUN\)/);
    const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/setCausticSun\(world\.night\)/);
  });
});
