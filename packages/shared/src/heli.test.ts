import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { createHeli, fall, flyTowards, flyVelocity, heliAltitude, HELI_CRUISE_ALT, HELI_ROOF_CLEARANCE, HELI_SPEED, orbitVelocity } from './heli';
import { CITY } from './world/city';

describe('helicopter flight', () => {
  it('settles onto its circle from far out and from inside it, and holds it', () => {
    for (const [x, z] of [[300, -40], [3, 2]] as const) {
      const h = createHeli(1, x, 40, z, 0);
      const off: number[] = [];
      for (let i = 0; i < 30 * 90; i++) {
        const w = orbitVelocity(h.x, h.z, 0, 0, 24, 9);
        flyVelocity(h, w.vx, w.vz, 40, TICK_DT);
        if (i > 30 * 60) off.push(Math.abs(Math.hypot(h.x, h.z) - 24));
      }
      expect(Math.max(...off)).toBeLessThan(2);
      expect(Math.hypot(h.vx, h.vz)).toBeGreaterThan(7);
    }
  });

  it('follows a moving circle, and never exceeds its top speed', () => {
    const h = createHeli(1, 0, 40, 24, 0);
    let cx = 0;
    let top = 0;
    const off: number[] = [];
    for (let i = 0; i < 30 * 60; i++) {
      cx += 15 * TICK_DT;
      const w = orbitVelocity(h.x, h.z, cx, 0, 24, 9, 15, 0);
      flyVelocity(h, w.vx, w.vz, 40, TICK_DT);
      top = Math.max(top, Math.hypot(h.vx, h.vz));
      if (i > 30 * 40) off.push(Math.abs(Math.hypot(h.x - cx, h.z) - 24));
    }
    expect(top).toBeLessThanOrEqual(HELI_SPEED + 1e-6);
    expect(Math.max(...off)).toBeLessThan(8);
  });

  it('arrives at a point without overshooting far, and tilts into its acceleration', () => {
    const h = createHeli(1, 0, 40, 0, 0);
    let pitched = 0;
    for (let i = 0; i < 30 * 30; i++) {
      flyTowards(h, 0, 40, -200, HELI_SPEED, TICK_DT);
      pitched = Math.max(pitched, h.pitch);
    }
    expect(Math.hypot(h.x, h.z + 200)).toBeLessThan(3);
    expect(h.z).toBeGreaterThan(-205);
    // Accelerating forward (nose to -Z, yaw 0) dips the nose.
    expect(pitched).toBeGreaterThan(0.1);
  });

  it('flies over tall roofs with room to spare and at cruise height over open ground', () => {
    const tall = [...CITY.buildings].sort((a, b) => b.h - a.h)[0]!;
    expect(heliAltitude(CITY.buildings, tall.x, tall.z)).toBe(tall.h + HELI_ROOF_CLEARANCE);
    expect(heliAltitude(CITY.buildings, 2000, 2000)).toBe(HELI_CRUISE_ALT);
  });

  it('falls, spinning, to the ground when shot down', () => {
    const h = createHeli(1, 0, 40, 0, 0);
    h.vx = 10;
    const yaw = h.yaw;
    let ticks = 0;
    while (!fall(h, TICK_DT) && ticks < 30 * 20) ticks++;
    expect(h.y).toBe(0);
    expect(ticks).toBeLessThan(30 * 6);
    expect(h.x).toBeGreaterThan(5);
    expect(h.yaw).not.toBeCloseTo(yaw, 1);
  });
});
