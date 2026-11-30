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
    expect(r).toEqual(aimRay(3, 0.2 + vehicleEye({}) - AIM_HEIGHT, -4, Math.PI / 2, 0.3));
    expect(r.oy).toBeCloseTo(0.2 + 1.2, 6);
    // A boat's helm stands higher than a car's roofline.
    expect(vehicleEye({ model: VehicleModel.Paloma })).toBeGreaterThan(vehicleEye({}));
  });
});
