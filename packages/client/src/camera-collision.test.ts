import { describe, expect, it } from 'vitest';
import { CAMERA_RADIUS, CameraCollision, NEAREST, type SphereCast } from './camera-collision';

/** A wall across x = wallX (the ball stops when its edge meets it). */
const wallAt = (wallX: number): SphereCast => (ox, _oy, _oz, dx, _dy, _dz, max, radius) => {
  if (dx <= 0) return max;
  const t = (wallX - radius - ox) / dx;
  return t < 0 ? 0 : Math.min(max, t);
};
const open: SphereCast = (_ox, _oy, _oz, _dx, _dy, _dz, max) => max;

describe('CameraCollision', () => {
  it('pulls the camera in short of a wall behind, at once', () => {
    const c = new CameraCollision();
    const out = { x: 0, y: 0, z: 0 };
    const d = c.boomPoint(wallAt(2), { x: 0, y: 1.5, z: 0 }, { x: 4, y: 1.5, z: 0 }, 1 / 60, out);
    expect(d).toBeCloseTo(2 - CAMERA_RADIUS, 6);
    expect(out.x).toBeCloseTo(2 - CAMERA_RADIUS, 6);
    // The camera's ball stays on this side of the wall.
    expect(out.x + CAMERA_RADIUS).toBeLessThanOrEqual(2 + 1e-9);
  });

  it('never comes nearer than NEAREST, even with the wall at the head', () => {
    const c = new CameraCollision();
    const out = { x: 0, y: 0, z: 0 };
    expect(c.boomPoint(wallAt(0.1), { x: 0, y: 1.5, z: 0 }, { x: 4, y: 1.5, z: 0 }, 1 / 60, out)).toBe(NEAREST);
  });

  it('eases back out once the way clears, without overshooting', () => {
    const c = new CameraCollision();
    const out = { x: 0, y: 0, z: 0 };
    const target = { x: 0, y: 1.5, z: 0 };
    const wanted = { x: 4, y: 1.5, z: 0 };
    c.boomPoint(wallAt(1), target, wanted, 1 / 60, out);
    const first = c.boomPoint(open, target, wanted, 1 / 60, out);
    expect(first).toBeGreaterThan(1 - CAMERA_RADIUS);
    expect(first).toBeLessThan(1.2);
    let d = first;
    let last = first;
    for (let i = 0; i < 120; i++) {
      d = c.boomPoint(open, target, wanted, 1 / 60, out);
      expect(d).toBeGreaterThanOrEqual(last);
      expect(d).toBeLessThanOrEqual(4);
      last = d;
    }
    expect(d).toBeGreaterThan(3.95);
  });

  it('follows a zoom in at once', () => {
    const c = new CameraCollision();
    const out = { x: 0, y: 0, z: 0 };
    c.boomPoint(open, { x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, 1 / 60, out);
    expect(c.boomPoint(open, { x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }, 1 / 60, out)).toBe(3);
  });

  it('brings the shoulder point in off a wall at the right side', () => {
    const c = new CameraCollision();
    const out = { x: 0, y: 0, z: 0 };
    // Head at x 0, shoulder point 0.55 m to the right, a wall 0.3 m away.
    c.shoulderPoint(wallAt(0.3), { x: 0, y: 1.5, z: 0 }, { x: 0.55, y: 1.5, z: 0 }, 1 / 60, out);
    expect(out.x).toBeLessThan(0.3);
    expect(out.x).toBeGreaterThanOrEqual(0);
    // Clear of it, the point eases back to the shoulder.
    for (let i = 0; i < 120; i++) c.shoulderPoint(open, { x: 0, y: 1.5, z: 0 }, { x: 0.55, y: 1.5, z: 0 }, 1 / 60, out);
    expect(out.x).toBeCloseTo(0.55, 3);
  });
});
