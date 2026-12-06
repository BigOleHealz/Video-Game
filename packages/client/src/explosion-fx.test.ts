import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { fireRamp, steelSparkColour } from './explosion-fx';
import { loopOffset, rocketClosing } from './audio/rockets';

describe('fireball colour ramp', () => {
  it('burns from hot orange-yellow down to near-black smoke, never brightening', () => {
    let last = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const c = fireRamp(t);
      const lum = c.r + c.g + c.b;
      expect(lum).toBeLessThanOrEqual(last + 1e-9);
      last = lum;
    }
    expect(fireRamp(1).r).toBeLessThan(0.06);
  });

  it('stays saturated while it burns (pale fire washes out to beige under AgX)', () => {
    for (const t of [0, 0.12, 0.3]) {
      const c = fireRamp(t, new THREE.Color());
      expect(c.b / c.r).toBeLessThan(0.1);
      expect(c.g / c.r).toBeLessThan(0.5);
    }
  });

  it('clamps outside 0..1', () => {
    expect(fireRamp(-1).equals(fireRamp(0))).toBe(true);
    expect(fireRamp(2).equals(fireRamp(1))).toBe(true);
  });
});

describe('rocket fly-by', () => {
  const listener = { x: 0, y: 1.6, z: 0, yaw: 0 };
  it('closes on a listener it flies toward and recedes once past', () => {
    const coming = rocketClosing(listener, { id: 1, x: 0, y: 1.6, z: -50, dx: 0, dy: 0, dz: 1 }, 45);
    const going = rocketClosing(listener, { id: 1, x: 0, y: 1.6, z: 50, dx: 0, dy: 0, dz: 1 }, 45);
    expect(coming).toBeCloseTo(45, 5);
    expect(going).toBeCloseTo(-45, 5);
  });

  it('counts height: a rocket climbing away overhead recedes', () => {
    expect(rocketClosing(listener, { id: 1, x: 0, y: 30, z: 0, dx: 0, dy: 1, dz: 0 }, 45)).toBeCloseTo(-45, 5);
  });

  it('starts every rocket inside its loop, our predicted one (id -1) too', () => {
    for (const id of [-1, 0, 1, 7, 65535]) {
      const o = loopOffset(id, 2);
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThan(2);
    }
  });
});

describe('bullet sparks off steel (#782)', () => {
  it('stay pale and never ramp to the orange of an ember', () => {
    const c = new THREE.Color();
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      steelSparkColour(t, c);
      expect(c.g / c.r).toBeGreaterThan(0.85);
      expect(c.b / c.r).toBeGreaterThan(0.55);
    }
  });
});
