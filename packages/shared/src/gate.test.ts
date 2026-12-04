import { describe, expect, it } from 'vitest';
import { crossGate, crossedGate, gateDistance, gateFacing, gateSide, gateToward, isCoreHit, type Gate } from './gate';

/** A gate at the origin facing +z, 5 m wide (radius). */
const gate: Gate = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1, radius: 5 };
const p = (x: number, y: number, z: number) => ({ x, y, z });

describe('crossedGate', () => {
  it('counts a move through the ring along its normal', () => {
    expect(crossedGate(p(0, 0, -1), p(0, 0, 1), gate)).toBe(true);
    expect(crossedGate(p(4, 0, -1), p(4, 0, 1), gate)).toBe(true);
  });

  it('is swept: a body that jumps 200 m across the plane in one tick still counts', () => {
    expect(crossedGate(p(1, 1, -100), p(1, 1, 100), gate)).toBe(true);
  });

  it('refuses the wrong direction', () => {
    expect(crossedGate(p(0, 0, 1), p(0, 0, -1), gate)).toBe(false);
  });

  it('refuses a pass outside the radius, in x, y or at an angle', () => {
    expect(crossedGate(p(6, 0, -1), p(6, 0, 1), gate)).toBe(false);
    expect(crossedGate(p(0, 6, -1), p(0, 6, 1), gate)).toBe(false);
    // Enters inside but crosses the plane outside it.
    expect(crossedGate(p(0, 0, -1), p(12, 0, 1), gate)).toBe(false);
  });

  it('refuses a move that stops short, or starts beyond, the plane', () => {
    expect(crossedGate(p(0, 0, -3), p(0, 0, -1), gate)).toBe(false);
    expect(crossedGate(p(0, 0, 1), p(0, 0, 3), gate)).toBe(false);
  });

  it('counts a body that comes to rest exactly on the plane, once', () => {
    expect(crossedGate(p(0, 0, -1), p(0, 0, 0), gate)).toBe(true);
    // Then leaving from the plane forward does not count a second time.
    expect(crossedGate(p(0, 0, 0), p(0, 0, 1), gate)).toBe(false);
  });

  it('works for a tilted ring', () => {
    const climb = gateToward(p(0, 10, 0), p(0, 20, 10), 4, false);
    expect(crossedGate(p(0, 9, -1), p(0, 11, 1), climb)).toBe(true);
    expect(crossedGate(p(0, 11, 1), p(0, 9, -1), climb)).toBe(false);
  });
});

describe('gateToward', () => {
  it('faces the target, flat by default', () => {
    const g = gateToward(p(0, 3, 0), p(10, 50, 0), 6);
    expect(g).toMatchObject({ x: 0, y: 3, z: 0, nx: 1, ny: 0, nz: 0, radius: 6 });
  });

  it('has a unit normal and refuses two equal points', () => {
    const g = gateToward(p(0, 0, 0), p(3, 4, 12), 2, false);
    expect(Math.hypot(g.nx, g.ny, g.nz)).toBeCloseTo(1, 10);
    expect(() => gateToward(p(1, 1, 1), p(1, 1, 1), 2)).toThrow();
  });
});

describe('gateDistance', () => {
  it('measures to the centre', () => {
    expect(gateDistance(p(3, 4, 0), gate)).toBe(5);
  });
});

describe('crossGate (skydive rings)', () => {
  const ring = gateFacing(0, 50, 0, 0, 0, 1, 10);

  it('passes a segment through the disc in the facing direction', () => {
    expect(crossGate({ x: 3, y: 50, z: -1 }, { x: 3, y: 50, z: 1 }, ring).dist).toBeCloseTo(3, 5);
    expect(crossGate({ x: 0, y: 51, z: -30 }, { x: 0, y: 49, z: 30 }, ring).crossing).toBe('pass');
  });

  it('calls it a miss outside the radius, and back the wrong way through it', () => {
    expect(crossGate({ x: 12, y: 50, z: -1 }, { x: 12, y: 50, z: 1 }, ring).crossing).toBe('miss');
    expect(crossGate({ x: 0, y: 50, z: 1 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('back');
    expect(crossGate({ x: 0, y: 50, z: -5 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('none');
  });

  it('counts the inner third as a core hit, and measures the side', () => {
    expect(isCoreHit(3, ring)).toBe(true);
    expect(isCoreHit(4, ring)).toBe(false);
    expect(gateSide(ring, { x: 0, y: 50, z: 5 })).toBeCloseTo(5, 6);
  });
});
