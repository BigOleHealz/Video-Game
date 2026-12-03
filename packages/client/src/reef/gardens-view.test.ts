import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, GARDENS, WATER_LEVEL } from '@game/shared';
import { anemone, GardensView, gardensQuality, vaseSponge } from './gardens-view';

const lands = CITY_WITH_BASE.lands;

describe('the gardens drawn', () => {
  it('builds light anemones and vase sponges with what their materials read', () => {
    for (let v = 0; v < 3; v++) {
      const g = anemone(v);
      expect(g.index!.count / 3).toBeLessThan(2500);
      for (const a of ['sway', 'phase', 'color', 'normal']) expect(g.getAttribute(a)).toBeDefined();
      g.dispose();
    }
    for (let v = 0; v < 2; v++) {
      const g = vaseSponge(v);
      expect(g.getAttribute('inside')).toBeDefined();
      g.dispose();
    }
  });

  it('draws what grows within range, only under water near a garden, and tears down', () => {
    const view = new GardensView(lands, null, gardensQuality('low'));
    const cam = new THREE.PerspectiveCamera();
    const g = GARDENS[0]!;
    cam.position.set(g.x, WATER_LEVEL - 3, g.z);
    view.update(cam);
    expect(view.group.visible).toBe(true);
    expect(view.drawn).toBeGreaterThan(20);
    expect(view.drawn).toBeLessThan(view.count);
    cam.position.set(g.x, WATER_LEVEL + 5, g.z);
    view.update(cam);
    expect(view.group.visible).toBe(false);
    cam.position.set(0, WATER_LEVEL - 3, 0);
    view.update(cam);
    expect(view.group.visible).toBe(false);
    view.dispose();
    expect(view.group.children).toHaveLength(0);
  });
});
