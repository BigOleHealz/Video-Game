import { describe, expect, it } from 'vitest';
import { crossGate, crossedGate, gateFacing, gateSide, gateToward, isCoreHit } from './gate';

const ring = gateFacing(0, 50, 0, 0, 0, 1, 10);

describe('gates', () => {
  it('passes a segment through the disc in the facing direction', () => {
    expect(crossedGate({ x: 1, y: 50, z: -3 }, { x: 1, y: 50, z: 3 }, ring)).toBe(true);
    expect(crossGate({ x: 3, y: 50, z: -1 }, { x: 3, y: 50, z: 1 }, ring).dist).toBeCloseTo(3, 5);
  });

  it('does not tunnel: a 60 m/s dive crossing the plane between two ticks still counts', () => {
    expect(crossedGate({ x: 0, y: 50, z: -1 }, { x: 0, y: 50, z: 1 }, ring)).toBe(true);
    expect(crossedGate({ x: 0, y: 51, z: -30 }, { x: 0, y: 49, z: 30 }, ring)).toBe(true);
  });

  it('calls it a miss outside the radius, and back the wrong way through it', () => {
    expect(crossGate({ x: 12, y: 50, z: -1 }, { x: 12, y: 50, z: 1 }, ring).crossing).toBe('miss');
    expect(crossGate({ x: 0, y: 50, z: 1 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('back');
    expect(crossGate({ x: 0, y: 50, z: -5 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('none');
  });

  it('counts the inner third as a core hit', () => {
    expect(isCoreHit(3, ring)).toBe(true);
    expect(isCoreHit(4, ring)).toBe(false);
  });

  it('builds a unit facing from one point to another and measures the side', () => {
    const g = gateToward(0, 0, 0, 0, -3, 4, 5);
    expect(Math.hypot(g.nx, g.ny, g.nz)).toBeCloseTo(1, 6);
    expect(gateSide(g, { x: 0, y: -3, z: 4 })).toBeCloseTo(5, 6);
    expect(gateSide(g, { x: 0, y: 3, z: -4 })).toBeCloseTo(-5, 6);
  });
});
