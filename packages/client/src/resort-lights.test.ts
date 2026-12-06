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
    for (const id of ['casino-fan-hall', 'casino-supper']) {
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

describe('resort wings', () => {
  it('touch the tower on its north and south sides and are drawn as gold glass boxes', async () => {
    const { RESORT_BUILDINGS } = await import('@game/shared');
    const { wingsGeometry } = await import('./resort-tower');
    const tower = RESORT_BUILDINGS.find((b) => b.id === 'casino')!;
    const fan = RESORT_BUILDINGS.find((b) => b.id === 'casino-fan-hall')!;
    const supper = RESORT_BUILDINGS.find((b) => b.id === 'casino-supper')!;
    expect(fan.z + fan.d / 2).toBeGreaterThanOrEqual(tower.z - tower.d / 2 - 0.01);
    expect(supper.z - supper.d / 2).toBeLessThanOrEqual(tower.z + tower.d / 2 + 0.01);
    const g = wingsGeometry();
    // Per wing: four walls and a roof, plus four rooftop HVAC units of five faces; four vertices a face.
    expect(g.position.length / 3).toBe(2 * (5 + 4 * 5) * 4);
    const verts = Array.from({ length: g.info.length / 3 }, (_, i) => ({ height: g.info[i * 3]!, stage: g.info[i * 3 + 1]! }));
    expect(Math.max(...verts.filter((v) => v.stage === 0).map((v) => v.height))).toBe(fan.h);
    // The plant stands on the roof, no higher than a couple of metres.
    const plant = verts.filter((v) => v.stage === 11);
    expect(Math.min(...plant.map((v) => v.height))).toBeGreaterThanOrEqual(supper.h);
    expect(Math.max(...plant.map((v) => v.height))).toBeLessThanOrEqual(fan.h + 2);
  });
});

describe('resort tower shading', () => {
  it('rounds the interpolated stage before testing for a roof (a bare >= 10 shaded roof pixels as glass)', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('./resort-tower.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const stage = info\.y\.add\(0\.5\)\.floor\(\)/);
    expect(src).not.toMatch(/info\.y\.greaterThanEqual/);
  });
});

describe('resort tower rooms at night', () => {
  it('shades each lit room with a ceiling glow, curtains and varied brightness, not one flat tone', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('./resort-tower.ts', import.meta.url), 'utf8');
    for (const part of ['const ceiling', 'const curtain', 'const brightness', 'const tv']) expect(src).toContain(part);
  });
});
