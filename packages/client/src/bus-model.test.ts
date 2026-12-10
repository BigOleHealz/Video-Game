import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BUS, BUS_AXLES, VehicleModel } from '@game/shared';
import { BUS_TYRE, busModel } from './bus-model';
import { ArmorView } from './armor-view';

describe('the shuttle bus model', () => {
  it('fills its box nose -Z, doors on the right, on six named hub pivots with the tyres on the road', () => {
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
    const { model, geometries } = busModel(material);
    const box = new THREE.Box3().setFromObject(model);
    // The tyres' facets reach to within a couple of centimetres of the road.
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(box.min.y).toBeLessThan(0.03);
    expect(box.max.y).toBeLessThan(BUS.halfHeight * 2 + 0.3);
    expect(box.min.x).toBeGreaterThan(-BUS.halfWidth - 0.1);
    expect(box.max.x).toBeLessThan(BUS.halfWidth + 0.1);
    expect(box.min.z).toBeGreaterThan(-BUS.halfLength - 0.2);
    expect(box.max.z).toBeLessThan(BUS.halfLength + 0.2);
    // The windscreen and the destination blind are at the nose (-Z): the yellow blind's vertices sit at the front.
    const body = model.getObjectByName('bus-body') as THREE.Mesh;
    const pos = body.geometry.getAttribute('position');
    const col = body.geometry.getAttribute('color');
    let blindZ = 0;
    for (let i = 0; i < pos.count; i++) if (col.getX(i) > 0.6 && col.getY(i) > 0.35 && col.getZ(i) < 0.1) blindZ = Math.min(blindZ, pos.getZ(i));
    expect(blindZ).toBeLessThan(-BUS.halfLength + 0.1);
    const hubs = ['Wh_FL', 'Wh_FR', 'Wh_ML', 'Wh_MR', 'Wh_RL', 'Wh_RR'].map((n) => model.getObjectByName(n)!);
    expect(hubs.every(Boolean)).toBe(true);
    expect(hubs.map((h) => h.position.z)).toEqual(BUS_AXLES.flatMap((z) => [z, z]));
    for (const h of hubs) {
      expect(h.position.y).toBe(BUS_TYRE);
      expect(Math.sign(h.position.x)).toBe(h.name.endsWith('L') ? -1 : 1);
    }
    for (const g of geometries) g.dispose();
    material.dispose();
  });

  it('is drawn by the armour view on its pivots, steering the front wheels, and frees everything', () => {
    const view = new ArmorView(null, new THREE.MeshBasicMaterial(), 0, false);
    const pose = { id: 35, model: VehicleModel.Bus, x: 10, y: 0, z: 5, yaw: 0, pitch: 0, roll: 0, speed: 5, spin: 0, wheel: 0.3 };
    view.update([pose], 0.1);
    const root = view.group.children[0]!;
    expect(root.name).toBe('bus');
    expect(root.getObjectByName('bus-body')).toBeTruthy();
    const front = root.getObjectByName('Wh_FL')!;
    const rear = root.getObjectByName('Wh_RL')!;
    // The front wheels turn about Y as well as rolling; the rear ones only roll.
    const yawOf = (o: THREE.Object3D): number => new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y;
    expect(yawOf(front)).toBeCloseTo(-0.3, 3);
    expect(yawOf(rear)).toBeCloseTo(0, 3);
    view.update([], 0.1);
    expect(view.count).toBe(0);
    view.dispose();
  });
});
