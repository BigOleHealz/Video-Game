import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { AssetLibrary } from './assets';
import type { CarPose } from './car-fleet';
import { POLICE_STYLE, STYLES, styleFor } from './car-styles';
import { DriversView } from './drivers-view';
import { fitToRoof, headRise, HEADROOM, leanBody, MAX_LEAN, seatBody } from './seated-pose';

/** A bare Rocketbox-shaped skeleton: pelvis, a spine of `torso` metres to the head bone, standing with its feet at y = 0. */
function skeleton(torso: number): THREE.Group {
  const model = new THREE.Group();
  const bone = (name: string, parent: THREE.Object3D, y: number): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(0, y, 0);
    parent.add(o);
    return o;
  };
  const pelvis = bone('Bip01_Pelvis', model, 0.95);
  const spine = bone('Bip01_Spine', pelvis, 0.1);
  const mid = bone('Bip01_Spine1', spine, torso * 0.5);
  bone('Bip01_Head', mid, torso * 0.5);
  return model;
}

describe('seated pose', () => {
  it('measures the head from the hip in the body\'s own frame, wherever it is put', () => {
    const model = skeleton(0.6);
    const hip = seatBody(model)!;
    const rise = headRise(model, hip);
    expect(rise).toBeGreaterThan(0.4);
    model.scale.setScalar(0.8);
    model.position.set(3, 1, -2);
    model.updateMatrixWorld(true);
    expect(headRise(model, hip)).toBeCloseTo(rise, 4);
  });

  it('leans a body further back to lower its head, and back again, with the hip fixed', () => {
    const model = skeleton(0.6);
    const hip = seatBody(model)!;
    const upright = headRise(model, hip);
    leanBody(model, 0.4);
    const leaned = headRise(model, hip);
    expect(leaned).toBeLessThan(upright - 0.04);
    leanBody(model, 0);
    expect(headRise(model, hip)).toBeCloseTo(upright, 4);
  });

  it('shrinks a body only as far as it must, and never past the floor', () => {
    expect(fitToRoof(0.4, 0.7, 1.5)).toBe(1);
    expect(fitToRoof(0.4, 1, 1.3)).toBeCloseTo(0.86, 2);
    expect(fitToRoof(0.2, 2, 1)).toBe(0.8);
  });
});

describe('seated heads against each car\'s roof', () => {
  for (const style of [...STYLES, POLICE_STYLE]) {
    // Pelvis to head bone: the street cast's run from about 0.6 m to 0.7 (0.5 and 0.6 here, past the spine bone's 0.1).
    for (const torso of [0.5, 0.6]) {
      it(`a ${torso} m torso in the ${style.id} keeps its head under the roof`, async () => {
        const assets = { has: () => true, instantiate: async () => skeleton(torso) } as unknown as AssetLibrary;
        // The headliner over the driver's seat (the fleet's roof top is the outside of the roof, or a pickup's light bar).
        const roof = style.cabin.roof;
        const view = new DriversView(assets, new THREE.MeshBasicMaterial(), 2, 60, 3, 0, (_c, out) => out.identity(), STYLES.length, () => Infinity);
        const police = style === POLICE_STYLE;
        const car: CarPose = { id: style.id === 'cheetah' ? 1 : 77, x: 0, y: 0, z: 0, yaw: 0, wrecked: false, occupant: 1, police };
        // Pick an id whose style is this one.
        let id = car.id;
        for (let i = 2; i < 5000 && styleFor(id, police, STYLES.length).id !== style.id; i++) id = i;
        view.update([{ ...car, id }], camera);
        await new Promise((r) => setTimeout(r, 0));
        view.update([{ ...car, id }], camera);
        const root = view.group.children[0]!;
        const body = root.children[0]!;
        body.updateMatrixWorld(true);
        const head = body.getObjectByName('Bip01_Head')!;
        const top = head.getWorldPosition(new THREE.Vector3()).y + 0.2 * body.scale.x;
        // Leaning and, past that, shrinking get a head under the headliner.
        expect(top).toBeLessThanOrEqual(roof - HEADROOM + 0.005);
        expect(MAX_LEAN).toBeGreaterThan(0);
        view.dispose();
      });
    }
  }
});

const camera = new THREE.PerspectiveCamera();
