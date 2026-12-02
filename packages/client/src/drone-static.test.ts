import { describe, expect, it } from 'vitest';
import { DRONE_SPECS, DroneKind, droneLinkLost, droneSignal } from '@game/shared';
import { fillStatic, picturePull, staticLevel, STATIC_H, STATIC_W } from './drone-static';

function seeded(): () => number {
  let s = 7;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}
const coverage = (level: number): number => {
  const px = new Uint8ClampedArray(STATIC_W * STATIC_H * 4);
  fillStatic(px, STATIC_W, STATIC_H, level, 1, seeded());
  let lit = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i]! > 40) lit++;
  return lit / (STATIC_W * STATIC_H);
};

describe('drone signal and static', () => {
  it('is clean out to 60% of the range, then falls steadily to nothing at the range', () => {
    for (const kind of [DroneKind.Camera, DroneKind.Bomb]) {
      const { range, fade } = DRONE_SPECS[kind];
      expect(fade).toBeCloseTo(range * 0.6, 5);
      expect(droneSignal(kind, fade)).toBe(1);
      expect(droneSignal(kind, range)).toBeCloseTo(0, 6);
      let last = 1;
      for (let d = fade; d <= range; d += 1) {
        const s = droneSignal(kind, d);
        expect(s).toBeLessThanOrEqual(last + 1e-9);
        expect(last - s).toBeLessThan(0.05);
        last = s;
      }
      expect(droneLinkLost(kind, range - 0.1)).toBe(false);
      expect(droneLinkLost(kind, range)).toBe(true);
    }
  });

  it('halves the old ranges', () => {
    expect(DRONE_SPECS[DroneKind.Camera].range).toBe(150);
    expect(DRONE_SPECS[DroneKind.Bomb].range).toBe(200);
  });

  it('shows no static on a good link, more as it weakens, and a solid screen at the end', () => {
    expect(staticLevel(1)).toBe(0);
    expect(coverage(0)).toBe(0);
    expect(staticLevel(0.5)).toBeGreaterThan(0.2);
    expect(coverage(staticLevel(0.5))).toBeGreaterThan(0.1);
    expect(coverage(staticLevel(0.5))).toBeLessThan(coverage(staticLevel(0.1)));
    expect(coverage(1)).toBeGreaterThan(0.95);
    expect(picturePull(1)).toBe(0);
    expect(picturePull(0)).toBeCloseTo(0.75, 5);
  });
});
