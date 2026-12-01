import { describe, expect, it } from 'vitest';
import { addThreat, closestApproach, HELI_TARGET, homeDirection, isLocked, LOCK_RANGE, LOCK_TICKS, lockCandidate, lockProgress, lockTargets, MISSILE_TURN, shoulderFrame, shoulderTargets, SHOULDER_LOCK_RANGE, SHOULDER_LOCK_TICKS, ThreatLevel, updateLock, type LockTarget, type Threat } from './homing';
import { createAircraft } from './aircraft';
import { createVehicle } from './vehicle';
import { VehicleModel } from './boat';
import { TICK_DT } from './constants';

const O = { x: 0, y: 0, z: 0 };
const NORTH = { x: 0, y: 0, z: -1 };
const at = (id: number, x: number, z: number, y = 0): LockTarget => ({ id, x, y, z });

describe('missile lock', () => {
  it('picks the target nearest the aim inside the cone, never the jet itself or anything behind it', () => {
    const targets = [at(1, 30, -300), at(2, 5, -300), at(3, 0, 300), at(9, 0, -100)];
    expect(lockCandidate(O, NORTH, NORTH, targets, 9)?.id).toBe(2);
    // Aimed straight back past the seeker's gimbal: nothing.
    expect(lockCandidate(O, { x: 0, y: 0, z: 1 }, NORTH, targets, 9)).toBeNull();
    // Out of range.
    expect(lockCandidate(O, NORTH, NORTH, [at(4, 0, -LOCK_RANGE - 10)], 0)).toBeNull();
  });

  it('locks after the aim holds on a target long enough, holds through a wobble and drops when it slips away', () => {
    const targets = [at(5, 0, -400)];
    let lock = updateLock(null, O, NORTH, NORTH, targets, 0, 100);
    expect(lock).toEqual({ target: 5, since: 100 });
    expect(isLocked(lock, 100 + LOCK_TICKS - 1)).toBe(false);
    expect(isLocked(lock, 100 + LOCK_TICKS)).toBe(true);
    expect(lockProgress(lock, 100 + LOCK_TICKS / 2)).toBeCloseTo(0.5, 1);
    // 0.15 rad off: too far to pick up, close enough to keep.
    const wobble = { x: Math.sin(0.15), y: 0, z: -Math.cos(0.15) };
    lock = updateLock(lock, O, wobble, NORTH, targets, 0, 110);
    expect(lock).toEqual({ target: 5, since: 100 });
    expect(updateLock(null, O, wobble, NORTH, targets, 0, 110)).toBeNull();
    // 0.3 rad off: lost.
    expect(updateLock(lock, O, { x: Math.sin(0.3), y: 0, z: -Math.cos(0.3) }, NORTH, targets, 0, 111)).toBeNull();
  });

  it('starts the count again on a new target', () => {
    const lock = { target: 5, since: 10 };
    expect(updateLock(lock, O, NORTH, NORTH, [at(6, 0, -200)], 0, 50)).toEqual({ target: 6, since: 50 });
  });

  it('lists vehicles at their middles, leaves wrecks out, and moves police helicopter ids up', () => {
    const car = createVehicle(3, 10, 20, 0);
    const wreck = { ...createVehicle(4, 0, 0, 0), wrecked: true };
    const jet = createAircraft(80, 0, 0, 0, VehicleModel.F35B);
    const list = lockTargets([car, wreck, jet], [{ id: 2, x: 1, y: 50, z: 1 }, { id: 3, x: 0, y: 0, z: 0, down: true }]);
    expect(list.map((t) => t.id)).toEqual([3, 80, HELI_TARGET + 2]);
    expect(list[0]!.y).toBeGreaterThan(car.y);
    expect(list[1]!.y).toBeGreaterThan(jet.y + 1);
  });
});

