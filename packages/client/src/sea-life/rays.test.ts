import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, RayKind, WATER_LEVEL } from '@game/shared';
import { rayGeometry, rayQuality, SeaRays } from './rays';

const kinds = Object.values(RayKind);

describe('sea rays (client)', () => {
  it('builds each body small, one unit across the wings, within the vertex-buffer limit', () => {
    for (const k of kinds) {
      const g = rayGeometry(k);
      // position, normal and ray, plus three matrix rows and the pose on the instanced geometry: 7 of WebGPU's 8.
      expect(Object.keys(g.attributes).length + 4).toBeLessThanOrEqual(8);
      expect(g.index!.count / 3).toBeLessThan(3500);
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.max.x - box.min.x).toBeCloseTo(1, 1);
      expect(box.max.y - box.min.y).toBeLessThan(0.2);
    }
  });

  it('draws the top of each disc facing up and the belly facing down', () => {
    for (const k of kinds) {
      const g = rayGeometry(k);
      const n = g.getAttribute('normal');
      const ray = g.getAttribute('ray');
      let right = 0;
      let all = 0;
      for (let i = 0; i < n.count; i++) {
        if (ray.getZ(i) !== 0 || Math.abs(ray.getX(i)) > 0.6 || ray.getY(i) < 0.2 || ray.getY(i) > 0.8) continue;
        all++;
        if ((ray.getW(i) > 0.5 ? 1 : -1) * n.getY(i) > 0) right++;
      }
      expect(right / all).toBeGreaterThan(0.97);
    }
  });

  it('draws nothing above water far from the rays, and some once a diver is among them', () => {
    const rays = new SeaRays(CITY_WITH_BASE.lands, rayQuality('medium', true));
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 5, 0);
    rays.update(10, cam);
    expect(rays.group.visible).toBe(false);
    const m = rays.poseOf(RayKind.Manta, 0)!;
    cam.position.set(m.x + 6, Math.min(WATER_LEVEL - 1, m.y + 1), m.z);
    rays.update(10, cam);
    expect(rays.group.visible).toBe(true);
    expect(rays.drawn).toBeGreaterThan(0);
    rays.dispose();
  });

  it('keeps fewer stingrays on Low', () => {
    const low = new SeaRays(CITY_WITH_BASE.lands, rayQuality('low', false));
    const high = new SeaRays(CITY_WITH_BASE.lands, rayQuality('high', true));
    expect(low.rays.length).toBeLessThan(high.rays.length);
    expect(low.rays.filter((r) => r.kind === RayKind.Manta).length).toBe(3);
  });
});
