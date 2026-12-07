import { expect, it } from 'vitest';
import { installIsleFields, isleField } from './viaduct-physics';
import { CITY_WITH_BASE } from './world/military';

it('restores every production collider grid bit for bit, and rejects a truncated pack atomically', () => {
  const lands = CITY_WITH_BASE.lands.filter((land) => land.outline);
  const original = lands.map(isleField);
  const heights = new Float32Array(original.reduce((n, grid) => n + grid.heights.length, 0));
  let offset = 0;
  for (const grid of original) { heights.set(grid.heights, offset); offset += grid.heights.length; }
  const restored = lands.map((land) => ({ ...land }));
  expect(installIsleFields(restored, heights)).toBe(true);
  expect(installIsleFields(restored, heights.subarray(1))).toBe(false);
  for (const [i, land] of restored.entries()) {
    const { heights: before, ...oldGrid } = original[i]!;
    const { heights: after, ...newGrid } = isleField(land);
    expect(newGrid).toEqual(oldGrid);
    expect(after.buffer).toBe(heights.buffer);
    const beforeBits = new Uint32Array(before.buffer, before.byteOffset, before.length);
    const afterBits = new Uint32Array(after.buffer, after.byteOffset, after.length);
    expect(afterBits.every((value, j) => value === beforeBits[j])).toBe(true);
  }
});
