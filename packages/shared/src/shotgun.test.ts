import { describe, expect, it } from 'vitest';
import { aimRay, pelletRays, roundDamage, Weapon, WEAPONS } from './combat';

const shotgun = WEAPONS[Weapon.Shotgun]!;

describe('shotgun', () => {
  it('is a 12-gauge pump: nine pellets a shot, five shells, a pump a second', () => {
    expect(shotgun).toMatchObject({ name: 'shotgun', kind: 'gun', pellets: 9, magazine: 5 });
    expect(shotgun.interval).toBeGreaterThanOrEqual(25);
    // All nine at point blank put a full-health player down; one pellet alone doesn't.
    expect(shotgun.damage * shotgun.pellets!).toBeGreaterThanOrEqual(100);
    expect(shotgun.damage).toBeLessThan(40);
  });

  it('spreads its pellets over a disc of the given half-angle, one down the middle, the same for the same seed', () => {
    const aim = aimRay(0, 0, 0, 0.7, 0.2);
    const rays = pelletRays(aim, 9, shotgun.spread!, 1234);
    expect(rays).toHaveLength(9);
    expect(rays[0]!.dx).toBeCloseTo(aim.dx, 9);
    let widest = 0;
    for (const r of rays) {
      expect(Math.hypot(r.dx, r.dy, r.dz)).toBeCloseTo(1, 9);
      expect([r.ox, r.oy, r.oz]).toEqual([aim.ox, aim.oy, aim.oz]);
      widest = Math.max(widest, Math.acos(Math.min(1, r.dx * aim.dx + r.dy * aim.dy + r.dz * aim.dz)));
    }
    expect(widest).toBeLessThanOrEqual(shotgun.spread! + 1e-9);
    expect(widest).toBeGreaterThan(shotgun.spread! * 0.9);
    expect(pelletRays(aim, 9, shotgun.spread!, 1234)).toEqual(rays);
    expect(pelletRays(aim, 9, shotgun.spread!, 1235)).not.toEqual(rays);
    // Straight up still works (no degenerate cross axis).
    for (const r of pelletRays({ ox: 0, oy: 0, oz: 0, dx: 0, dy: 1, dz: 0 }, 9, 0.06, 1)) expect(Number.isFinite(r.dx + r.dy + r.dz)).toBe(true);
  });

  it('loses pellet damage past its falloff, to a quarter at its range; other guns never do', () => {
    expect(roundDamage(shotgun, 5)).toBe(shotgun.damage);
    expect(roundDamage(shotgun, shotgun.falloff!)).toBe(shotgun.damage);
    expect(roundDamage(shotgun, shotgun.range)).toBeCloseTo(shotgun.damage / 4, 9);
    expect(roundDamage(shotgun, 30)).toBeLessThan(shotgun.damage);
    expect(roundDamage(WEAPONS[Weapon.Carbine]!, 200)).toBe(WEAPONS[Weapon.Carbine]!.damage);
  });
});
