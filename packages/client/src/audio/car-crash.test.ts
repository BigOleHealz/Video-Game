import { describe, expect, it } from 'vitest';
import { crashLayers } from './car-crash';

describe('car crash layers', () => {
  it('a head-on hit crunches harder and lower the more speed it lost, adding a heavy crash and then glass', () => {
    const tap = crashLayers(5, 1, 1500, 8);
    const hard = crashLayers(20, 2, 1500, 30);
    expect(tap.map((l) => l.sound)).toEqual(['crash']);
    expect(hard.map((l) => l.sound)).toEqual(['crash', 'crash-heavy', 'car-glass']);
    expect(hard[0]!.level).toBeGreaterThan(tap[0]!.level);
    expect(hard[0]!.rate).toBeLessThan(tap[0]!.rate);
  });

  it('a heavier vehicle sounds lower', () => {
    expect(crashLayers(15, 5, 1900, 20)[0]!.rate).toBeLessThan(crashLayers(15, 5, 1100, 20)[0]!.rate);
  });

  it('scrapes when it keeps its speed through the damage at a pace, and pings for gunfire', () => {
    expect(crashLayers(15, 14, 1500, 10).map((l) => l.sound)).toEqual(['car-scrape']);
    expect(crashLayers(15, 15, 1500, 10).map((l) => l.sound)).toEqual(['bullet-metal']);
    expect(crashLayers(0, 0, 1500, 10).map((l) => l.sound)).toEqual(['bullet-metal']);
  });
});
