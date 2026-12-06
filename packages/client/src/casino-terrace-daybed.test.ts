import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DAYBED, DAYBED_PAIRS } from '@game/shared';
import { DAYBED_BACK, DAYBED_TOP, daybedHinge } from './casino-terrace';

describe('casino terrace daybeds', () => {
  it('raise the backrest toward the head end and keep it over the base', () => {
    const p = DAYBED_PAIRS[0]!;
    const head = p.z - DAYBED.hz;
    const g = daybedHinge(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, -DAYBED_BACK], 3)), p.x, head);
    const pos = g.getAttribute('position');
    // The seat-side edge sits on the base; the head end is raised well above it (it once sloped down into the floor).
    expect(pos.getY(0)).toBeCloseTo(DAYBED_TOP + 0.01, 3);
    expect(pos.getY(1)).toBeGreaterThan(DAYBED_TOP + 0.35);
    // Both ends stay within the daybed's length.
    for (const i of [0, 1]) {
      expect(pos.getZ(i)).toBeGreaterThanOrEqual(head);
      expect(pos.getZ(i)).toBeLessThanOrEqual(p.z + DAYBED.hz);
    }
  });
});
