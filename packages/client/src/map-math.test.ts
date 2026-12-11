import { describe, expect, it } from 'vitest';
import { MAP_SCALE_MIN, clampToRim, fitView, formatDistance, hitPoi, minimapPoint, minimapRadius, screenToWorld, worldToScreen, zoomAt, minimapShown } from './map-math';
import { POCKET_ZONE } from '@game/shared';

describe('minimap projection', () => {
  it('puts what is ahead at the top, whichever way the player faces', () => {
    for (const yaw of [0, 1, -2.2, Math.PI]) {
      const ahead = minimapPoint(-Math.sin(yaw) * 10, -Math.cos(yaw) * 10, 0, 0, yaw, 2);
      expect(ahead.x).toBeCloseTo(0, 9);
      expect(ahead.z).toBeCloseTo(-20, 9);
      const right = minimapPoint(Math.cos(yaw) * 10, -Math.sin(yaw) * 10, 0, 0, yaw, 2);
      expect(right.x).toBeCloseTo(20, 9);
      expect(right.z).toBeCloseTo(0, 9);
    }
  });

  it('keeps inner points and pulls far ones in to the rim', () => {
    expect(clampToRim({ x: 3, z: 4 }, 10)).toEqual({ pt: { x: 3, z: 4 }, clamped: false });
    const r = clampToRim({ x: 30, z: 40 }, 10);
    expect(r.clamped).toBe(true);
    expect(Math.hypot(r.pt.x, r.pt.z)).toBeCloseTo(10, 9);
  });

  it('shows a wider area to a driver, more so at speed', () => {
    expect(minimapRadius(0, false)).toBeLessThan(minimapRadius(0, true));
    expect(minimapRadius(30, true)).toBeGreaterThan(minimapRadius(0, true));
    expect(minimapRadius(-30, true)).toBe(minimapRadius(30, true));
  });
});

describe('full map view', () => {
  const v = { cx: 10, cz: -20, scale: 2 };
  it('maps world and screen both ways', () => {
    const s = worldToScreen(v, 800, 400, 15, -10);
    expect(s).toEqual({ x: 410, z: 220 });
    expect(screenToWorld(v, 800, 400, s.x, s.z)).toEqual({ x: 15, z: -10 });
  });

  it('zooms about the finger, within limits', () => {
    const z = zoomAt(v, 800, 400, 600, 100, 1.5);
    expect(z.scale).toBe(3);
    const before = screenToWorld(v, 800, 400, 600, 100);
    const after = screenToWorld(z, 800, 400, 600, 100);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.z).toBeCloseTo(before.z, 9);
    expect(zoomAt(v, 800, 400, 0, 0, 100).scale).toBe(6);
    expect(zoomAt(v, 800, 400, 0, 0, 0.001).scale).toBe(MAP_SCALE_MIN);
  });

  it('fits a tall world into a wide screen', () => {
    const f = fitView({ west: -100, east: 100, north: -500, south: 100 }, 800, 400, 20);
    expect(f.cx).toBe(0);
    expect(f.cz).toBe(-200);
    expect(f.scale).toBeCloseTo(360 / 600, 9);
  });

  it('picks the nearest icon under a tap and none out of reach', () => {
    const pois = [{ x: 10, z: -20 }, { x: 11, z: -20 }];
    expect(hitPoi(pois, v, 800, 400, 402, 200, 20)).toBe(pois[1]);
    expect(hitPoi(pois, v, 800, 400, 100, 100, 20)).toBeNull();
  });
});

describe('distances', () => {
  it('rounds metres to five and switches to km', () => {
    expect(formatDistance(3)).toBe('5 m');
    expect(formatDistance(412)).toBe('410 m');
    expect(formatDistance(1340)).toBe('1.3 km');
  });
});

describe('minimapShown (#901)', () => {
  it('shows over open sea past the layout (west of the base, the Arches) and hides only in the pocket rooms', () => {
    expect(minimapShown(-287, -100, POCKET_ZONE)).toBe(true);
    expect(minimapShown(-356, -408, POCKET_ZONE)).toBe(true);
    expect(minimapShown(0, 600, POCKET_ZONE)).toBe(true);
    expect(minimapShown(0, 160, POCKET_ZONE)).toBe(false);
    expect(minimapShown(Number.NaN, 0, POCKET_ZONE)).toBe(false);
  });
});
