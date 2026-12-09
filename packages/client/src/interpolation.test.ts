import { describe, expect, it } from 'vitest';
import { SnapshotBuffer } from './interpolation';

const p = (x: number, yaw = 0) => ({ id: 1, x, y: 0, z: 0, vx: 3, vz: 0, yaw, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false });

describe('SnapshotBuffer', () => {
  it('holds the world at one moment while snapshots keep arriving (photo mode)', () => {
    const buffer = new SnapshotBuffer(4);
    buffer.push(10, [p(0)]);
    buffer.push(12, [p(2)]);
    buffer.hold();
    // Far more snapshots than the buffer keeps: the held frames survive them.
    for (let tick = 14; tick <= 40; tick += 2) buffer.push(tick, [p(tick)]);
    expect(buffer.holding).toBe(true);
    expect(buffer.oldestTick).toBe(10);
    expect(buffer.sample(11, 1 / 30)[0]?.x).toBeCloseTo(1);
    expect(buffer.latestTick).toBe(40);
    buffer.release();
    expect(buffer.holding).toBe(false);
    expect(buffer.sample(39, 1 / 30)[0]?.x).toBeCloseTo(39);
  });

  it('knows which snapshot ticks it holds, and samples one of them exactly as sent', () => {
    const buffer = new SnapshotBuffer(2);
    buffer.push(10, [p(0)]);
    buffer.push(12, [p(2)]);
    buffer.push(14, [p(5)]);
    expect([10, 11, 12, 14].map((t) => buffer.hasTick(t))).toEqual([false, false, true, true]);
    expect(buffer.sample(12, 1 / 30)[0]?.x).toBe(2);
  });

  it('interpolates between snapshots', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(10, [p(0)]);
    buffer.push(12, [p(2)]);
    expect(buffer.sample(11, 1 / 30)[0]?.x).toBeCloseTo(1);
  });

  it('blends a player\'s aim between snapshots, and leaves level aim off', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(10, [{ ...p(0), aim: 0.2 }]);
    buffer.push(12, [{ ...p(2), aim: 1.0 }]);
    expect(buffer.sample(11, 1 / 30)[0]?.aim).toBeCloseTo(0.6);
    buffer.push(14, [p(4)]);
    buffer.push(16, [p(6)]);
    expect(buffer.sample(15, 1 / 30)[0]?.aim).toBeUndefined();
  });

  it('extrapolates a little when the next snapshot is late, then holds', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(10, [p(0)]);
    expect(buffer.sample(13, 1 / 30)[0]?.x).toBeCloseTo(0.3);
    expect(buffer.sample(100, 1 / 30)[0]?.x).toBeCloseTo(0.75);
  });

  it('blends a car body\'s pitch and roll between snapshots, and extrapolates a slide sideways', () => {
    const car = (x: number, pitch: number, roll: number) => ({ id: 5, x, y: 0, z: 0, yaw: 0, speed: 0, lateral: 4, spin: 0, steer: 0, pitch, pitchRate: 0, roll, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 });
    const buffer = new SnapshotBuffer();
    buffer.push(10, [], [car(0, 0.02, -0.04)]);
    buffer.push(12, [], [car(1, 0.04, 0)]);
    const [v] = buffer.sampleVehicles(11, 1 / 30);
    expect(v!.pitch).toBeCloseTo(0.03);
    expect(v!.roll).toBeCloseTo(-0.02);
    // Late snapshot: the car keeps sliding to its right (+X at yaw 0).
    expect(buffer.sampleVehicles(15, 1 / 30)[0]!.x).toBeCloseTo(1 + 4 * 3 / 30);
  });

  it('turns a tank\'s turret the short way round between snapshots, and blends its gun', () => {
    const tank = (turret: number, gun: number) => ({ id: 6, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100, model: 6, turret, gun });
    const buffer = new SnapshotBuffer();
    buffer.push(10, [], [tank(3, 0)]);
    buffer.push(12, [], [tank(-3, 0.2)]);
    const [v] = buffer.sampleVehicles(11, 1 / 30);
    // Through ±π, not back through 0.
    expect(Math.abs(v!.turret!)).toBeGreaterThan(3);
    expect(v!.gun).toBeCloseTo(0.1);
  });

  it('rolls a tumbling car over the short way, through upside down, and does not blend a re-said pose', () => {
    const car = (yaw: number, pitch: number, roll: number) => ({ id: 5, x: 0, y: 0, z: 0, yaw, speed: 0, lateral: 0, spin: 0, steer: 0, pitch, pitchRate: 0, roll, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 });
    const buffer = new SnapshotBuffer();
    buffer.push(10, [], [car(0, 0, 2.9)]);
    buffer.push(12, [], [car(0, 0, -2.9)]);
    // Halfway between 2.9 and -2.9 the short way is upside down (±π), not back on its wheels.
    expect(Math.abs(buffer.sampleVehicles(11, 1 / 30)[0]!.roll)).toBeCloseTo(Math.PI, 3);
    // Came to rest end over end, put back on its wheels the usual way round: the same pose, so it steps.
    buffer.push(14, [], [car(0.5, Math.PI, Math.PI)]);
    buffer.push(16, [], [car(0.5 - Math.PI, 0, 0)]);
    const early = buffer.sampleVehicles(14.5, 1 / 30)[0]!;
    expect([early.yaw, early.pitch, early.roll]).toEqual([0.5, Math.PI, Math.PI]);
    const late = buffer.sampleVehicles(15.5, 1 / 30)[0]!;
    expect([late.yaw, late.pitch, late.roll]).toEqual([0.5 - Math.PI, 0, 0]);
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
