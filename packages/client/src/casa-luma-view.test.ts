import { describe, expect, it } from 'vitest';
import { ESTATES, HOOP } from '@game/shared';
import { distanceToBounds, hedgesInDetail } from './casa-luma-view';

// Drawing Casa Luma's clipped boxwood from the basketball court took the Low tier from 7.7 to 1.4 fps in software
// rendering and broke the basketball e2e (#372). Seen from that far, the hedges are plain boxes.
describe('Casa Luma hedges', () => {
  const bounds = ESTATES.find((e) => e.house.id === 'casa')!.house.bounds;

  it('are plain boxes from the basketball court on every tier', () => {
    const d = distanceToBounds(bounds, HOOP.x, HOOP.z + 6);
    expect(d).toBeGreaterThan(130);
    for (const tier of ['low', 'medium', 'high'] as const) expect(hedgesInDetail(tier, d)).toBe(false);
  });

  it('are clipped boxwood in the garden and from the street outside the gate', () => {
    expect(distanceToBounds(bounds, (bounds.west + bounds.east) / 2, (bounds.north + bounds.south) / 2)).toBe(0);
    for (const tier of ['low', 'medium', 'high'] as const) {
      expect(hedgesInDetail(tier, 0)).toBe(true);
      expect(hedgesInDetail(tier, 30)).toBe(true);
    }
  });
});
