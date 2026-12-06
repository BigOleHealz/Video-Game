import { describe, expect, it } from 'vitest';
import { TANK, VehicleModel } from '@game/shared';
import { CRUSHED_TOP, INTACT_TOP, rideOver, TankRide } from './tank-ride';

const flatCar = (x: number, z: number) => ({ x, z, c: 1, s: 0, hw: 1.05, hl: 2.4 });

describe('tank riding over crushed cars', () => {
  it('sits level on the road away from any car', () => {
    expect(rideOver({ x: 0, z: 0, yaw: 0 }, [flatCar(20, 0)])).toEqual({ lift: 0, pitch: -0, roll: 0 });
  });

  it('noses up as its front tracks climb a car ahead, and sits level on top of it', () => {
    // Facing -Z: the car lies across the road under the front of the hull (lengthwise, it would pass between the tracks).
    const climbing = rideOver({ x: 0, z: 0, yaw: 0 }, [{ x: 0, z: -TANK.halfLength + 0.5, c: 0, s: 1, hw: 1.05, hl: 2.4 }]);
    expect(climbing.lift).toBeCloseTo(CRUSHED_TOP / 2, 5);
    // Front tracks on the car, back tracks on the road: the hull pitches up by the car's height over its track length.
    expect(climbing.pitch).toBeCloseTo(-Math.atan2(CRUSHED_TOP, TANK.halfLength * 1.84), 3);
    const across = rideOver({ x: 0, z: 0, yaw: Math.PI / 2 }, [{ x: 0, z: 0, c: 1, s: 0, hw: 1.05, hl: 4 }]);
    expect(across.lift).toBeCloseTo(CRUSHED_TOP, 5);
    expect(Math.abs(across.pitch)).toBeLessThan(1e-9);
  });

  it('leans away from the side whose track is on the car', () => {
    const left = rideOver({ x: 0, z: 0, yaw: 0 }, [flatCar(-TANK.halfWidth * 0.78, 0)]);
    expect(left.roll).toBeGreaterThan(0.05);
  });

  it('eases the drawn hull up instead of popping, and only moves tanks', () => {
    const ride = new TankRide();
    const tank = { id: 1, model: VehicleModel.Tank, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    const humvee = { ...tank, id: 2, model: VehicleModel.Humvee };
    const cars = [{ x: 0, z: 0, yaw: Math.PI / 2, crushed: true }];
    const a = [{ ...tank }, { ...humvee }];
    ride.apply(a, cars, 1 / 60);
    expect(a[0]!.y).toBeGreaterThan(0);
    expect(a[0]!.y).toBeLessThan(CRUSHED_TOP / 2);
    expect(a[1]!.y).toBe(0);
    let b = a;
    for (let i = 0; i < 60; i++) ride.apply((b = [{ ...tank }]), cars, 1 / 60);
    expect(b[0]!.y).toBeGreaterThan(CRUSHED_TOP * 0.9);
  });

  it('stands higher on a car that has not caved in yet, and drops as it gives way', () => {
    const across = { x: 0, z: 0, c: 1, s: 0, hw: 1.05, hl: 4 };
    const whole = rideOver({ x: 0, z: 0, yaw: Math.PI / 2 }, [{ ...across, cells: new Array(24).fill(0) }]);
    const half = rideOver({ x: 0, z: 0, yaw: Math.PI / 2 }, [{ ...across, cells: new Array(24).fill(0.75) }]);
    const mashed = rideOver({ x: 0, z: 0, yaw: Math.PI / 2 }, [{ ...across, cells: new Array(24).fill(1) }]);
    expect(whole.lift).toBeCloseTo(INTACT_TOP, 5);
    expect(half.lift).toBeLessThan(whole.lift);
    expect(half.lift).toBeGreaterThan(mashed.lift);
    expect(mashed.lift).toBeCloseTo(CRUSHED_TOP, 5);
  });

  it('pitches and rolls on each track: one corner up on the car tips the hull toward the others', () => {
    // A car under the front left of the hull only.
    const corner = rideOver({ x: 0, z: 0, yaw: 0 }, [{ x: -TANK.halfWidth * 0.83, z: -TANK.halfLength + 0.6, c: 1, s: 0, hw: 0.5, hl: 0.8, cells: new Array(24).fill(1) }]);
    expect(corner.lift).toBeCloseTo(CRUSHED_TOP / 4, 5);
    expect(corner.pitch).toBeLessThan(0);
    expect(corner.roll).toBeGreaterThan(0);
  });
});
