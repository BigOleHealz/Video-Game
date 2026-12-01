import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { GORE, Gore, goreProfile, loadGoreSetting, markAlpha, poolRadius, Ring } from './gore';

describe('gore settings', () => {
  it('scales by tier and cuts down for reduced, none for off', () => {
    expect(GORE.low.decals).toBeLessThan(GORE.medium.decals);
    expect(GORE.medium.decals).toBeLessThan(GORE.high.decals);
    expect(GORE.low.wallDecals).toBe(false);
    expect(goreProfile('high', 'off')).toBeNull();
    const reduced = goreProfile('high', 'reduced')!;
    expect(reduced.decals).toBeLessThan(GORE.high.decals);
    expect(reduced.wallDecals).toBe(false);
    expect(reduced.fade).toBeLessThanOrEqual(15);
  });

  it('reads ?gore= and defaults to full', () => {
    expect(loadGoreSetting('?gore=off')).toBe('off');
    expect(loadGoreSetting('?gore=reduced')).toBe('reduced');
    expect(loadGoreSetting('')).toBe('full');
  });
});

describe('marks', () => {
  it('fade out over the last quarter of their life', () => {
    expect(markAlpha(0, 20)).toBe(1);
    expect(markAlpha(15, 20)).toBe(1);
    expect(markAlpha(17.5, 20)).toBeCloseTo(0.5, 6);
    expect(markAlpha(20, 20)).toBe(0);
  });

  it('pools spread fast, then settle at their size', () => {
    expect(poolRadius(0)).toBeLessThan(0.1);
    expect(poolRadius(3)).toBeGreaterThan(poolRadius(1));
    expect(poolRadius(60)).toBeCloseTo(0.98, 2);
  });

  it('recycles the oldest slot once full', () => {
    const r = new Ring(3);
    expect([r.take(), r.take(), r.take(), r.take()]).toEqual([0, 1, 2, 0]);
    expect(r.count).toBe(3);
  });
});

describe('Gore', () => {
  // A wall 1 m along +x from the origin, and flat ground at y = 0.
  const cast = (ox: number, oy: number, _oz: number, dx: number, dy: number, _dz: number, max: number): number | null => {
    if (dy < 0) return oy <= max ? oy : null;
    if (dx > 0 && 1 - ox > 0 && 1 - ox <= max) return (1 - ox) / dx;
    return null;
  };

  it('marks the ground past a hit and the wall behind it, within the tier cap', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], 0, false);
    gore.update(0.016, []);
    expect(gore.marks).toEqual({ splats: 2, pools: 0 });
    for (let i = 0; i < 200; i++) gore.hit([0, 1.3, 0], [1, 0, 0], 0, i % 2 === 0);
    gore.update(0.016, []);
    expect(gore.marks.splats).toBe(GORE.medium.decals);
    gore.dispose();
  });

  it('blood on the ground sits over the road paint (crosswalks, lines); blood on a wall stays on the wall', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], 0, false);
    gore.update(0.016, []);
    const layer = gore.group.children.find((c) => (c as THREE.InstancedMesh).count === 2) as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const ys: number[] = [];
    const xs: number[] = [];
    for (let i = 0; i < layer.count; i++) {
      layer.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      ys.push(p.y);
      xs.push(p.x);
    }
    // The ground splat: above the 3 cm paint. The wall splat: just off the wall (x = 1), not pushed up or out.
    expect(Math.min(...ys)).toBeGreaterThan(0.03);
    expect(Math.max(...xs)).toBeGreaterThan(0.97);
    expect(Math.max(...xs)).toBeLessThan(1);
    gore.dispose();
  });

    it('marks discard their clear pixels, so the quad never reaches the normal buffer (dark squares past ledges)', () => {
    const gore = new Gore(GORE.medium, cast);
    for (const c of gore.group.children) expect(((c as THREE.Mesh).material as THREE.Material).alphaTest).toBeGreaterThan(0);
    gore.dispose();
  });

    it('skips wall splats on the low tier', () => {
    const gore = new Gore(GORE.low, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], 0, false);
    gore.update(0.016, []);
    expect(gore.marks.splats).toBe(1);
    gore.dispose();
  });

  it('pools under a body that lies still, one per body, and fades them after it goes', () => {
    const gore = new Gore(GORE.medium, cast);
    const body = { key: 'p7', x: 3, y: 0.15, z: 2 };
    for (let i = 0; i < 10; i++) gore.update(0.5, [body]);
    expect(gore.marks.pools).toBe(1);
    // The body gets up or is cleared: the pool stays a while, then is gone.
    gore.update(GORE.medium.fade - 1, []);
    expect(gore.marks.pools).toBe(1);
    gore.update(2, []);
    gore.update(0.016, []);
    expect(gore.marks.pools).toBe(0);
    gore.dispose();
  });
});
