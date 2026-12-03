import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { deepSeabedY, WALL_PERIMETER } from '@game/shared';
import { CHUNK, ReefWall, wallGeometry, wallQuality, wallRows } from './reef-wall';

describe('reef wall', () => {
  it('meets its neighbouring chunk edge to edge, and lies on the seabed swimmers touch (bar the ledges\' lips)', () => {
    const rows = wallRows(0.32);
    const a = wallGeometry(5 * CHUNK, 6 * CHUNK, 0.6, rows);
    const b = wallGeometry(6 * CHUNK, 7 * CHUNK, 0.6, rows);
    const pa = a.attributes.position as THREE.BufferAttribute;
    const pb = b.attributes.position as THREE.BufferAttribute;
    const na = a.attributes.normal as THREE.BufferAttribute;
    const nb = b.attributes.normal as THREE.BufferAttribute;
    const last = pa.count - rows.length;
    for (let r = 0; r < rows.length; r++) {
      for (const k of [0, 1, 2] as const) {
        expect(pa.getComponent(last + r, k)).toBeCloseTo(pb.getComponent(r, k), 4);
        expect(na.getComponent(last + r, k)).toBeCloseTo(nb.getComponent(r, k), 4);
      }
    }
    let off = 0;
    for (let i = 0; i < pa.count; i++) {
      const gap = pa.getY(i) - deepSeabedY(pa.getX(i), pa.getZ(i));
      if (Math.abs(gap) > 0.6) off++;
      // A lip juts half a metre over its cliff: never more than the cliff's height off the rock a swimmer meets.
      expect(Math.abs(gap)).toBeLessThan(5);
    }
    expect(off / pa.count).toBeLessThan(0.12);
    a.dispose();
    b.dispose();
  });

  it('stays within its triangle budget on every tier', () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      const q = wallQuality(tier);
      const wall = new ReefWall(null, q);
      wall.update(0, -610);
      expect(wall.nearChunks.length).toBeGreaterThan(0);
      expect(wall.triangles(), tier).toBeLessThan(tier === 'low' ? 40_000 : 110_000);
      wall.dispose();
    }
    expect(WALL_PERIMETER / CHUNK).toBeGreaterThan(100);
  });
});

describe('reef wall winding', () => {
  it('faces its triangles up and out, the way its normals point', () => {
    const g = wallGeometry(3 * CHUNK, 4 * CHUNK, 0.6, wallRows(0.32));
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const idx = g.index!;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    let agree = 0;
    const tris = idx.count / 3;
    for (let t = 0; t < tris; t++) {
      a.fromBufferAttribute(pos, idx.getX(t * 3));
      b.fromBufferAttribute(pos, idx.getX(t * 3 + 1));
      c.fromBufferAttribute(pos, idx.getX(t * 3 + 2));
      const face = b.sub(a).cross(c.sub(a));
      const n = new THREE.Vector3().fromBufferAttribute(nrm, idx.getX(t * 3));
      if (face.dot(n) > 0) agree++;
    }
    expect(agree / tris).toBeGreaterThan(0.97);
    // The flat floor at the top faces straight up.
    expect(nrm.getY(0)).toBeGreaterThan(0.95);
    g.dispose();
  });
});

describe('reef wall growth', () => {
  it('grows along the ledges all round the wall, on the seabed', async () => {
    const { wallGrowth } = await import('./reef-wall');
    const { outsideShelf } = await import('@game/shared');
    const growth = wallGrowth();
    expect(growth).toEqual(wallGrowth());
    expect(growth.length).toBeGreaterThan(1500);
    expect(growth.length).toBeLessThan(8000);
    for (const g of growth) {
      expect(Math.abs(g.y + 0.12 - deepSeabedY(g.x, g.z))).toBeLessThan(1e-6);
      const o = outsideShelf(g.x, g.z);
      expect(o).toBeGreaterThan(8);
      expect(o).toBeLessThan(46);
    }
  });
});
