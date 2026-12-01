import { describe, expect, it } from 'vitest';
import { skylineAnchor } from './skyline';

describe('skylineAnchor', () => {
  it('follows the player', () => {
    expect(skylineAnchor({ x: 3, z: -4 }, null)).toEqual({ x: 3, z: -4 });
  });

  it('follows the screenshot camera’s target, so a far shot is never inside the ring', () => {
    // Regression: Low screenshots of Lantern Park (460 m from spawn) came out washed-out grey because the ring
    // (356 m out on Low) stayed on the player at the spawn and its shore covered the park.
    expect(skylineAnchor({ x: 0, z: 0 }, [-24, 30, -420, -24, 0, -470])).toEqual({ x: -24, z: -470 });
  });
});
