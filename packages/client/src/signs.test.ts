import { describe, expect, it } from 'vitest';
import { MAINLAND } from '@game/shared';
import { signPoses } from './signs';

describe('signPoses', () => {
  const poses = signPoses(MAINLAND);

  it('signs every named building except destructible ones and Club Lucero (which has its own neon)', () => {
    const named = MAINLAND.buildings.filter((b) => b.name && !b.destructible && b.kind !== 'club').map((b) => b.id);
    expect(new Set(poses.map((p) => p.id))).toEqual(new Set(named));
    expect(poses.some((p) => p.id === 'cafe')).toBe(false);
  });

  it('puts a blade on the Deco hotel and roof letters on the glass tower', () => {
    const hotel = poses.filter((p) => p.id === 'hero-maravela');
    expect(hotel.map((p) => p.kind)).toEqual(['blade']);
    expect(hotel[0]!.text).toBe('Maravela');
    const tower = poses.filter((p) => p.id === 'hero-810');
    expect(tower.length).toBeGreaterThan(0);
    const b = MAINLAND.buildings.find((x) => x.id === 'hero-810')!;
    for (const p of tower) {
      expect(p.kind).toBe('face');
      expect(p.y - p.h / 2).toBeGreaterThan(b.h);
    }
  });

  it('keeps each sign on its building: low signs on the facade, inside the footprint plus a little', () => {
    for (const p of poses) {
      const b = MAINLAND.buildings.find((x) => x.id === p.id)!;
      expect(Math.abs(p.x - b.x)).toBeLessThan(b.w / 2 + 1);
      expect(Math.abs(p.z - b.z)).toBeLessThan(b.d / 2 + 1);
      expect(p.y + p.h / 2).toBeLessThan(b.h + 4);
      expect(p.w).toBeGreaterThan(0);
      if (b.h <= 20) expect(p.y + p.h / 2).toBeLessThan(b.h);
    }
  });
});
