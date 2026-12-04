import { describe, expect, it } from 'vitest';
import { CAMERA_RADIUS, CameraCollision, caveStoneCast, NEAREST, seabedClearance, withCaveStone, type SphereCast } from './camera-collision';
import { CAVE_NODES, caveStone, CITY_WITH_BASE, inCave, swimFloor, wallPoint } from '@game/shared';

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

describe('seabedClearance', () => {
  it('pulls a diver\'s camera in short of a reef wall cliff behind them', () => {
    const lands = CITY_WITH_BASE.lands;
    // A diver out from the north wall, the camera behind them back toward (and into) the wall.
    const s = 300;
    const diver = wallPoint(s, 34);
    const head = { x: diver.x, y: swimFloor(lands, diver.x, diver.z) + 1.5, z: diver.z };
    const into = wallPoint(s, 14);
    const cam = { x: into.x, y: head.y, z: into.z };
    const t = seabedClearance(lands, head, cam);
    expect(t).toBeLessThan(1);
    const at = { x: head.x + (cam.x - head.x) * t, y: head.y + (cam.y - head.y) * t, z: head.z + (cam.z - head.z) * t };
    expect(at.y).toBeGreaterThan(swimFloor(lands, at.x, at.z));
    // Out over open water, nothing to pull in for.
    const out = wallPoint(s, 80);
    expect(seabedClearance(lands, head, { x: out.x, y: head.y, z: out.z })).toBe(1);
  });
});

describe('caveStoneCast', () => {
  const open: SphereCast = (_ox, _oy, _oz, _dx, _dy, _dz, max) => max;

  it("keeps a diver's camera inside the tunnel: a boom across the bore stops short of its wall", () => {
    const a = CAVE_NODES.a3;
    // From the bore's middle, straight out sideways (east), well past its 2.6 m radius.
    const t = caveStoneCast(a.x, a.y, a.z, 1, 0, 0, 8, CAMERA_RADIUS);
    expect(t).toBeGreaterThan(1);
    expect(t).toBeLessThan(8);
    expect(caveStone(a.x + t, a.y, a.z)).toBeGreaterThan(0);
    // Stopped at the wall, not somewhere short of it.
    expect(caveStone(a.x + t + 0.4, a.y, a.z)).toBeLessThan(0.15);
    expect(inCave(a.x + t, a.y, a.z)).toBe(true);
  });

  it('lets a boom along the tunnel run its full length', () => {
    const a = CAVE_NODES.a3;
    const b = CAVE_NODES.a4;
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    expect(caveStoneCast(a.x, a.y, a.z, (b.x - a.x) / d, (b.y - a.y) / d, (b.z - a.z) / d, 3, CAMERA_RADIUS)).toBe(3);
  });

  it('never pulls in out in the open sea, far from the caves', () => {
    expect(caveStoneCast(0, -5, 0, 0, 0, 1, 5, CAMERA_RADIUS)).toBe(5);
  });

  it('a camera over the roof is impossible: the boom up from a diver stops under the tunnel ceiling', () => {
    // The bug: the open-water camera stayed over the seabed, which in the caves is the rock over the diver.
    const a = CAVE_NODES.a5;
    const cast = withCaveStone(open);
    const t = cast(a.x, a.y, a.z, 0, 1, 0, 6, CAMERA_RADIUS);
    expect(t).toBeLessThan(6);
    expect(a.y + t).toBeLessThan(swimFloor(CITY_WITH_BASE.lands, a.x, a.z));
  });
});
