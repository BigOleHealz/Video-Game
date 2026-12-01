import { describe, expect, it } from 'vitest';
import { BARS, barAt, DRINK_POINTS, DRUNK_CAP, DRUNK_FADE_PER_SECOND, drunkStrength, PASS_OUT_TICKS } from './drink';
import { TICK_HZ } from './constants';
import { clubStatics } from './leisure/beach-club';
import { inLucero, luceroStatics } from './world/club-interior';
import type { StaticBox } from './casino/geometry';

const inside = (b: StaticBox, x: number, z: number, y = 0.5): boolean => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz && Math.abs(y - b.y) < b.hy;

describe('bars', () => {
  it('has each bar on the guest side of its counter, with the glass spot on the counter', () => {
    for (const bar of BARS) {
      const { x0, x1, z0, z1 } = bar.zone;
      expect(x1).toBeGreaterThan(x0);
      expect(z1).toBeGreaterThan(z0);
      const centre = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      expect(barAt(centre.x, centre.z)).toBe(BARS.indexOf(bar));
      expect(barAt(bar.counter.x, bar.counter.z)).toBe(-1);
    }
    expect(barAt(0, 0)).toBe(-1);
  });

  it('keeps the Lucero zone inside the club and clear of its furniture, and the Beach Club zone walkable', () => {
    const lucero = BARS[1]!.zone;
    for (const [x, z] of [[lucero.x0, lucero.z0], [lucero.x1, lucero.z1]] as const) expect(inLucero(x, z)).toBe(true);
    const walk = (zone: (typeof BARS)[number]['zone'], boxes: StaticBox[]): void => {
      // Somewhere in the zone a person can stand: a grid point not inside any solid that reaches body height.
      let free = 0;
      for (let x = zone.x0 + 0.2; x < zone.x1; x += 0.4) for (let z = zone.z0 + 0.2; z < zone.z1; z += 0.4) if (!boxes.some((b) => inside(b, x, z, 1))) free++;
      expect(free).toBeGreaterThan(8);
    };
    walk(lucero, luceroStatics());
    walk(BARS[0]!.zone, clubStatics(true));
  });
});

describe('drunkenness', () => {
  it('takes six drinks to pass out and fades in about five minutes from the cap', () => {
    expect(Math.ceil(DRUNK_CAP / DRINK_POINTS)).toBe(6);
    const fadeSeconds = DRUNK_CAP / DRUNK_FADE_PER_SECOND;
    expect(fadeSeconds).toBeGreaterThan(180);
    expect(fadeSeconds).toBeLessThan(420);
    expect(PASS_OUT_TICKS / TICK_HZ).toBeGreaterThanOrEqual(5);
    expect(drunkStrength(-3)).toBe(0);
    expect(drunkStrength(50)).toBe(0.5);
    expect(drunkStrength(900)).toBe(1);
  });
});
