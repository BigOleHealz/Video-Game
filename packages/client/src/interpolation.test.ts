import { describe, expect, it } from 'vitest';
import { SnapshotBuffer } from './interpolation';

const p = (x: number, yaw = 0) => ({ id: 1, x, y: 0, z: 0, vx: 3, vz: 0, yaw, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false });

describe('SnapshotBuffer', () => {
  it('interpolates between snapshots', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(10, [p(0)]);
    buffer.push(12, [p(2)]);
    expect(buffer.sample(11, 1 / 30)[0]?.x).toBeCloseTo(1);
  });

  it('extrapolates a little when the next snapshot is late, then holds', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(10, [p(0)]);
    expect(buffer.sample(13, 1 / 30)[0]?.x).toBeCloseTo(0.3);
    expect(buffer.sample(100, 1 / 30)[0]?.x).toBeCloseTo(0.75);
  });

  it('turns the short way round', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(0, [p(0, 3)]);
    buffer.push(2, [p(0, -3)]);
    const yaw = buffer.sample(1, 1 / 30)[0]!.yaw;
    expect(Math.abs(Math.abs(yaw) - Math.PI)).toBeLessThan(0.01);
  });

  it('drops players who left', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(0, [p(0)]);
    buffer.push(2, []);
    expect(buffer.sample(3, 1 / 30)).toEqual([]);
  });

  it('ignores out-of-order snapshots', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(5, [p(5)]);
    buffer.push(4, [p(4)]);
    expect(buffer.latestTick).toBe(5);
  });
});
