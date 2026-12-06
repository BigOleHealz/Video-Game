import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('military base floodlight pools', () => {
  it('light the ground multiplicatively (lit-pool) instead of laying additive discs on grass and roofs', () => {
    const src = readFileSync(new URL('./base-view.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/litPoolMaterial\(\{ name: 'base-light-pools'/);
    expect(src).not.toMatch(/AdditiveBlending/);
  });
});
