import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { GORE, Gore, goreProfile, loadGoreSetting, markAlpha, poolRadius, Ring, runPixels } from './gore';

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
  // A little fixed world of boxes: ground at y = 0 out to a ledge at x = 5, with the ground 3 m lower past it, and a
  // wall (x 1 to 1.2, 3 m tall). The cast is a ray against boxes, t 0 when it starts inside one (as surfaceRay does).
  type Box = [number, number, number, number, number, number];
  const boxes: Box[] = [
    [-50, -1, -50, 5, 0, 50],
    [5, -4, -50, 50, -3, 50],
    [1, 0, -5, 1.2, 3, 5],
  ];
  const cast = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => {
    const o = [ox, oy, oz];
    const d = [dx, dy, dz];
    let best: { t: number; nx: number; ny: number; nz: number } | null = null;
    for (const b of boxes) {
      if (o.every((v, k) => v > b[k]! && v < b[k + 3]!)) return { t: 0, nx: 0, ny: 0, nz: 0 };
      let t0 = 0;
      let t1 = max;
      let axis = -1;
      let ok = true;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]!) < 1e-9) {
          if (o[k]! < b[k]! || o[k]! > b[k + 3]!) ok = false;
          continue;
        }
        let a = (b[k]! - o[k]!) / d[k]!;
        let c = (b[k + 3]! - o[k]!) / d[k]!;
        if (a > c) [a, c] = [c, a];
        if (a > t0) {
          t0 = a;
          axis = k;
        }
        t1 = Math.min(t1, c);
      }
      if (!ok || t0 > t1 || axis < 0) continue;
      if (!best || t0 < best.t) {
        const n = [0, 0, 0];
        n[axis] = -Math.sign(d[axis]!);
        best = { t: t0, nx: n[0]!, ny: n[1]!, nz: n[2]! };
      }
    }
    return best;
  };
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  /** Each drawn mark of a layer (0 pools, 1 drops, 2 runs, 3 splats): where it is and its size. */
  const drawn = (gore: Gore, layer: number): { p: THREE.Vector3; s: THREE.Vector3 }[] => {
    const mesh = gore.group.children[layer] as THREE.InstancedMesh;
    return Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, m);
      m.decompose(at, q, sc);
      return { p: at.clone(), s: sc.clone() };
    });
  };

  it('marks the ground past a hit and the wall behind it, with a run down the wall, within the tier cap', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], false);
    gore.update(0.016, []);
    expect(gore.marks).toEqual({ splats: 2, pools: 0, drops: 0, runs: 1 });
    for (let i = 0; i < 200; i++) gore.hit([0, 1.3, i * 0.01], [1, 0, 0], i % 2 === 0);
    gore.update(0.016, []);
    expect(gore.marks.splats).toBe(GORE.medium.decals);
    gore.dispose();
  });

  it('blood on the ground sits over the road paint; blood on a wall stays on the wall and runs down to the floor, no further', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], false);
    gore.update(0.016, []);
    const splats = drawn(gore, 3);
    const ground = splats.find((s) => s.p.y < 0.5)!;
    const wall = splats.find((s) => s.p.y > 0.5)!;
    expect(ground.p.y).toBeGreaterThan(0.03);
    expect(ground.p.y).toBeLessThan(0.05);
    expect(wall.p.x).toBeGreaterThan(0.97);
    expect(wall.p.x).toBeLessThan(1);
    const [run] = drawn(gore, 2);
    expect(run!.p.x).toBeGreaterThan(0.97);
    expect(run!.p.y).toBeLessThan(1.3);
    expect(run!.p.y - run!.s.y / 2).toBeGreaterThan(0);
    gore.dispose();
  });

  it('never leaves a splat in mid-air: one let go at car-roof height falls to the ground under it', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.mark(-3, 1.1, 0, 0, 1, 0, 0.8);
    gore.mark(8, 0.2, 0, 0, 1, 0, 0.8);
    gore.update(0.016, []);
    const ys = drawn(gore, 3).map((s) => s.p.y).sort((a, b) => a - b);
    expect(ys[0]).toBeCloseTo(-3 + 0.035, 2);
    expect(ys[1]).toBeCloseTo(0.035, 2);
    gore.dispose();
  });

  it('a splat on the side of something that is not a fixed wall (a car) falls to the ground instead', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.mark(-3, 0.8, 0, -1, 0, 0, 0.6);
    gore.update(0.016, []);
    expect(gore.marks.splats).toBe(0);
    gore.update(1, []);
    expect(gore.marks.drops).toBe(1);
    expect(drawn(gore, 1)[0]!.p.y).toBeLessThan(0.05);
    gore.dispose();
  });

  it('shrinks blood at a ledge so it never hangs out over the drop', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.mark(4.8, 0.1, 0, 0, 1, 0, 1.2);
    gore.mark(-10, 0.1, 0, 0, 1, 0, 1.2);
    gore.update(0.016, []);
    const sizes = drawn(gore, 3).sort((a, b) => b.p.x - a.p.x).map((s) => s.s.x);
    // Its blood reaches at most ~46% of its quad out: inside the 0.2 m to the edge.
    expect(sizes[0]! * 0.46).toBeLessThanOrEqual(0.21);
    expect(sizes[1]).toBeCloseTo(1.2, 5);
    gore.dispose();
  });

  it('drops fall: the mark appears on the ground once the drop gets there', () => {
    const gore = new Gore(GORE.medium, cast);
    expect(gore.drop(-2, 1.2, 0)).toBeCloseTo(0, 5);
    gore.update(0.2, []);
    expect(gore.marks.drops).toBe(0);
    gore.update(0.4, []);
    expect(gore.marks.drops).toBe(1);
    gore.dispose();
  });

  it('marks discard their clear pixels, so the quad never reaches the normal buffer (dark squares past ledges)', () => {
    const gore = new Gore(GORE.medium, cast);
    for (const c of gore.group.children) expect(((c as THREE.Mesh).material as THREE.Material).alphaTest).toBeGreaterThan(0);
    gore.dispose();
  });

  it('skips wall splats on the low tier', () => {
    const gore = new Gore(GORE.low, cast);
    gore.hit([0, 1.3, 0], [1, 0, 0], false);
    gore.update(0.016, []);
    expect(gore.marks.splats).toBe(1);
    gore.dispose();
  });

  it('pools under a body that lies still, one per body, and fades them after it goes', () => {
    const gore = new Gore(GORE.medium, cast);
    const body = { key: 'p7', x: -3, y: 0.15, z: 2 };
    for (let i = 0; i < 10; i++) gore.update(0.5, [body]);
    expect(gore.marks.pools).toBe(1);
    expect(drawn(gore, 0)[0]!.p.y).toBeLessThan(0.06);
    // The body gets up or is cleared: the pool stays a while, then is gone.
    gore.update(GORE.medium.fade - 1, []);
    expect(gore.marks.pools).toBe(1);
    gore.update(2, []);
    gore.update(0.016, []);
    expect(gore.marks.pools).toBe(0);
    gore.dispose();
  });

  it('a pool under a body by a ledge stops spreading at the edge', () => {
    const gore = new Gore(GORE.medium, cast);
    for (let i = 0; i < 60; i++) gore.update(1, [{ key: 'p1', x: 4.5, y: 0.15, z: 0 }]);
    expect(drawn(gore, 0)[0]!.s.x * 0.42).toBeLessThanOrEqual(0.51);
    gore.dispose();
  });

  it('no pool from a body lying across a car roof until it is down on the ground', () => {
    const gore = new Gore(GORE.medium, cast);
    gore.update(1, [{ key: 'p2', x: -3, y: 1.2, z: 0 }]);
    expect(gore.marks.pools).toBe(0);
    gore.update(1, [{ key: 'p2', x: -3, y: 0.15, z: 0 }]);
    expect(gore.marks.pools).toBe(1);
    gore.dispose();
  });
});

describe('wall runs', () => {
  it('hang from the top edge: blood at the top rows, clear at the bottom corners', () => {
    const px = runPixels(5);
    const alpha = (i: number, j: number): number => px[(j * 64 + i) * 4 + 3]!;
    let top = 0;
    for (let i = 0; i < 64; i++) top += alpha(i, 125) > 0 ? 1 : 0;
    expect(top).toBeGreaterThan(20);
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(63, 0)).toBe(0);
  });
});
