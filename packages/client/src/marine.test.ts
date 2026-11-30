import { describe, expect, it } from 'vitest';
import { boatSpec, VehicleModel } from '@game/shared';
import { hullCovers } from './water/hull-mask';
import { HULL_WATERLINE, POLICE_HULL, waterlineFootprint } from './marine';

describe('the water mask follows each hull drawing’s waterline', () => {
  it('is narrower than the collision box for every hull, so no hole shows the seabed beside it', () => {
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib]) {
      expect(HULL_WATERLINE[model]!.halfWidth, `model ${model}`).toBeLessThanOrEqual(boatSpec({ model }).halfWidth);
    }
    // The police RHIB sails on the cruiser's spec: its mask was the cruiser's box, a pale square round its stern.
    expect(HULL_WATERLINE[POLICE_HULL]!.halfWidth).toBeLessThan(1);
    expect(waterlineFootprint({ x: 0, z: 0, yaw: 0, police: true }).halfWidth).toBe(HULL_WATERLINE[POLICE_HULL]!.halfWidth);
  });

  it('keeps the water off the cruiser’s aft deck but not off the sea round its bow', () => {
    const at = { x: 20, z: 5, yaw: 0.7 };
    const f = waterlineFootprint({ ...at, model: VehicleModel.Paloma });
    // A point in the hull frame (right, astern) at this pose.
    const p = (right: number, astern: number) => [at.x + Math.cos(at.yaw) * right + Math.sin(at.yaw) * astern, at.z - Math.sin(at.yaw) * right + Math.cos(at.yaw) * astern] as const;
    expect(hullCovers(f, ...p(0, 4.5))).toBe(true);
    expect(hullCovers(f, ...p(0.9, 3))).toBe(true);
    // Ahead of the stem (z -4.38 at the waterline), and outside the 1.26 m waterline beam amidships.
    expect(hullCovers(f, ...p(0, -4.6))).toBe(false);
    expect(hullCovers(f, ...p(0.6, -3.6))).toBe(false);
    expect(hullCovers(f, ...p(1.3, 0))).toBe(false);
  });
});
