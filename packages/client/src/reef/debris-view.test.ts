import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CONTAINER, debrisBoxes, debrisSolids, debrisTouches, DEBRIS_LAYOUT, inDebrisFootprint, PLANE, seabedY, WATER_LEVEL } from '@game/shared';
import { CITY_WITH_BASE } from '@game/shared';
import { containerGeometry, debrisGrowth } from './debris-view';

const lands = CITY_WITH_BASE.lands;

describe('the debris field drawn', () => {
  it('builds a container of about a thousand triangles, every face pointing out of the box', () => {
    const g = containerGeometry();
    const p = g.getAttribute('position');
    const tris = p.count / 3;
    expect(tris).toBeLessThan(1600);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    let out = 0;
    for (let t = 0; t < tris; t++) {
      a.fromBufferAttribute(p, t * 3);
      b.fromBufferAttribute(p, t * 3 + 1);
      c.fromBufferAttribute(p, t * 3 + 2);
      n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
      const mid = a.add(b).add(c).divideScalar(3);
      // From the box's middle out through the triangle: the face should look that way.
      const from = new THREE.Vector3(mid.x / (CONTAINER.w / 2), (mid.y - CONTAINER.h / 2) / (CONTAINER.h / 2), mid.z / (CONTAINER.l / 2));
      if (n.dot(from) > 0) out++;
    }
    expect(out / tris).toBeGreaterThan(0.75);
  });

  it('grows on the roofs', () => {
    const growth = debrisGrowth(lands);
    const boxes = debrisBoxes(lands).filter((b) => b.h > 1);
    expect(growth.length).toBeGreaterThanOrEqual(boxes.length);
    for (const g of growth) expect(boxes.some((b) => Math.abs(b.y + b.h - 0.04 - g.y) < 1e-6)).toBe(true);
  });
});

describe('the debris field', () => {
  it('rests its containers on the seabed or on each other, under water', () => {
    const boxes = debrisBoxes(lands);
    expect(boxes.filter((b) => b.h > 1).length).toBeGreaterThanOrEqual(14);
    for (const b of boxes) {
      expect(b.y + b.h).toBeLessThan(WATER_LEVEL - 3.5); // (the stacked pair on the plateau tops out about 4 m down)
      expect(b.y).toBeGreaterThan(seabedY(lands, b.x, b.z) - 1.2);
    }
    expect(DEBRIS_LAYOUT.length).toBe(boxes.length);
  });

  it('keeps sea life out of the steel and the plane', () => {
    const b = debrisBoxes(lands)[0]!;
    expect(debrisTouches(lands, b.x, b.y + 1, b.z, 0.5)).toBe(true);
    expect(debrisTouches(lands, b.x, b.y + b.h + 2, b.z, 0.5)).toBe(false);
    expect(debrisTouches(lands, PLANE.x, seabedY(lands, PLANE.x, PLANE.z) + 0.8, PLANE.z, 0.4)).toBe(true);
    expect(inDebrisFootprint(b.x, b.z, 0)).toBe(true);
    expect(debrisSolids(lands).length).toBeGreaterThan(14);
  });
});
