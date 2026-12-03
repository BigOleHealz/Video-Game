import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { JetWingView, turbineLook, wingGeometry, wingSkin, WING } from './jet-wing-view';

/** Mean normal of the faces whose centre is above (top) or below the chord line, at mid-chord, on one half. */
function meanNormal(g: THREE.BufferGeometry, right: boolean, top: boolean): THREE.Vector3 {
  const p = g.attributes.position!;
  const idx = g.index!;
  const sum = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(p, idx.getX(i));
    b.fromBufferAttribute(p, idx.getX(i + 1));
    c.fromBufferAttribute(p, idx.getX(i + 2));
    const cx = (a.x + b.x + c.x) / 3;
    const cz = (a.z + b.z + c.z) / 3;
    if (right !== cx > 0.05 || Math.abs(cx) < 0.05) continue;
    if (top ? cz < 0.03 : cz > -0.006) continue;
    sum.add(new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)));
  }
  return sum.normalize();
}

describe('jet wing geometry', () => {
  it('faces out: the top skin up and the bottom down on both halves', () => {
    for (const [from, to, right] of [[0, 1, true], [-1, 0, false]] as const) {
      const g = wingSkin(from, to);
      expect(meanNormal(g, right, true).z).toBeGreaterThan(0.8);
      expect(meanNormal(g, right, false).z).toBeLessThan(-0.8);
      g.dispose();
    }
  });
  it('spans 2 m and stays within the triangle budget, with position, normal and uv only', () => {
    const parts = wingGeometry();
    let tris = 0;
    const box = new THREE.Box3();
    for (const g of Object.values(parts)) {
      tris += (g.index ? g.index.count : g.attributes.position!.count) / 3;
      expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    expect(box.max.x - box.min.x).toBeCloseTo(WING.span, 1);
    expect(tris).toBeLessThan(8000);
    for (const g of Object.values(parts)) g.dispose();
  });
  it('lights the turbines by throttle and hides them when off', () => {
    expect(turbineLook(1, false).visible).toBe(false);
    expect(turbineLook(0, true).length).toBeLessThan(turbineLook(1, true).length);
  });

  it('puts the wing on once the body has bones, though it was first seen as a capsule (the model loads late)', () => {
    const view = new JetWingView(false);
    const avatar = new THREE.Group();
    const look = { running: true, throttle: 0.6 };
    view.update(1, avatar, true, look);
    const wing = avatar.getObjectByName('jet-wing')!;
    expect(wing.visible).toBe(false);
    // The model arrives: a skeleton with the bones the wing rides on.
    let parent: THREE.Object3D = new THREE.Group();
    avatar.add(parent);
    for (const [name, y] of [['Bip01_Pelvis', 1], ['Bip01_Spine2', 1.3], ['Bip01_Neck', 1.5], ['Bip01_Head', 1.6]] as const) {
      const b = new THREE.Bone();
      b.name = name;
      b.position.y = y - (parent instanceof THREE.Bone ? (parent.userData.y as number) : 0);
      b.userData.y = y;
      parent.add(b);
      parent = b;
    }
    for (const [name, x] of [['Bip01_R_UpperArm', -0.2], ['Bip01_L_UpperArm', 0.2]] as const) {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, -0.1, 0);
      avatar.getObjectByName('Bip01_Neck')!.add(b);
    }
    view.update(1, avatar, true, look);
    expect(wing.visible).toBe(true);
    // Its frame moved off the origin onto the chest.
    expect(new THREE.Vector3().setFromMatrixPosition((wing as THREE.Object3D).matrix).y).toBeGreaterThan(1);
    view.dispose();
  });
});

