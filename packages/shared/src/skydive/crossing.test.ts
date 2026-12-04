import { describe, expect, it } from 'vitest';
import { crossedGate } from '../gate';
import { crossGate, gateFacing, gateSide, isCoreHit } from './crossing';

const ring = gateFacing(0, 50, 0, 0, 0, 1, 10);

describe('ring crossings', () => {
  it('agrees with crossedGate on what passes', () => {
    const cases: [number, number][] = [[0, 0], [3, 1], [9.9, 0], [10.1, 0], [12, 1]];
    for (const [x, y] of cases) {
      const a = { x, y: 50 + y, z: -3 };
      const b = { x, y: 50 + y, z: 3 };
      expect(crossGate(a, b, ring).crossing === 'pass').toBe(crossedGate(a, b, ring));
    }
  });

  it('does not tunnel: a 60 m/s dive crossing the plane between two ticks still counts', () => {
    expect(crossGate({ x: 0, y: 51, z: -30 }, { x: 0, y: 49, z: 30 }, ring).crossing).toBe('pass');
  });

  it('calls it a miss outside the radius, back the wrong way, and none short of the plane', () => {
    expect(crossGate({ x: 12, y: 50, z: -1 }, { x: 12, y: 50, z: 1 }, ring)).toMatchObject({ crossing: 'miss', dist: 12 });
    expect(crossGate({ x: 0, y: 50, z: 1 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('back');
    expect(crossGate({ x: 0, y: 50, z: -5 }, { x: 0, y: 50, z: -1 }, ring).crossing).toBe('none');
  });

  it('counts the inner third as a core hit and measures the side of the plane', () => {
    expect(isCoreHit(3, ring)).toBe(true);
    expect(isCoreHit(4, ring)).toBe(false);
    expect(gateSide(ring, { x: 0, y: 50, z: 4 })).toBe(4);
    expect(gateSide(ring, { x: 0, y: 50, z: -4 })).toBe(-4);
  });
});
