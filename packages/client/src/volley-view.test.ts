import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SmallFeatureCull } from './small-cull';
import { makeBall } from './volley-view';

describe('volleyball view', () => {
  it('the ball stays drawn across the court on Low (small-feature culling used to hide it past 8 m)', () => {
    const scene = new THREE.Scene();
    const ball = makeBall(new THREE.MeshBasicNodeMaterial(), false);
    ball.position.set(0, 2, -20);
    scene.add(ball);
    const camera = new THREE.PerspectiveCamera();
    // Low's cut: 1.5% of the distance.
    const cull = new SmallFeatureCull(scene, 0.015, 1);
    cull.update(camera);
    expect(ball.layers.mask).toBe(1);
    expect(cull.hidden).toBe(0);
  });
});
