import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { brokenBlock } from './destruction-view';

describe('debris', () => {
  it('is a lump of broken masonry, not a box: corners knocked in, faceted, textured, inside its metre', () => {
    const g = brokenBlock();
    const pos = g.getAttribute('position');
    expect(g.getAttribute('uv')).toBeDefined();
    expect(g.getAttribute('normal')).toBeDefined();
    // Two by two quads a face: 48 triangles, still cheap at 600 pieces.
    expect(pos.count).toBe(48 * 3);
    let corner = 0;
    const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
    for (let i = 0; i < pos.count; i++) corner = Math.max(corner, Math.abs(pos.getX(i)) + Math.abs(pos.getY(i)) + Math.abs(pos.getZ(i)));
    // A cube's corner sits at 1.5 on this measure; knocked off, no vertex gets near it.
    expect(corner).toBeLessThan(1.3);
    expect(box.max.x).toBeLessThan(0.56);
    expect(box.min.y).toBeGreaterThan(-0.56);
    // Closed: every edge is shared by exactly two triangles (no cracks between the faces' copies of a vertex).
    const edges = new Map<string, number>();
    const key = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(4)).join(',');
    for (let t = 0; t < pos.count; t += 3) {
      for (const [a, b] of [[t, t + 1], [t + 1, t + 2], [t + 2, t]] as const) {
        const e = [key(a), key(b)].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    g.dispose();
  });
});
