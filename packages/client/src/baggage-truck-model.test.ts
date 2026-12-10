import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BAGGAGE_LOAD, BAGGAGE_TRUCK, VehicleModel } from '@game/shared';
import { BAGGAGE_TYRE, baggageTruckModel } from './baggage-truck-model';
import { ArmorView } from './armor-view';
import { BaggageDropsView, LOOSE_BAG_LIFE, MAX_LOOSE_BAGS } from './baggage-drops-view';

const pose = (bags: number, over: Partial<{ x: number; speed: number; yaw: number }> = {}) => ({ id: 37, model: VehicleModel.BaggageTruck, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, spin: 0, wheel: 0, bags, ...over });

describe('the baggage truck model', () => {
  it('fills its box on four named hub pivots, tyres on the road', () => {
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
    const { model, geometries } = baggageTruckModel(material);
    const box = new THREE.Box3().setFromObject(model);
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(box.min.y).toBeLessThan(0.03);
    expect(box.max.y).toBeLessThan(BAGGAGE_TRUCK.halfHeight * 2 + 0.2);
    expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(BAGGAGE_TRUCK.halfWidth + 0.1);
    expect(Math.max(-box.min.z, box.max.z)).toBeLessThan(BAGGAGE_TRUCK.halfLength + 0.15);
    for (const n of ['Wh_FL', 'Wh_FR', 'Wh_RL', 'Wh_RR']) expect(model.getObjectByName(n)!.position.y).toBe(BAGGAGE_TYRE);
    expect(model.getObjectByName('Wh_FL')!.position.z).toBeLessThan(model.getObjectByName('Wh_RL')!.position.z);
    for (const g of geometries) g.dispose();
    material.dispose();
  });

  it('is drawn by the armour view with as many suitcases on its bed as it carries', () => {
    const view = new ArmorView(null, new THREE.MeshBasicMaterial(), 0, false);
    view.update([pose(BAGGAGE_LOAD)], 0.1);
    const root = view.group.children[0]!;
    expect(root.name).toBe('baggage');
    const load = root.getObjectByName('baggage-load') as THREE.InstancedMesh;
    expect(load.count).toBe(BAGGAGE_LOAD);
    view.update([pose(5)], 0.1);
    expect(load.count).toBe(5);
    view.update([], 0.1);
    expect(view.count).toBe(0);
    view.dispose();
  });
});

describe('the loose bags', () => {
  it('throws off the bags a truck loses, lands them flat beside its path, and clears them after a while', () => {
    const drops = new BaggageDropsView(false);
    drops.update([pose(12, { speed: 8 })], 1 / 60);
    expect(drops.count).toBe(0);
    drops.update([pose(10, { speed: 8 })], 1 / 60);
    expect(drops.count).toBe(2);
    for (let i = 0; i < 300; i++) drops.update([pose(10, { speed: 8 })], 1 / 60);
    for (const i of [0, 1]) {
      const b = drops.at(i)!;
      expect(b.landed).toBe(true);
      expect(b.y).toBeCloseTo(0.15, 3);
      // Nose -Z at yaw 0: carried on forward, and out to their own side.
      expect(b.z).toBeLessThan(-2);
      expect(Math.abs(b.x)).toBeGreaterThan(0.5);
    }
    // A reload adds none; the next loss throws only what went.
    drops.update([pose(12)], 1 / 60);
    drops.update([pose(11)], 1 / 60);
    expect(drops.count).toBe(3);
    for (let t = 0; t < LOOSE_BAG_LIFE + 1; t += 0.1) drops.update([pose(11)], 0.1);
    expect(drops.count).toBe(0);
    drops.dispose();
  });

  it('keeps at most its cap, the oldest going first, and forgets a truck that leaves view', () => {
    const drops = new BaggageDropsView(false);
    for (let n = 0; n < 6; n++) {
      drops.update([pose(12)], 0.01);
      drops.update([pose(0)], 0.01);
    }
    expect(drops.count).toBe(MAX_LOOSE_BAGS);
    drops.update([], 0.01);
    // Back in view with fewer bags than when it left: no throw for what went out of sight.
    drops.update([pose(3)], 0.01);
    expect(drops.count).toBe(MAX_LOOSE_BAGS);
    drops.dispose();
  });
});
