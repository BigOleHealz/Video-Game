import { describe, expect, it } from 'vitest';
import { hornNotes } from './horns';

describe('car horns', () => {
  it('sound two notes a major third apart, pitched a little differently from car to car', () => {
    const [low, high] = hornNotes(7);
    expect(high / low).toBeCloseTo(1.26, 2);
    expect(low).toBeGreaterThanOrEqual(380);
    expect(low).toBeLessThanOrEqual(380 + 8 * 11);
    const lows = new Set(Array.from({ length: 30 }, (_, i) => hornNotes(i)[0]));
    expect(lows.size).toBeGreaterThan(5);
  });
});

describe('recorded horns', () => {
  it('a car blows its model\'s horn, pitched a little per car; the destroyer its ship\'s horn; other boats the synthesised pair', async () => {
    const { hornFor } = await import('./horns');
    const { VehicleModel } = await import('@game/shared');
    expect(hornFor({ id: 1 })!.sound).toBe('horn-car');
    expect(hornFor({ id: 1, model: VehicleModel.Cheetah })!.sound).toBe('horn-car');
    expect(hornFor({ id: 9, model: VehicleModel.Humvee })!.sound).toBe('horn-truck');
    expect(hornFor({ id: 9, model: VehicleModel.Destroyer })!.sound).toBe('ship-horn');
    expect(hornFor({ id: 9, model: VehicleModel.Speedboat })).toBeNull();
    const rates = new Set(Array.from({ length: 20 }, (_, i) => hornFor({ id: 1000 + i })!.rate));
    expect(rates.size).toBeGreaterThan(3);
  });
});
