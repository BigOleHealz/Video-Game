import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { LOUNGER } from '@game/shared';
import { lounger } from './beach-view';

const top = (gs: THREE.BufferGeometry[], pick: (x: number) => boolean): number => {
  let y = -Infinity;
  for (const g of gs) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (pick(p.getX(i))) y = Math.max(y, p.getY(i));
  }
  return y;
};

describe('beach lounger', () => {
  it('raises its backrest toward the head instead of sloping it into the sand', () => {
    const { cushion, frame } = lounger(1);
    const head = top(cushion, (x) => x < -LOUNGER.length / 2 + 0.3);
    const seat = top(cushion, (x) => x > 0);
    expect(head).toBeGreaterThan(seat + 0.3);
    // Nothing digs below the sand.
    for (const g of [...cushion, ...frame]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});
