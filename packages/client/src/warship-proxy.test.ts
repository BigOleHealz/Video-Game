import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { destroyerSilhouette } from './warship-proxy';

describe('destroyer silhouette', () => {
  const g = destroyerSilhouette();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;

  it('is a few hundred triangles', () => {
    expect(pos.count / 3).toBeGreaterThan(80);
    expect(pos.count / 3).toBeLessThan(400);
  });

  it('spans her length and beam, from the waterline up to her masthead', () => {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.min.y).toBe(0);
    expect(b.max.y).toBeCloseTo(41.5, 1);
    expect(b.max.z - b.min.z).toBeCloseTo(152, 0);
    expect(b.max.x - b.min.x).toBeGreaterThan(19);
    expect(b.max.x - b.min.x).toBeLessThan(21);
  });

  it('winds every face outward (seen from outside, never inside out)', () => {
    // Each face's normal points away from her centreline at its height: test the hull's side faces.
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    let sides = 0;
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      const mid = a.clone().add(b).add(c).divideScalar(3);
      if (Math.abs(n.x) > 0.7 && Math.abs(mid.x) > 5) {
        expect(Math.sign(n.x)).toBe(Math.sign(mid.x));
        sides++;
      }
      if (n.y > 0.9) expect(mid.y).toBeGreaterThan(0);
    }
    expect(sides).toBeGreaterThan(10);
  });
});
