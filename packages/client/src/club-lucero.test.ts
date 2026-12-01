import { describe, expect, it } from 'vitest';
import { LUCERO } from '@game/shared';
import { clubPlan } from './club-lucero';

describe('clubPlan', () => {
  const plan = clubPlan();
  const near = (x: number, z: number, pad: number) =>
    x > LUCERO.x - LUCERO.w / 2 - pad && x < LUCERO.x + LUCERO.w / 2 + pad && z > LUCERO.z - LUCERO.d / 2 - pad && z < LUCERO.z + LUCERO.d / 2 + pad;

  it('keeps everything at the club', () => {
    for (const p of plan.trim) expect(near(p.at[0], p.at[2], 4), p.at.join()).toBe(true);
    for (const q of plan.signs) expect(near(q.at[0], q.at[2], 2), q.region).toBe(true);
    for (const g of plan.glow) expect(near(g.at[0], g.at[2], 4)).toBe(true);
  });

  it('names the club and shows a dancer either side on each street face and the bay side', () => {
    const count = (r: string) => plan.signs.filter((q) => q.region === r).length;
    expect(count('name')).toBe(3);
    expect(count('gentlemen')).toBe(3);
    expect(count('dancer')).toBe(6);
    // Pairs face each other: one of each pair mirrored.
    expect(plan.signs.filter((q) => q.region === 'dancer' && q.flip).length).toBe(3);
    expect(count('girls')).toBe(4);
  });

  it('faces every quad outward with a reader-right that turns into its normal', () => {
    for (const q of plan.signs) {
      // right x up = normal for a front-facing quad (counter-clockwise from the front).
      const [rx, , rz] = q.right;
      expect([-rz, 0, rx].map((v) => Math.round(v) + 0)).toEqual(q.normal.map((v) => Math.round(v) + 0));
    }
  });

  it('gives the neon its glow and leaves solid parts dark', () => {
    expect(plan.trim.some((p) => (p.glow ?? 0) > 0)).toBe(true);
    expect(plan.trim.filter((p) => p.metal).every((p) => !p.glow)).toBe(true);
  });
});
