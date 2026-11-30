import { describe, expect, it } from 'vitest';
import { RESORT_BUILDINGS } from '@game/shared';
import { CROWN_TOP } from './resort-tower';
import { resortLamps } from './resort-lights';

describe('resort lights', () => {
  const lamps = resortLamps();

  it('crowns the tower with a tulip of eight leaning fins and a beacon above them', () => {
    const fins = lamps.filter((l) => l.rz);
    expect(fins).toHaveLength(8);
    for (const f of fins) expect(f.y - f.h / 2).toBeGreaterThanOrEqual(CROWN_TOP);
    const beacon = lamps.find((l) => (l.rate ?? 0) > 1.5)!;
    expect(beacon.y).toBeGreaterThan(CROWN_TOP);
  });

  it('outlines every wing, and keeps the whole show a few dozen boxes (one draw call)', () => {
    for (const id of ['casino-fan-hall', 'casino-supper', 'casino-arcade']) {
      const b = RESORT_BUILDINGS.find((x) => x.id === id)!;
      expect(lamps.some((l) => Math.abs(l.y - (b.h + 0.15)) < 1e-6 && Math.abs(l.x - b.x) < b.w), id).toBe(true);
    }
    expect(lamps.length).toBeLessThan(80);
  });
});

describe('casino front door', () => {
  it('is drawn on the tower face, within reach of the enter trigger', async () => {
    const { casinoDoorLamps } = await import('./resort-lights');
    const { CASINO_DOOR, RESORT_TOWER } = await import('@game/shared');
    const lamps = casinoDoorLamps();
    expect(lamps.length).toBeGreaterThan(3);
    for (const l of lamps) {
      expect(Math.abs(l.z - CASINO_DOOR.z)).toBeLessThan(5);
      expect(l.x).toBeGreaterThan(RESORT_TOWER.x + RESORT_TOWER.baseSize / 2);
      expect(Math.hypot(l.x - CASINO_DOOR.x, l.z - CASINO_DOOR.z)).toBeLessThan(CASINO_DOOR.radius + 4);
    }
  });
});
