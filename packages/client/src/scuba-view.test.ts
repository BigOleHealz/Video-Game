import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ScubaView } from './scuba-view';

/** A bare skeleton with the bones the set is worn on, standing at the origin, 1.8 m tall, feet pointing +Z. */
function body(): THREE.Group {
  const root = new THREE.Group();
  const bone = (name: string, x: number, y: number, z: number, parent: THREE.Object3D = root): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('Bip01_Pelvis', 0, 1, 0);
  const spine = bone('Bip01_Spine2', 0, 0.35, 0, pelvis);
  const neck = bone('Bip01_Neck', 0, 0.25, 0, spine);
  bone('Bip01_Head', 0, 0.12, 0, neck);
  bone('Bip01_R_UpperArm', -0.2, 0.2, 0, spine);
  bone('Bip01_L_UpperArm', 0.2, 0.2, 0, spine);
  for (const [side, x] of [['L', 0.1], ['R', -0.1]] as const) {
    const foot = bone(`Bip01_${side}_Foot`, x, -0.9, 0, pelvis);
    bone(`Bip01_${side}_Toe0`, 0, -0.05, 0.15, foot);
  }
  return root;
}

/** The set's own parts: groups with a hand-set matrix (the body's root group isn't one). */
const parts = (avatar: THREE.Object3D): THREE.Group[] => avatar.children.filter((c): c is THREE.Group => c instanceof THREE.Group && !c.matrixAutoUpdate);
const visibleGroups = (avatar: THREE.Object3D): number => parts(avatar).filter((c) => c.visible).length;

describe('ScubaView', () => {
  it('puts a tank, mask, hose and a fin on each foot on a body, and takes them off again', () => {
    const view = new ScubaView();
    const avatar = new THREE.Group();
    avatar.add(body());
    view.update(1, avatar, true);
    expect(view.wearers).toBe(1);
    // Tank, mask, hose and two fins.
    expect(visibleGroups(avatar)).toBe(5);
    view.update(1, avatar, false);
    expect(view.wearers).toBe(0);
    expect(parts(avatar)).toHaveLength(0);
    view.dispose();
  });

  it('lays each fin along its foot, from the ankle past the toes', () => {
    const view = new ScubaView();
    const avatar = new THREE.Group();
    avatar.add(body());
    view.update(1, avatar, true);
    // Built after the tank, mask and hose.
    const fins = parts(avatar).slice(-2);
    expect(fins).toHaveLength(2);
    const foot = avatar.getObjectByName('Bip01_L_Foot')!.getWorldPosition(new THREE.Vector3());
    for (const fin of fins) {
      const at = new THREE.Vector3().setFromMatrixPosition(fin.matrix);
      const forward = new THREE.Vector3().setFromMatrixColumn(fin.matrix, 2).normalize();
      // Each sits on one of the ankles, with the blade running toward +Z (where the toes point).
      expect(Math.min(at.distanceTo(foot), at.distanceTo(avatar.getObjectByName('Bip01_R_Foot')!.getWorldPosition(new THREE.Vector3())))).toBeLessThan(0.01);
      expect(forward.z).toBeGreaterThan(0.9);
    }
    view.dispose();
  });

  it('wears the set once a body that was still loading arrives, and again after the body is swapped', () => {
    const view = new ScubaView();
    const avatar = new THREE.Group();
    avatar.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1), new THREE.MeshBasicMaterial()));
    view.update(1, avatar, true);
    expect(visibleGroups(avatar)).toBe(0);
    const first = body();
    avatar.add(first);
    view.update(1, avatar, true);
    expect(visibleGroups(avatar)).toBe(5);
    // A look change: the old body goes, a new one comes.
    avatar.remove(first);
    view.update(1, avatar, true);
    expect(visibleGroups(avatar)).toBe(0);
    avatar.add(body());
    view.update(1, avatar, true);
    expect(visibleGroups(avatar)).toBe(5);
    view.dispose();
  });
});
