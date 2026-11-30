import { describe, expect, it } from 'vitest';
import { wheelEffects } from './fx';

describe('wheel effects', () => {
  it('throw spray and smoke from a car, never from a boat (white puffs drew over the cruiser\'s deck)', () => {
    expect(wheelEffects({})).toBe(true);
    expect(wheelEffects({ boat: false })).toBe(true);
    expect(wheelEffects({ boat: true })).toBe(false);
  });
});
