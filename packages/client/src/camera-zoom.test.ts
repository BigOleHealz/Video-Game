import { describe, expect, it } from 'vitest';
import { CameraZoom, wheelFactor, ZOOM_RANGES, zoomedDistance } from './camera-zoom';

const memory = (): { data: Record<string, string>; getItem(k: string): string | null; setItem(k: string, v: string): void } => {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('camera zoom', () => {
  it('starts at each mode\'s default distance', () => {
    const z = new CameraZoom(memory());
    expect(z.distance('foot', 0.016)).toBeCloseTo(ZOOM_RANGES.foot.base);
    expect(z.distance('jet', 0.016)).toBeCloseTo(ZOOM_RANGES.jet.base);
  });

  it('sits nearer a small airboat than a cruiser, so she reads on screen (#1074)', () => {
    expect(ZOOM_RANGES.airboat.base).toBeLessThan(ZOOM_RANGES.boat.base * 0.7);
    expect(new CameraZoom(memory()).distance('airboat', 0.016)).toBeCloseTo(ZOOM_RANGES.airboat.base);
    // Level behind her at its nearest, the boats' 3 m orbit lift keeps the view over her 2.3 m fan cage.
    expect(ZOOM_RANGES.airboat.min).toBeGreaterThanOrEqual(6);
  });

  it('never goes nearer or further than the mode allows', () => {
    const z = new CameraZoom(memory());
    z.zoom('car', 100);
    for (let i = 0; i < 100; i++) z.distance('car', 0.05);
    expect(z.distance('car', 0.05)).toBeCloseTo(ZOOM_RANGES.car.max);
    z.zoom('car', 1e-6);
    for (let i = 0; i < 100; i++) z.distance('car', 0.05);
    expect(z.distance('car', 0.05)).toBeCloseTo(ZOOM_RANGES.car.min);
    expect(zoomedDistance('foot', 50)).toBe(ZOOM_RANGES.foot.max);
  });

  it('eases toward the chosen distance instead of jumping', () => {
    const z = new CameraZoom(memory());
    z.distance('foot', 0.016);
    z.zoom('foot', 2);
    const first = z.distance('foot', 0.016);
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(10);
    for (let i = 0; i < 100; i++) z.distance('foot', 0.016);
    expect(z.distance('foot', 0.016)).toBeCloseTo(10, 2);
  });

  it('remembers each mode separately, and across visits', () => {
    const store = memory();
    const z = new CameraZoom(store);
    z.zoom('foot', 1.5);
    z.distance('foot', 0.016);
    z.distance('boat', 0.016);
    expect(z.factorOf('boat')).toBe(1);
    const again = new CameraZoom(store);
    expect(again.distance('foot', 0)).toBeCloseTo(7.5);
    expect(again.distance('boat', 0)).toBeCloseTo(ZOOM_RANGES.boat.base);
  });

  it('survives unreadable or missing storage', () => {
    const broken = { getItem: () => '{nope', setItem: () => { throw new Error('full'); } };
    const z = new CameraZoom(broken);
    z.zoom('foot', 1.2);
    expect(() => z.distance('foot', 0.016)).not.toThrow();
    expect(() => new CameraZoom(null)).not.toThrow();
  });

  it('turns scrolling down into pulling back, and a pinch into a stronger move', () => {
    expect(wheelFactor(100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(-100, 0, false)).toBeLessThan(1);
    expect(wheelFactor(5, 0, true)).toBeGreaterThan(wheelFactor(5, 0, false));
    expect(wheelFactor(3, 1, false)).toBeCloseTo(wheelFactor(48, 0, false));
  });
});
