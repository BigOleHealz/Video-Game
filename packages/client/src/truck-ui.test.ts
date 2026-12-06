import { describe, expect, it } from 'vitest';
import { chipTop } from './truck-ui';

describe('cash truck chip placement (#902)', () => {
  it('sits under the lowest shown chip in the top-right column, and keeps its own place when none shows', () => {
    const jetpack = { top: 96, bottom: 124, width: 120, height: 28 };
    const sound = { top: 104, bottom: 126, width: 90, height: 22 };
    const hidden = { top: 0, bottom: 0, width: 0, height: 0 };
    expect(chipTop([jetpack, sound])).toBe(134);
    expect(chipTop([hidden])).toBeNull();
    expect(chipTop([hidden, jetpack])).toBe(132);
  });
});
