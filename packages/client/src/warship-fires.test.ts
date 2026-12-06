import { describe, expect, it } from 'vitest';
import { shipFires } from './warship-parts';

describe("the destroyer's deck fires", () => {
  it('burns in each zone that has taken real damage, harder the worse it is', () => {
    expect(shipFires(undefined, false)).toEqual([]);
    expect(shipFires([20, 0, 0, 0, 0], false)).toEqual([]);
    const fires = shipFires([255, 60, 0, 0, 255], false);
    expect(fires.length).toBe(2);
    expect(fires[0]!.along).toBeLessThan(0);
    expect(fires[0]!.heat).toBeGreaterThan(fires[1]!.heat);
  });

  it('burns all along her as she goes down, never past four fires', () => {
    const fires = shipFires([255, 255, 255, 0, 255], true);
    expect(fires.length).toBe(4);
    expect(fires.every((f) => f.heat > 0)).toBe(true);
  });
});
