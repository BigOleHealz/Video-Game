import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { HOLDS, solveElbow } from './weapons';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('solveElbow', () => {
  it('keeps both bone lengths and lands the hand on a reachable target', () => {
    const shoulder = v(0.2, 1.4, 0);
    const target = v(0.1, 1.3, -0.4);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(1, -1, 0.3));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(elbow.distanceTo(target)).toBeCloseTo(0.26, 5);
    expect(reach.distanceTo(target)).toBeCloseTo(0, 5);
  });

  it('bends the elbow toward the pole', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -0.35);
    const down = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0)).elbow;
    const out = solveElbow(shoulder, target, 0.28, 0.26, v(1, 0, 0)).elbow;
    expect(down.y).toBeLessThan(1.4);
    expect(Math.abs(down.x)).toBeLessThan(1e-6);
    expect(out.x).toBeGreaterThan(0);
  });

  it('straightens the arm toward a target out of reach instead of stretching it', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -2);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(reach.distanceTo(shoulder)).toBeCloseTo(0.54, 3);
    expect(reach.z).toBeLessThan(0);
  });

  it('copes with the pole lying along the arm', () => {
    const { elbow } = solveElbow(v(0, 0, 0), v(0, 0, -0.4), 0.28, 0.26, v(0, 0, -1));
    expect(Number.isFinite(elbow.x + elbow.y + elbow.z)).toBe(true);
    expect(elbow.length()).toBeCloseTo(0.28, 5);
  });
});

describe('HOLDS', () => {
  it('puts every muzzle ahead of both hands', () => {
    for (const h of HOLDS) {
      expect(h.muzzle[2]).toBeLessThan(h.right[2]);
      expect(h.muzzle[2]).toBeLessThan(h.left[2]);
    }
  });
});
