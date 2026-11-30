import { describe, expect, it } from 'vitest';
import { RESORT_BUILDINGS } from '@game/shared';
import { crownTiers } from './kit/plan';
import { resortLamps } from './resort-lights';

describe('resort lights', () => {
  const lamps = resortLamps();
  const tower = RESORT_BUILDINGS.find((b) => b.id === 'casino')!;

  it('trims the tower corner to corner, with two flared fins and a beacon above the crown', () => {
    const top = Math.max(...crownTiers(tower).map((t) => t.base + t.h));
    const fins = lamps.filter((l) => l.rx || l.rz);
    expect(fins).toHaveLength(12);
    for (const f of fins) expect(f.y - f.h / 2).toBeGreaterThanOrEqual(top);
    const beacon = lamps.find((l) => (l.rate ?? 0) > 1.5)!;
    expect(beacon.y).toBeGreaterThan(top);
    const strips = lamps.filter((l) => l.h === tower.h);
    expect(strips).toHaveLength(4);
  });

  it('outlines every wing, and keeps the whole show a few dozen boxes (one draw call)', () => {
    for (const id of ['casino-fan-hall', 'casino-supper', 'casino-arcade']) {
      const b = RESORT_BUILDINGS.find((x) => x.id === id)!;
      expect(lamps.some((l) => Math.abs(l.y - (b.h + 0.15)) < 1e-6 && Math.abs(l.x - b.x) < b.w), id).toBe(true);
    }
    expect(lamps.length).toBeLessThan(80);
  });
});
