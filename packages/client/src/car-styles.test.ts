import { describe, expect, it } from 'vitest';
import { STYLES, styleIndexFor } from './car-styles';

describe('car styles', () => {
  it('draws the layout\'s own car and every police cruiser as the Cheetah', () => {
    expect(STYLES[styleIndexFor(1)]!.id).toBe('cheetah');
    for (let id = 2; id < 200; id++) expect(styleIndexFor(id, true)).toBe(0);
  });

  it('keeps a car in one style, whatever the call order', () => {
    const forward = Array.from({ length: 300 }, (_, i) => styleIndexFor(i + 2));
    const backward = Array.from({ length: 300 }, (_, i) => styleIndexFor(301 - i)).reverse();
    expect(backward).toEqual(forward);
  });

  it('spreads traffic over every style roughly by share, and neighbouring ids differ', () => {
    const counts = STYLES.map(() => 0);
    const n = 6000;
    for (let id = 2; id < n + 2; id++) counts[styleIndexFor(id)]!++;
    const total = STYLES.reduce((s, st) => s + st.share, 0);
    STYLES.forEach((style, i) => {
      const expected = (n * style.share) / total;
      expect(counts[i]!, style.id).toBeGreaterThan(expected * 0.8);
      expect(counts[i]!, style.id).toBeLessThan(expected * 1.2);
    });
    let runs = 0;
    for (let id = 2; id < 500; id++) if (styleIndexFor(id) === styleIndexFor(id + 1)) runs++;
    expect(runs).toBeLessThan(250);
  });

  it('seats every driver on the left, inside the cabin and ahead of the rear axle', () => {
    for (const style of STYLES) {
      expect(style.seat.x, style.id).toBeLessThan(0);
      expect(style.seat.y, style.id).toBeGreaterThan(0.15);
      expect(style.seat.y, style.id).toBeLessThan(0.8);
      expect(Math.abs(style.seat.z), style.id).toBeLessThan(0.6);
    }
  });

  it('keeps to the first `count` styles when a tier carries fewer', () => {
    for (let id = 2; id < 400; id++) {
      expect(styleIndexFor(id, false, 3)).toBeLessThan(3);
      expect(styleIndexFor(id, false, 1)).toBe(0);
    }
    const seen = new Set<number>();
    for (let id = 2; id < 400; id++) seen.add(styleIndexFor(id, false, 3));
    expect(seen.size).toBe(3);
  });
});
