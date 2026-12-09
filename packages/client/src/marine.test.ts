import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { boatSpec, SUB_DOME, SUB_SCALE, VehicleModel, WATER_LEVEL, type VehicleSnapshot } from '@game/shared';
import { hullCovers } from './water/hull-mask';
import { HULL_WATERLINE, Marine, POLICE_HULL, SIGHT_FREE, SUB_DOME_WATERLINE, waterlineFootprint, wreckPose } from './marine';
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

describe('the surfaced sub’s cut-out', () => {
  const at = { x: -12, z: 30, yaw: 2.1 };
  /** A point in the hull frame (right, astern) at this pose. */
  const p = (right: number, astern: number) => [at.x + Math.cos(at.yaw) * right + Math.sin(at.yaw) * astern, at.z - Math.sin(at.yaw) * right + Math.cos(at.yaw) * astern] as const;
  const hull = waterlineFootprint({ ...at, model: VehicleModel.Sub });

  it('stays under the hull’s dry top, so its submerged flanks never show dry through the sea', () => {
    // Measured off the drawn model: its top is out of the water across ±1.45 m from z -3 to +3, narrowing past that.
    expect(hullCovers(hull, ...p(0, 0))).toBe(true);
    expect(hullCovers(hull, ...p(1.3, 2.5))).toBe(true);
    // The stern quarters (only ±0.7 m of top out at z 3.4) and the cage alongside are left to the sea.
    expect(hullCovers(hull, ...p(1, 3.4))).toBe(false);
    expect(hullCovers(hull, ...p(0, 3.6))).toBe(false);
    expect(hullCovers(hull, ...p(1.6, 0))).toBe(false);
  });

  it('keeps the bow dome dry inside its glass, and nothing of the sea round it', () => {
    const d = SUB_DOME_WATERLINE;
    const dome = { x: at.x + Math.sin(at.yaw) * d.centre, z: at.z + Math.cos(at.yaw) * d.centre, yaw: at.yaw, halfLength: d.halfLength, halfWidth: d.halfWidth };
    // The dome's glass sphere (sub-parts.ts: radius 0.69 at 1.15 up the 1x model) cut by the waterline.
    const r = Math.sqrt((0.69 * SUB_SCALE) ** 2 - SUB_DOME.y ** 2);
    let inside = 0;
    for (let right = -1.2; right <= 1.2; right += 0.02) {
      for (let astern = SUB_DOME.z - 1.2; astern <= SUB_DOME.z + 1.2; astern += 0.02) {
        if (!hullCovers(dome, ...p(right, astern))) continue;
        inside++;
        expect(Math.hypot(right, astern - SUB_DOME.z), `${right}, ${astern}`).toBeLessThan(r - 0.02);
      }
    }
    // Most of the glass's half ahead of the hull is kept dry.
    expect(hullCovers(dome, ...p(0, SUB_DOME.z - 0.6))).toBe(true);
    expect(hullCovers(dome, ...p(0.5, SUB_DOME.z - 0.2))).toBe(true);
    expect(inside).toBeGreaterThan(1500);
  });
});

describe('Marine.waterlines', () => {
  const boat = (model: number, y = WATER_LEVEL): VehicleSnapshot => ({
    id: 7, x: 3, y, z: -4, yaw: 0.3, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 100, wrecked: false, model, occupant: 0, police: false, siren: false, fuel: 1,
  });

  it('cuts nothing out of the sea until the hull has really drawn, so its shape never flashes on the water while it loads', () => {
    const marine = new Marine(null, 0, new THREE.MeshBasicNodeMaterial());
    let drawn = false;
    marine.isDrawn = () => drawn;
    const v = boat(VehicleModel.Speedboat);
    marine.update([v], 1 / 60, { x: 0, z: 0 });
    expect(marine.waterlines(v)).toEqual([]);
    drawn = true;
    expect(marine.waterlines(v)).toHaveLength(1);
    // Once drawn, it stays (a mesh out of the view later isn't redrawn every frame).
    drawn = false;
    expect(marine.waterlines(v)).toHaveLength(1);
    marine.dispose();
  });

  it('gives a surfaced sub its hull and dome, and drops the dome as it goes under', () => {
    const marine = new Marine(null, 0, new THREE.MeshBasicNodeMaterial());
    const v = boat(VehicleModel.Sub);
    marine.update([v], 1 / 60, { x: 0, z: 0 });
    expect(marine.waterlines(v)).toHaveLength(2);
    const diving = { ...v, y: WATER_LEVEL - 0.4 };
    expect(marine.waterlines(diving)).toHaveLength(1);
    marine.dispose();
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

describe('Marine model loading', () => {
  const cruiser = (x: number, wrecked = false): VehicleSnapshot => ({
    id: 9, x, y: WATER_LEVEL, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 100, wrecked, model: VehicleModel.Paloma, occupant: 0, police: false, siren: false, fuel: 1,
  });
  /** An asset library that records each LOD asked for and never resolves (nothing here needs the model). */
  const library = () => {
    const asked: number[] = [];
    const assets = { has: () => true, lods: () => 4, instantiate: (_id: string, lod: number) => (asked.push(lod), new Promise(() => {})) };
    return { asked, assets: assets as unknown as ConstructorParameters<typeof Marine>[0] };
  };

  it('fetches only the far LOD for a cruiser in sight but past the far range, and the near one once it closes in', () => {
    const { asked, assets } = library();
    const marine = new Marine(assets, 2, new THREE.MeshBasicNodeMaterial(), undefined, false, 70);
    marine.drawDistance = 320;
    // Moored ~420 m off (the marina from spawn): in loading range, far past where the near LOD is drawn.
    marine.update([cruiser(420)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([3]);
    marine.update([cruiser(150)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([3, 2]);
    marine.dispose();
  });

  it('fetches only the near LOD for cruisers moored close by (the two at the spawn dock)', () => {
    const { asked, assets } = library();
    const marine = new Marine(assets, 2, new THREE.MeshBasicNodeMaterial(), undefined, false, 70);
    marine.drawDistance = 320;
    marine.update([cruiser(45)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([2]);
    marine.dispose();
  });

  it('fetches only the far LOD for cruisers moored close by but out of sight, and the near one once in sight', () => {
    const { asked, assets } = library();
    const marine = new Marine(assets, 2, new THREE.MeshBasicNodeMaterial(), undefined, false, 70);
    marine.drawDistance = 320;
    let looking = false;
    marine.inSight = () => looking;
    // Behind the camera at the spawn: the far LOD stands in.
    marine.update([cruiser(45)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([3]);
    looking = true;
    marine.update([cruiser(45)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([3, 2]);
    marine.dispose();
  });

  it('fetches the near LOD for a cruiser right by the viewer, in sight or not', () => {
    const { asked, assets } = library();
    const marine = new Marine(assets, 2, new THREE.MeshBasicNodeMaterial(), undefined, false, 70);
    marine.drawDistance = 320;
    marine.inSight = () => false;
    marine.update([cruiser(SIGHT_FREE - 5)], 1 / 60, { x: 0, z: 0 });
    expect(asked).toEqual([2]);
    marine.dispose();
  });

  it('fetches the near LOD for a far wreck (its breakup splits from it)', () => {
    const { asked, assets } = library();
    const marine = new Marine(assets, 2, new THREE.MeshBasicNodeMaterial(), undefined, false, 70);
    marine.drawDistance = 320;
    marine.update([cruiser(420, true)], 1 / 60, { x: 0, z: 0 });
    expect(asked.sort()).toEqual([2, 3]);
    marine.dispose();
  });
});
