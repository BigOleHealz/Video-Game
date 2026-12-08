import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { rayCapsule } from './whales';

describe('rayCapsule (shots hitting whales)', () => {
  const a = new THREE.Vector3(-5, 0, 0);
  const b = new THREE.Vector3(5, 0, 0);
  it('hits the body where the ray enters it', () => {
    const t = rayCapsule(new THREE.Vector3(0, 0, -10), new THREE.Vector3(0, 0, 1), a, b, 1);
    expect(t).toBeCloseTo(9, 5);
  });
  it('misses past the radius and behind the shooter', () => {
    expect(rayCapsule(new THREE.Vector3(0, 2, -10), new THREE.Vector3(0, 0, 1), a, b, 1)).toBeNull();
    expect(rayCapsule(new THREE.Vector3(0, 0, -10), new THREE.Vector3(0, 0, -1), a, b, 1)).toBeNull();
  });
  it('hits the rounded ends', () => {
    const t = rayCapsule(new THREE.Vector3(20, 0, 0), new THREE.Vector3(-1, 0, 0), a, b, 1);
    expect(t).toBeCloseTo(14, 5);
  });
});
