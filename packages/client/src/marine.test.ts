import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { boatSpec, VehicleModel, WATER_LEVEL } from '@game/shared';
import { hullCovers } from './water/hull-mask';
import { HULL_WATERLINE, POLICE_HULL, waterlineFootprint, wreckPose } from './marine';
import { sinkingHull } from './boat-wreck';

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

describe('wreckPose', () => {
  const spec = boatSpec({ model: VehicleModel.Paloma });
  const slope = (x: number) => -7 + 0.12 * x; // a seabed rising toward +x
  const flat = () => -6;

  it('never takes the keel below the seabed, at any moment of the sinking', () => {
    for (const [name, floor] of [['flat', flat], ['slope', (x: number) => slope(x)]] as const) {
      for (let i = 0; i <= 40; i++) {
        const p = wreckPose(sinkingHull(i / 40), spec, 0, 0, 0.7, floor);
        const o = new THREE.Object3D();
        o.position.set(0, WATER_LEVEL - p.drop, 0);
        o.rotateY(0.7);
        o.rotateX(-p.trim);
        o.rotateZ(p.list);
        o.updateMatrix();
        for (const [lx, lz] of [[0, 0], [spec.halfWidth * 0.8, spec.halfLength * 0.8], [-spec.halfWidth * 0.8, -spec.halfLength * 0.8]] as const) {
          const w = new THREE.Vector3(lx, spec.keel - WATER_LEVEL, lz).applyMatrix4(o.matrix);
          expect(w.y, `${name} t=${i / 40}`).toBeGreaterThanOrEqual(floor(w.x) - 0.06);
        }
      }
    }
  });

  it('comes to rest on the bottom, lying along the slope, and stays put', () => {
    const a = wreckPose(sinkingHull(1), spec, 0, 0, 0, (x) => slope(x));
    const b = wreckPose(sinkingHull(5), spec, 0, 0, 0, (x) => slope(x));
    expect(b).toEqual(a);
    expect(a.settled).toBeCloseTo(1, 5);
    // The bow (-Z) is on level ground across x, so it lies level front to back.
    expect(Math.abs(a.trim)).toBeLessThan(0.05);
    expect(a.drop).toBeLessThan(7);
  });

  it('goes down monotonically and stops short of the old fixed depth in shallow water', () => {
    let last = 0;
    for (let i = 0; i <= 30; i++) {
      const d = wreckPose(sinkingHull(i / 30), spec, 0, 0, 0, () => -3).drop;
      expect(d).toBeGreaterThanOrEqual(last - 1e-9);
      last = d;
    }
    expect(last).toBeLessThan(3);
  });
});
