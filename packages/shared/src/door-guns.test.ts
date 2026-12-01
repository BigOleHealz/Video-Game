import { describe, expect, it } from 'vitest';
import { createAircraft } from './aircraft';
import { VehicleModel } from './boat';
import { doorGun, doorGunAim, doorGunRay, doorGuns } from './door-guns';
import { toCarFrame } from './car-glass';

const hawk = () => createAircraft(80, 10, 20, 0.7, VehicleModel.BlackHawk);
const left = doorGun({ model: VehicleModel.BlackHawk }, 1)!;
const right = doorGun({ model: VehicleModel.BlackHawk }, 2)!;

describe('door guns', () => {
  it('only the Black Hawk carries them, one per gunner seat', () => {
    expect(doorGuns({ model: VehicleModel.BlackHawk }).map((g) => g.seat)).toEqual([1, 2]);
    expect(doorGun({ model: VehicleModel.BlackHawk }, 0)).toBeNull();
    expect(doorGun({ model: VehicleModel.BlackHawk }, 3)).toBeNull();
    expect(doorGun({ model: VehicleModel.Apache }, 1)).toBeNull();
    expect(doorGun({ model: VehicleModel.F35B }, 1)).toBeNull();
    expect(left.side).toBe(-1);
    expect(right.side).toBe(1);
  });

  it('points where the gunner aims inside its arc, out of its own door', () => {
    const v = hawk();
    // Straight out of the left door (the helicopter's yaw plus a quarter turn), a little down.
    const aim = doorGunAim(v, left, v.yaw + Math.PI / 2, -0.2);
    expect(aim.yaw).toBeCloseTo(Math.PI / 2, 5);
    expect(aim.pitch).toBeCloseTo(-0.2, 5);
    const r = doorGunRay(v, left, v.yaw + Math.PI / 2, -0.2);
    // The muzzle is outside the left door; the round flies off to the left.
    const [mx] = toCarFrame(v, r.ox, 0, r.oz);
    expect(mx).toBeLessThan(-1.6);
    const [dx] = toCarFrame(v, v.x + r.dx, 0, v.z + r.dz);
    expect(dx).toBeLessThan(-0.9);
    expect(r.dy).toBeCloseTo(Math.sin(-0.2), 4);
    expect(Math.hypot(r.dx, r.dy, r.dz)).toBeCloseTo(1, 6);
  });

  it('stops at the edges of its arc: it never fires across the cabin, through the nose or up into the rotor', () => {
    const v = hawk();
    // Aimed out of the far (right) door, the left gun stops at one end of its arc, never pointing right.
    for (const yaw of [v.yaw - Math.PI / 2, v.yaw, v.yaw + Math.PI, v.yaw - 0.3]) {
      const aim = doorGunAim(v, left, yaw, 0);
      expect(aim.yaw).toBeGreaterThanOrEqual(Math.PI / 2 - left.fore - 1e-9);
      expect(aim.yaw).toBeLessThanOrEqual(Math.PI / 2 + left.aft + 1e-9);
      const r = doorGunRay(v, left, yaw, 0);
      expect(toCarFrame(v, v.x + r.dx, 0, v.z + r.dz)[0]).toBeLessThan(0);
    }
    // Toward the nose it stops sooner than toward the tail.
    expect(doorGunAim(v, right, v.yaw, 0).yaw).toBeCloseTo(-Math.PI / 2 + right.fore, 5);
    expect(doorGunAim(v, right, v.yaw + Math.PI, 0).yaw).toBeCloseTo(-Math.PI / 2 - right.aft, 5);
    expect(doorGunAim(v, right, v.yaw - Math.PI / 2, 1.4).pitch).toBeCloseTo(right.high, 5);
    expect(doorGunAim(v, right, v.yaw - Math.PI / 2, -1.5).pitch).toBeCloseTo(right.low, 5);
  });

  it('turns with the body: banked, a level aim stays level and the arc tips down with the cabin', () => {
    const v = { ...hawk(), roll: 0.35 };
    const flat = hawk();
    // A world-level aim out of the right door is inside the arc either way, so it fires level.
    const r = doorGunRay(v, right, v.yaw - Math.PI / 2, 0);
    expect(r.dy).toBeCloseTo(0, 4);
    // Aimed steeply down, the banked gun reaches further down than the level one.
    const banked = doorGunRay(v, right, v.yaw - Math.PI / 2, -1.5).dy;
    const level = doorGunRay(flat, right, flat.yaw - Math.PI / 2, -1.5).dy;
    expect(Math.abs(banked - level)).toBeGreaterThan(0.05);
  });

  it('scatters a little with its jitter, and the same jitter gives the same ray', () => {
    const v = hawk();
    const a = doorGunRay(v, left, v.yaw + 1.4, -0.3, [1, -1]);
    const b = doorGunRay(v, left, v.yaw + 1.4, -0.3, [1, -1]);
    const c = doorGunRay(v, left, v.yaw + 1.4, -0.3);
    expect(a).toEqual(b);
    const angle = Math.acos(a.dx * c.dx + a.dy * c.dy + a.dz * c.dz);
    expect(angle).toBeGreaterThan(0.005);
    expect(angle).toBeLessThan(0.03);
  });
});
