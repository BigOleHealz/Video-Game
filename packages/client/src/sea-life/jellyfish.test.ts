import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, JellyKind, WATER_LEVEL } from '@game/shared';
import { jellyGeometry, jellyQuality, SeaJellies } from './jellyfish';

describe('jellyfish (client)', () => {
  it('builds each species small, one unit across the bell, within the vertex-buffer limit, with normals (see-through meshes need them)', () => {
    for (const k of Object.values(JellyKind)) {
      const g = jellyGeometry(k);
      // position, normal and jel, plus three matrix rows and the pose: 7 of WebGPU's 8.
      expect(Object.keys(g.attributes).length + 4).toBeLessThanOrEqual(8);
      expect(g.hasAttribute('normal')).toBe(true);
      expect(g.index!.count / 3).toBeLessThan(3500);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(1, 1);
      expect(g.boundingBox!.max.y).toBeLessThan(0.4);
    }
  });

  it('draws nothing above water far away, and some once a diver is in a bloom', () => {
    const jellies = new SeaJellies(CITY_WITH_BASE.lands, jellyQuality('medium', true));
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 5, 0);
    jellies.update(10, cam);
    expect(jellies.group.visible).toBe(false);
    const j = jellies.poseOf(JellyKind.Moon, 0)!;
    cam.position.set(j.x + 3, Math.min(WATER_LEVEL - 1, j.y), j.z);
    jellies.update(10, cam);
    expect(jellies.drawn).toBeGreaterThan(3);
    jellies.dispose();
  });

  it('keeps half on Low', () => {
    const low = new SeaJellies(CITY_WITH_BASE.lands, jellyQuality('low', false));
    const high = new SeaJellies(CITY_WITH_BASE.lands, jellyQuality('high', true));
    expect(low.jellies.length).toBeLessThan(high.jellies.length * 0.6);
  });
});
