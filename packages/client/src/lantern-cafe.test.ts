import { describe, expect, it } from 'vitest';
import { CAFE_EAST, CAFE_PLANTERS, CAFE_WEST } from '@game/shared';
import { cafePlanting } from './lantern-cafe';

describe('Caffè Lanterna planting', () => {
  const { models, hedges, roses } = cafePlanting();
  const inTrough = (x: number, z: number) => CAFE_PLANTERS.some((pl) => Math.abs(x - pl.x) < pl.w / 2 && Math.abs(z - pl.z) < pl.d / 2);

  it('plants every trough with a hedge, roses and flowering shrubs that stay inside it', () => {
    expect(hedges).toHaveLength(CAFE_PLANTERS.length);
    for (const h of hedges) expect(inTrough(h.x, h.z)).toBe(true);
    for (const r of roses) expect(inTrough(r.x, r.z), `${r.x},${r.z}`).toBe(true);
    const hibiscus = models.find(([id]) => id === 'props/park/hibiscus')![1];
    for (const p of hibiscus) expect(inTrough(p.x, p.z), `${p.x},${p.z}`).toBe(true);
    for (const pl of CAFE_PLANTERS) expect(hibiscus.some((p) => Math.abs(p.x - pl.x) < pl.w / 2)).toBe(true);
  });

  it('stands everything on soil, not the ground (no plant sunk into a planter or floating)', () => {
    for (const [, places] of models) for (const p of places) expect(p.y ?? 0).toBeGreaterThan(0.5);
    const ixora = models.find(([id]) => id === 'props/park/ixora')![1];
    // The end-window boxes sit just outside the end walls.
    expect(ixora.some((p) => p.x < CAFE_WEST && p.x > CAFE_WEST - 0.6)).toBe(true);
    expect(ixora.some((p) => p.x > CAFE_EAST && p.x < CAFE_EAST + 0.6)).toBe(true);
  });

  it('reuses Lantern Park models only (no new downloads)', () => {
    for (const [id] of models) expect(id.startsWith('props/park/')).toBe(true);
  });
});
