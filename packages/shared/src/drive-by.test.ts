import { describe, expect, it } from 'vitest';
import { AIM_HEIGHT, aimRay } from './combat';
import { DRIVE_BY_BLIND, driveByClear, driveByRay, vehicleEye } from './drive-by';
import { VehicleModel } from './boat';

describe('drive-by', () => {
  it('shoots anywhere but through the windscreen, across the +-180 seam too', () => {
    expect(driveByClear(0, 0)).toBe(false);
    expect(driveByClear(0, DRIVE_BY_BLIND * 0.9)).toBe(false);
    expect(driveByClear(0, Math.PI / 2)).toBe(true);
    expect(driveByClear(0, -Math.PI / 2)).toBe(true);
    expect(driveByClear(0, Math.PI)).toBe(true);
    expect(driveByClear(Math.PI - 0.1, -Math.PI + 0.1)).toBe(false);
    expect(driveByRay(0, 0, 0, { yaw: 0 }, 0.1, 0)).toBeNull();
  });

  it('starts from the height the camera aims over, so the crosshair is on the shot', () => {
    const r = driveByRay(3, 0.2, -4, { yaw: 0 }, Math.PI / 2, 0.3)!;
    expect(r).toEqual(aimRay(3, 0.2 + vehicleEye({}) - AIM_HEIGHT, -4, Math.PI / 2, 0.3, AIM_HEIGHT, false, 0));
    expect(r.oy).toBeCloseTo(0.2 + 1.2, 6);
    // Regression (#781): the car camera orbits the vehicle's centre, with no shoulder offset, so the ray must pass
    // through any point of the camera's line (here 6 m behind the orbit point), not run 0.55 m beside it.
    for (const yaw of [0.7, 2.2, -1.4]) {
      const q = driveByRay(10, 0, 20, { yaw: 0 }, yaw, -0.2)!;
      const back = -6;
      const cam = [q.ox + q.dx * back, q.oy + q.dy * back, q.oz + q.dz * back];
      const ahead = [cam[0]! + q.dx * 40, cam[1]! + q.dy * 40, cam[2]! + q.dz * 40];
      const hit = [q.ox + q.dx * 34, q.oy + q.dy * 34, q.oz + q.dz * 34];
      expect(Math.hypot(ahead[0]! - hit[0]!, ahead[1]! - hit[1]!, ahead[2]! - hit[2]!)).toBeLessThan(1e-9);
      expect(Math.hypot(q.ox - 10, q.oz - 20)).toBeLessThan(1e-9);
    }
    // A boat's helm stands higher than a car's roofline.
    expect(vehicleEye({ model: VehicleModel.Paloma })).toBeGreaterThan(vehicleEye({}));
  });
});
