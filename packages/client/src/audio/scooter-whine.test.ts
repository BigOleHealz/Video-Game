import { describe, expect, it } from 'vitest';
import { whinePitch } from './scooter-whine';

describe('the diver scooter whine', () => {
  it('rises with speed and holds at the ends', () => {
    expect(whinePitch(0)).toBe(160);
    expect(whinePitch(4)).toBeGreaterThan(whinePitch(2));
    expect(whinePitch(8)).toBe(310);
    expect(whinePitch(20)).toBe(310);
  });
});
