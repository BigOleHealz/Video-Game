import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { createVehicle } from './vehicle';
import { VehicleModel } from './boat';
import { armorFactor, isArmor, shoveFactor } from './armor';
import { carSpec, landShape } from './vehicle';
import {
  HIMARS,
  HIMARS_GRAVITY,
  HIMARS_MAX_RANGE,
  HIMARS_MIN_RANGE,
  HIMARS_PITCH_FAR,
  HIMARS_PITCH_NEAR,
  HIMARS_SPEC,
  HIMARS_SPEEDS,
  himarsElevation,
  himarsRange,
  himarsShot,
  POD_CLEAR,
  POD_HINGE,
  POD_LENGTH,
  POD_MAX,
  POD_RAISE_RATE,
  podAim,
  podLaid,
  podUp,
  stepPod,
  tubeMouth,
  type PodInput,
} from './himars';

const truck = () => {
  const v = createVehicle(1, 0, 0, 0);
  v.model = VehicleModel.Himars;
  v.turret = 0;
  v.gun = 0;
  return v;
};
const run = (v: ReturnType<typeof truck>, input: PodInput, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) stepPod(v, input, TICK_DT);
  return v;
};

describe('HIMARS truck', () => {
  it('is a heavy armoured truck on the car path: its own box, spec and armour', () => {
    const v = truck();
    expect(isArmor(v)).toBe(true);
    expect(landShape(v)).toBe(HIMARS);
    expect(carSpec(v)).toBe(HIMARS_SPEC);
    expect(HIMARS_SPEC.mass).toBeGreaterThan(10000);
    expect(armorFactor(v, 'bullet')).toBeLessThan(0.5);
    expect(armorFactor(v, 'blast')).toBeGreaterThan(0);
    expect(shoveFactor(v)).toBeLessThan(0.5);
  });
});

describe('HIMARS pod', () => {
  it('raises toward the elevation asked for at its rate, and only traverses once it clears the cab', () => {
    const v = truck();
    const input = { deploy: true, aimYaw: Math.PI / 2, elevation: 1 };
    run(v, input, 1);
    expect(v.gun).toBeCloseTo(POD_RAISE_RATE, 3);
    // Not clear of the cab yet: still pointing over the nose.
    expect(v.turret).toBe(0);
    run(v, input, 20);
    expect(v.gun).toBeCloseTo(1, 6);
    expect(v.turret).toBeCloseTo(Math.PI / 2, 6);
    expect(podLaid(v, Math.PI / 2, 1)).toBe(true);
    expect(podAim(v).yaw).toBeCloseTo(Math.PI / 2, 6);
  });

  it('keeps inside its limits', () => {
    const v = run(truck(), { deploy: true, aimYaw: 0, elevation: 3 }, 30);
    expect(v.gun).toBe(POD_MAX);
    const low = run(truck(), { deploy: true, aimYaw: 0, elevation: 0.05 }, 30);
    // Laid at least clear of the cab, never flat over it.
    expect(low.gun).toBe(POD_CLEAR);
  });

  it('swings home before it lowers, and ends flat and stowed', () => {
    const v = run(truck(), { deploy: true, aimYaw: 2.5, elevation: 1 }, 30);
    const stow = { deploy: false, aimYaw: 0, elevation: 0 };
    run(v, stow, 1);
    // Still up while it comes round.
    expect(v.gun).toBeCloseTo(1, 6);
    expect(Math.abs(v.turret!)).toBeLessThan(2.5);
    for (let i = 0; i < 2000 && podUp(v); i++) {
      stepPod(v, stow, TICK_DT);
      // Below the cab's clearance it's always pointing home.
      if (v.gun! < POD_CLEAR - 1e-6) expect(v.turret).toBe(0);
    }
    expect(v.gun).toBe(0);
    expect(v.turret).toBe(0);
  });

  it('puts the tubes\' mouths at the pod\'s front face, along its axis', () => {
    const v = truck();
    v.x = 5;
    v.z = 7;
    // Stowed: over the cab end of the pod, pointing straight ahead.
    const flat = tubeMouth(v, 1);
    expect(flat.dz).toBeCloseTo(-1, 6);
    expect(flat.z).toBeCloseTo(7 + POD_HINGE.z - POD_LENGTH, 6);
    expect(flat.x).toBeCloseTo(5, 6);
    // Raised: the mouth rises the pod's length along the elevation from the hinge, and points up.
    v.gun = 1;
    const up = tubeMouth(v, 4);
    expect(up.dy).toBeCloseTo(Math.sin(1), 6);
    const hinge = { y: POD_HINGE.y, z: 7 + POD_HINGE.z };
    expect(Math.hypot(up.y - hinge.y, up.z - hinge.z)).toBeGreaterThan(POD_LENGTH);
    expect(up.y).toBeGreaterThan(POD_HINGE.y + POD_LENGTH * Math.sin(1));
    // Traversed to the right (turret -π/2) at a moderate elevation: the pod points +X, its mouths out past the right side.
    v.turret = -Math.PI / 2;
    v.gun = 0.5;
    const right = tubeMouth(v, 1);
    expect(right.dx).toBeCloseTo(Math.cos(0.5), 6);
    expect(right.x).toBeGreaterThan(5);
  });
});

describe('HIMARS reach', () => {
  it('maps the view pitch to its range, closest to farthest', () => {
    expect(himarsRange(HIMARS_PITCH_NEAR - 1)).toBeCloseTo(HIMARS_MIN_RANGE, 6);
    expect(himarsRange(HIMARS_PITCH_FAR + 1)).toBeCloseTo(HIMARS_MAX_RANGE, 6);
    expect(himarsRange(0)).toBeGreaterThan(himarsRange(-0.3));
  });

  it('lands a high-angle shot on the spot at every range, inside the pod\'s limits', () => {
    for (const range of [HIMARS_MIN_RANGE, 120, 200, 350, HIMARS_MAX_RANGE]) {
      for (const h of [-6, 0, 8]) {
        const shot = himarsShot(4, range, 4 + h);
        expect(shot.pitch).toBeGreaterThanOrEqual(Math.PI / 4 - 1e-9);
        expect(shot.pitch).toBeLessThanOrEqual(POD_MAX + 1e-9);
        // Fly it: at the flight time it's `range` out and at the target's height.
        const v = HIMARS_SPEEDS[shot.motor]!;
        const t = shot.flight;
        expect(v * Math.cos(shot.pitch) * t).toBeCloseTo(range, 3);
        expect(v * Math.sin(shot.pitch) * t - 0.5 * HIMARS_GRAVITY * t * t).toBeCloseTo(h, 3);
      }
    }
  });

  it('uses the short motor close in and the long one far out, coming down steeply', () => {
    expect(himarsShot(0, 100, 0).motor).toBe(0);
    expect(himarsShot(0, 450, 0).motor).toBe(2);
    expect(himarsElevation(HIMARS_PITCH_NEAR)).toBeGreaterThan(1.2);
  });

  it('lobs every salvo steeply (60 degrees or more) out to 450 m, so it clears the buildings round the truck', () => {
    for (let r = 70; r <= 450; r += 10) expect(himarsShot(0, r, 0).pitch, `${r} m`).toBeGreaterThanOrEqual((60 * Math.PI) / 180 - 1e-9);
  });
});
