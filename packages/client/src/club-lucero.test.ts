import { describe, expect, it } from 'vitest';
import { clubGlass, LUCERO, LUCERO_DOOR, LUCERO_DOOR_HEIGHT } from '@game/shared';
import { clubPlan } from './club-lucero';

describe('clubPlan', () => {
  const plan = clubPlan();
  const near = (x: number, z: number, pad: number) =>
    x > LUCERO.x - LUCERO.w / 2 - pad && x < LUCERO.x + LUCERO.w / 2 + pad && z > LUCERO.z - LUCERO.d / 2 - pad && z < LUCERO.z + LUCERO.d / 2 + pad;

  it('draws its blacked-out glass where the server breaks it (shared clubGlass)', () => {
    const drawn = plan.glass.map(([w, h, d, x, y, z]) => [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2].map((n) => Math.round(n * 1000) / 1000));
    const shared = clubGlass().map((g) => [g.x0, g.x1, g.y0, g.y1, g.z0, g.z1].map((n) => Math.round(n * 1000) / 1000));
    expect(drawn).toEqual(shared);
  });

  it('leaves the walk-in club\'s doorway open (nothing solid across it below the door head)', () => {
    expect(LUCERO.open).toBe(true);
    const across = plan.trim.filter((p) => {
      if (p.shape !== 'box' || p.glow) return false;
      const [w, h, d] = p.size;
      const [x, y, z] = p.at;
      const inFront = Math.abs(z - LUCERO_DOOR.z) < d / 2 + 0.3 && (z - LUCERO_DOOR.z) * LUCERO_DOOR.out >= -0.01;
      return inFront && Math.abs(x - LUCERO_DOOR.x) < w / 2 + LUCERO_DOOR.halfWidth - 0.2 && y - h / 2 < LUCERO_DOOR_HEIGHT - 0.05 && y + h / 2 > 0.1;
    });
    expect(across.map((p) => p.at.join())).toEqual([]);
    // A closed club (the old block) still gets its door slab.
    const closed = clubPlan({ ...LUCERO, open: false });
    expect(closed.trim.length).toBeGreaterThan(plan.trim.length);
  });

  it('keeps everything at the club', () => {
    for (const p of plan.trim) expect(near(p.at[0], p.at[2], 4), p.at.join()).toBe(true);
    // The valet stand's sign is out at the curb.
    for (const q of plan.signs) expect(near(q.at[0], q.at[2], q.region === 'valet' ? 4 : 2), q.region).toBe(true);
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

  it('puts the canopy, the carpet and the open doorway on the front face, and the side door\'s hood on the back', () => {
    // The carpet: the one dark-red box lying on the pavement in front of the door.
    const carpet = plan.trim.filter((p) => p.shape === 'box' && p.at[1] < 0.05 && Math.abs(p.at[0] - LUCERO_DOOR.x) < 0.01 && p.size[0] > 1.5);
    expect(carpet).toHaveLength(1);
    expect((carpet[0]!.at[2] - LUCERO_DOOR.z) * LUCERO_DOOR.out).toBeGreaterThan(1);
    // The closed club draws a door slab on both faces; the walk-in only on the back.
    const back = LUCERO_DOOR.z - LUCERO_DOOR.out * LUCERO.d;
    const slab = (q: ReturnType<typeof clubPlan>, z: number) => q.trim.filter((p) => p.shape === 'box' && Math.abs(p.at[0] - LUCERO_DOOR.x) < 0.01 && Math.abs(p.size[0] - LUCERO_DOOR.halfWidth * 2) < 0.01 && Math.abs(p.at[2] - z) < 0.6 && p.at[1] < 2);
    expect(slab(plan, LUCERO_DOOR.z)).toEqual([]);
    expect(slab(plan, back).length).toBeGreaterThan(0);
  });

  it('gives the neon its glow and leaves solid parts dark', () => {
    expect(plan.trim.some((p) => (p.glow ?? 0) > 0)).toBe(true);
    expect(plan.trim.filter((p) => p.metal).every((p) => !p.glow)).toBe(true);
  });
});
