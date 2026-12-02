import { describe, expect, it } from 'vitest';
import { aimRay, AIM_HEIGHT, BODY_TOP, CAMERA_DISTANCE, HEAD_Y, rayCapsule, raySphere, SHOULDER_OFFSET, SIGHT_EYE_FORWARD, SIGHT_EYE_LIFT, SIGHT_EYE_RIGHT, sightsAtEye, traceTargets, Weapon, WEAPONS, type Ray } from './combat';

const ray = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): Ray => {
  const n = Math.hypot(dx, dy, dz);
  return { ox, oy, oz, dx: dx / n, dy: dy / n, dz: dz / n };
};

describe('hitscan geometry', () => {
  it('hits spheres and upright capsules at the right distance, and misses beside them', () => {
    expect(raySphere(ray(0, 0, 0, 0, 0, -1), 0, 0, -10, 1)).toBeCloseTo(9);
    expect(raySphere(ray(0, 0, 0, 0, 0, -1), 2, 0, -10, 1)).toBeNull();
    expect(raySphere(ray(0, 0, 0, 0, 0, 1), 0, 0, -10, 1)).toBeNull();
    // Side on, at mid height: the cylinder.
    expect(rayCapsule(ray(-10, 1, 0, 1, 0, 0), 0, 0.3, 1.1, 0, 0.35)).toBeCloseTo(9.65);
    // Straight down onto the top cap.
    expect(rayCapsule(ray(0, 5, 0, 0, -1, 0), 0, 0.3, 1.1, 0, 0.35)).toBeCloseTo(5 - 1.45);
    // Over the top of it.
    expect(rayCapsule(ray(-10, 1.6, 0, 1, 0, 0), 0, 0.3, 1.1, 0, 0.35)).toBeNull();
  });

  it('prefers the nearest player, and tells head from body', () => {
    const targets = [{ id: 2, x: 0, y: 0, z: -20 }, { id: 3, x: 0, y: 0, z: -10 }];
    expect(traceTargets(ray(0, 1, 0, 0, 0, -1), targets, 100)).toMatchObject({ id: 3, head: false });
    expect(traceTargets(ray(0, HEAD_Y, 0, 0, 0, -1), targets, 100)).toMatchObject({ id: 3, head: true });
    expect(traceTargets(ray(0, 1, 0, 0, 0, -1), targets, 9)).toBeNull();
    expect(traceTargets(ray(0, HEAD_Y + 0.2, 0, 0, 0, -1), targets, 100)).toBeNull();
    // Between body and head there is no gap: the neck counts as body.
    expect(traceTargets(ray(0, BODY_TOP + 0.3, 0, 0, 0, -1), targets, 100)).toMatchObject({ id: 3 });
  });

  it('aims along the camera forward from the point it orbits, so shots land on the crosshair', () => {
    const yaw = 0.7;
    const pitch = -0.2;
    const r = aimRay(10, 0, 5, yaw, pitch);
    // The camera sits CAMERA_DISTANCE behind that point, as the client places it.
    const cam = { x: r.ox + Math.sin(yaw) * Math.cos(pitch) * CAMERA_DISTANCE, y: r.oy - Math.sin(pitch) * CAMERA_DISTANCE, z: r.oz + Math.cos(yaw) * Math.cos(pitch) * CAMERA_DISTANCE };
    const fx = r.ox - cam.x;
    const fy = r.oy - cam.y;
    const fz = r.oz - cam.z;
    const n = Math.hypot(fx, fy, fz);
    expect(fx / n).toBeCloseTo(r.dx, 9);
    expect(fy / n).toBeCloseTo(r.dy, 9);
    expect(fz / n).toBeCloseTo(r.dz, 9);
    expect(Math.hypot(r.dx, r.dy, r.dz)).toBeCloseTo(1, 9);
    // Over the right shoulder: facing yaw, right is (cos yaw, -sin yaw).
    expect(Math.hypot(r.ox - 10, r.oz - 5)).toBeCloseTo(SHOULDER_OFFSET, 9);
  });

  it('aims down the sights from the eye, along the same view', () => {
    const yaw = 0.7;
    const pitch = 0.15;
    const hip = aimRay(10, 0, 5, yaw, pitch);
    const eye = aimRay(10, 0, 5, yaw, pitch, AIM_HEIGHT, true);
    expect([eye.dx, eye.dy, eye.dz]).toEqual([hip.dx, hip.dy, hip.dz]);
    // Right of centre by SIGHT_EYE_RIGHT and ahead by SIGHT_EYE_FORWARD in the facing's frame (right (cos, -sin), forward (-sin, -cos)).
    const ox = eye.ox - 10;
    const oz = eye.oz - 5;
    expect(ox * Math.cos(yaw) - oz * Math.sin(yaw)).toBeCloseTo(SIGHT_EYE_RIGHT, 9);
    expect(-ox * Math.sin(yaw) - oz * Math.cos(yaw)).toBeCloseTo(SIGHT_EYE_FORWARD, 9);
    expect(eye.oy).toBeCloseTo(AIM_HEIGHT + SIGHT_EYE_LIFT, 9);
  });

  it('gives every gun, the launcher and the flamethrower a way to aim, and no melee weapon, charge or throwable', () => {
    for (const w of WEAPONS) expect(!!w.ads).toBe(w.kind !== 'melee' && w.kind !== 'charge' && w.kind !== 'throw' && w.kind !== 'drone');
    // Nothing to look through on either: the camera comes in over the shoulder.
    expect(WEAPONS[Weapon.Launcher]!.ads!.view).toBe('shoulder');
    expect(WEAPONS[Weapon.Flamethrower]!.ads!.view).toBe('shoulder');
    expect(sightsAtEye(Weapon.Flamethrower)).toBe(false);
    expect(sightsAtEye(Weapon.Carbine)).toBe(true);
    expect(sightsAtEye(Weapon.Rifle)).toBe(true);
    expect(sightsAtEye(Weapon.Bat)).toBe(false);
    expect(WEAPONS[Weapon.Rifle]!.ads!.view).toBe('scope');
  });
});