describe('homing', () => {
  it('turns toward the target by no more than its turn rate a step', () => {
    const d = homeDirection(NORTH, O, at(1, 500, 0), 260, TICK_DT);
    const turned = Math.acos(-d.z);
    expect(turned).toBeCloseTo(MISSILE_TURN * TICK_DT, 5);
    expect(d.x).toBeGreaterThan(0);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
  });

  it('points straight at a target within one step’s turn, leading a moving one', () => {
    const still = homeDirection(NORTH, O, at(1, 1, -300), 260, TICK_DT);
    expect(still.x).toBeCloseTo(1 / Math.hypot(1, 300), 4);
    // Crossing left to right at 100 m/s: the missile aims ahead of it.
    const moving = homeDirection(NORTH, O, { ...at(1, 0, -300), vx: 100 }, 260, TICK_DT);
    expect(moving.x).toBeGreaterThan(0.02);
  });

  it('runs down a target crossing its path', () => {
    let pos = { x: 0, y: 0, z: 0 };
    let dir = { ...NORTH };
    const target = { id: 1, x: -150, y: 30, z: -600, vx: 60, vy: 0, vz: 0 };
    let closest = Infinity;
    for (let i = 0; i < 120; i++) {
      dir = homeDirection(dir, pos, target, 260, TICK_DT);
      const step = 260 * TICK_DT;
      closest = Math.min(closest, closestApproach(pos, dir, step, target).distance);
      pos = { x: pos.x + dir.x * step, y: pos.y + dir.y * step, z: pos.z + dir.z * step };
      target.x += target.vx * TICK_DT;
    }
    expect(closest).toBeLessThan(4.5);
  });

  it('turns about the vertical when the target is dead astern', () => {
    const d = homeDirection(NORTH, O, at(1, 0, 400), 260, TICK_DT);
    expect(Math.acos(-d.z)).toBeCloseTo(MISSILE_TURN * TICK_DT, 5);
    expect(d.y).toBeCloseTo(0, 6);
  });
});

describe('the Stinger seeker and the threat list', () => {
  it('only aircraft and tanks are its targets, and its frame aims along the view', () => {
    const v = (id: number, model?: number) => ({ id, x: 0, y: 0, z: -100, yaw: 0, speed: 0, lateral: 0, ...(model !== undefined ? { model } : {}), wrecked: false });
    expect(shoulderTargets([v(1), v(2, VehicleModel.Tank), v(3, VehicleModel.Apache), v(4, VehicleModel.Humvee)]).map((t) => t.id)).toEqual([2, 3]);
    const f = shoulderFrame(0, 0, 0, 0, 0.3, 1.5);
    expect(f.aim).toEqual(f.nose);
    expect(f.aim.y).toBeCloseTo(Math.sin(0.3), 5);
  });

  it('locks only through a clear view, within its range, after its own hold', () => {
    const t = [at(5, 0, -SHOULDER_LOCK_RANGE + 50)];
    expect(updateLock(null, O, NORTH, NORTH, t, 0, 10, { range: SHOULDER_LOCK_RANGE, clear: () => false })).toBeNull();
    const lock = updateLock(null, O, NORTH, NORTH, t, 0, 10, { range: SHOULDER_LOCK_RANGE, clear: () => true })!;
    expect(lock.target).toBe(5);
    expect(updateLock(null, O, NORTH, NORTH, [at(5, 0, -SHOULDER_LOCK_RANGE - 100)], 0, 10, { range: SHOULDER_LOCK_RANGE })).toBeNull();
    expect(isLocked(lock, 10 + SHOULDER_LOCK_TICKS - 1, SHOULDER_LOCK_TICKS)).toBe(false);
    expect(isLocked(lock, 10 + SHOULDER_LOCK_TICKS, SHOULDER_LOCK_TICKS)).toBe(true);
    // Smoke drifting in front of a lock already made breaks it.
    expect(updateLock(lock, O, NORTH, NORTH, t, 0, 20, { range: SHOULDER_LOCK_RANGE, clear: () => false })).toBeNull();
  });

  it('keeps the worst threat per vehicle', () => {
    const out: Threat[] = [];
    addThreat(out, 7, ThreatLevel.Seek);
    addThreat(out, 7, ThreatLevel.Missile, 12);
    addThreat(out, 7, ThreatLevel.Lock);
    addThreat(out, 9, ThreatLevel.Lock);
    expect(out).toEqual([{ vehicle: 7, level: ThreatLevel.Missile, rocket: 12 }, { vehicle: 9, level: ThreatLevel.Lock, rocket: 0 }]);
  });
});
