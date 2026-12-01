import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { createVehicle } from './vehicle';
import { VehicleModel } from './boat';
import { armorFactor, isArmor, shoveFactor, TANK } from './armor';
import { BARREL_LENGTH, GUN_MAX, GUN_MIN, gunPivot, stepTank, TANK_AHEAD, TANK_ASTERN, TURRET_RATE, tankMuzzle, coaxMuzzle } from './tank';

const tank = () => {
  const v = createVehicle(1, 0, 0, 0);
  v.model = VehicleModel.Tank;
  v.turret = 0;
  v.gun = 0;
  return v;
};
const run = (v: ReturnType<typeof tank>, input: Parameters<typeof stepTank>[1], seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) stepTank(v, input, TICK_DT);
  return v;
};

describe('tank tracks', () => {
  it('builds to its top speed ahead and a crawl astern, and stops when let go', () => {
    const v = run(tank(), { throttle: 1, steer: 0 }, 6);
    expect(v.speed).toBeCloseTo(TANK_AHEAD, 3);
    // Nose is -Z at yaw 0.
    expect(v.z).toBeLessThan(-30);
    expect(Math.abs(v.x)).toBeLessThan(1e-6);
    run(v, { throttle: 0, steer: 0 }, 8);
    expect(v.speed).toBe(0);
    run(v, { throttle: -1, steer: 0 }, 4);
    expect(v.speed).toBeCloseTo(-TANK_ASTERN, 3);
  });

  it('pivots on the spot when stopped, turning slower at speed', () => {
    const v = run(tank(), { throttle: 0, steer: 1 }, 2);
    expect(Math.hypot(v.x, v.z)).toBeLessThan(1e-6);
    // Right stick turns right: yaw falls.
    expect(v.yaw).toBeLessThan(-1);
    const moving = run(tank(), { throttle: 1, steer: 0 }, 6);
    run(moving, { throttle: 1, steer: 1 }, 1);
    expect(moving.spin).toBeLessThan(run(tank(), { throttle: 0, steer: 1 }, 1).spin);
  });

  it('scrubs off a sideways shove like tracks, not tyres', () => {
    const v = tank();
    v.lateral = 6;
    run(v, { throttle: 0, steer: 0 }, 1);
    expect(v.lateral).toBe(0);
  });

  it('slews the turret toward the view at its traverse rate, and holds the gun inside its limits', () => {
    const v = run(tank(), { throttle: 0, steer: 0, aimYaw: Math.PI / 2, aimPitch: 1 }, 0.5);
    expect(v.turret).toBeCloseTo(TURRET_RATE * 0.5, 2);
    run(v, { throttle: 0, steer: 0, aimYaw: Math.PI / 2, aimPitch: 1 }, 3);
    expect(v.turret).toBeCloseTo(Math.PI / 2, 5);
    expect(v.gun).toBe(GUN_MAX);
    run(v, { throttle: 0, steer: 0, aimYaw: Math.PI / 2, aimPitch: -1 }, 3);
    expect(v.gun).toBe(GUN_MIN);
    // The turret is relative to the hull: turning the hull under it keeps the gun on the same world bearing once caught up.
    run(v, { throttle: 0, steer: 1, aimYaw: Math.PI / 2 }, 1);
    run(v, { throttle: 0, steer: 0, aimYaw: Math.PI / 2 }, 3);
    expect(Math.atan2(Math.sin(v.yaw + v.turret!), Math.cos(v.yaw + v.turret!))).toBeCloseTo(Math.PI / 2, 4);
  });
});

describe('tank gun', () => {
  it('puts the muzzle a barrel ahead of the trunnions along the aim, high over the hull', () => {
    const v = tank();
    v.x = 10;
    v.z = 20;
    const p = gunPivot(v);
    const m = tankMuzzle(v);
    expect(Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z)).toBeCloseTo(BARREL_LENGTH, 6);
    expect(m.dz).toBeCloseTo(-1, 6);
    // Over the front of the hull and past it.
    expect(m.z).toBeLessThan(20 - TANK.halfLength);
    expect(m.y).toBeGreaterThan(1.5);
    // Turned to the right (turret -π/2 from the nose is right, as yaw falls to the right): the barrel points +X.
    v.turret = -Math.PI / 2;
    const right = tankMuzzle(v);
    expect(right.dx).toBeCloseTo(1, 6);
    expect(right.x).toBeGreaterThan(10 + TANK.halfWidth);
    // The coax sits beside the barrel, short of the muzzle.
    const c = coaxMuzzle(v);
    expect(Math.hypot(c.x - right.x, c.z - right.z)).toBeGreaterThan(1);
  });
});

describe('armour', () => {
  it('tank ignores small arms and crashes; Humvee shrugs off most bullets; cars take it all', () => {
    const t = { model: VehicleModel.Tank };
    const h = { model: VehicleModel.Humvee };
    expect(armorFactor(t, 'bullet')).toBe(0);
    expect(armorFactor(t, 'crash')).toBe(0);
    expect(armorFactor(t, 'shell')).toBeGreaterThan(0);
    expect(armorFactor(h, 'bullet')).toBeLessThan(0.5);
    expect(armorFactor({}, 'bullet')).toBe(1);
    expect(shoveFactor(t)).toBe(0);
    expect(isArmor(h) && isArmor(t) && !isArmor({ model: VehicleModel.Rib })).toBe(true);
  });
});
