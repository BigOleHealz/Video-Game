import { describe, expect, it } from 'vitest';
import { FoliageView } from './foliage';

// A 10 m run of 2.1 m hedge, about 50 m² of leafy surface.
const plant = (shadows: boolean, lod: number): number => {
  const f = new FoliageView('test', { shadows, lod, assets: null });
  f.hedge(0, 0, 5, 0.45, 0, 2.1);
  return f.cards;
};

describe('FoliageView leaf cards', () => {
  it('plants far fewer on Low: 26 a square metre took Casa Luma\'s garden from 3.8 to 1 fps in software rendering', () => {
    const low = plant(false, 1);
    expect(low).toBeLessThan(600);
    expect(low).toBeGreaterThan(300);
    expect(plant(true, 1)).toBeGreaterThan(low * 5);
  });
});
