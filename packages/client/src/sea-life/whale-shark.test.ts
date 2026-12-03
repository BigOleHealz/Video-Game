import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { WATER_LEVEL, whaleSharkPose } from '@game/shared';
import { WhaleSharkView, whaleSharkGeometry, whaleSharkRange } from './whale-shark';

describe('whale shark (client)', () => {
  it('builds one body a unit long within the vertex-buffer limit', () => {
    const g = whaleSharkGeometry();
    // position, normal and shark, plus three matrix rows and the pose: 7 of WebGPU's 8.
    expect(Object.keys(g.attributes).length + 4).toBeLessThanOrEqual(8);
    expect(g.index!.count / 3).toBeLessThan(4000);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeGreaterThan(0.95);
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeLessThan(1.1);
  });

  it('draws only for a diver near it', () => {
    const view = new WhaleSharkView(whaleSharkRange('medium'));
    const cam = new THREE.PerspectiveCamera();
    const p = whaleSharkPose(30);
    cam.position.set(p.x + 20, p.y + 30, p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(0);
    cam.position.set(p.x + 20, Math.min(WATER_LEVEL - 1, p.y), p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(1);
    cam.position.set(p.x + 300, p.y, p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(0);
    view.dispose();
  });
});
