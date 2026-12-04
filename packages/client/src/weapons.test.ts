import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CARBINE_SIGHT_MODEL, GUN_AT, STINGER_LENGTH, Weapons, aimedHold, bendBone, boneBend, driveByHand, HOLDS, type Hold, sightEye, solveElbow } from './weapons';
import { Weapon, WEAPONS } from '@game/shared';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('solveElbow', () => {
  it('keeps both bone lengths and lands the hand on a reachable target', () => {
    const shoulder = v(0.2, 1.4, 0);
    const target = v(0.1, 1.3, -0.4);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(1, -1, 0.3));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(elbow.distanceTo(target)).toBeCloseTo(0.26, 5);
    expect(reach.distanceTo(target)).toBeCloseTo(0, 5);
  });

  it('bends the elbow toward the pole', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -0.35);
    const down = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0)).elbow;
    const out = solveElbow(shoulder, target, 0.28, 0.26, v(1, 0, 0)).elbow;
    expect(down.y).toBeLessThan(1.4);
    expect(Math.abs(down.x)).toBeLessThan(1e-6);
    expect(out.x).toBeGreaterThan(0);
  });

  it('straightens the arm toward a target out of reach instead of stretching it', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -2);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(reach.distanceTo(shoulder)).toBeCloseTo(0.54, 3);
    expect(reach.z).toBeLessThan(0);
  });

  it('copes with the pole lying along the arm', () => {
    const { elbow } = solveElbow(v(0, 0, 0), v(0, 0, -0.4), 0.28, 0.26, v(0, 0, -1));
    expect(Number.isFinite(elbow.x + elbow.y + elbow.z)).toBe(true);
    expect(elbow.length()).toBeCloseTo(0.28, 5);
  });
});

describe('the Stinger hold', () => {
  it('carries the gripstock and box at the front, the tube back past the head, the right hand on the grip', () => {
    const h = HOLDS[9]!;
    // The missile leaves the front end, which is ahead of the shoulder; the rear end is behind the head.
    expect(h.muzzle[2]).toBeLessThan(-0.5);
    expect(h.muzzle[2] + STINGER_LENGTH).toBeGreaterThan(0.5);
    // The pistol grip (0.45 m from the front end) is under the box, the right hand on it and the left ahead of it.
    const gripZ = h.muzzle[2] + (0.76 - 0.31);
    expect(Math.abs(h.right[2] - gripZ)).toBeLessThan(0.05);
    expect(h.left[2]).toBeLessThan(h.right[2]);
  });
});

describe('HOLDS', () => {
  it('puts every muzzle ahead of both hands', () => {
    for (const h of HOLDS) {
      expect(h.muzzle[2]).toBeLessThan(h.right[2]);
      expect(h.muzzle[2]).toBeLessThan(h.left[2]);
    }
  });
});

describe('bendBone', () => {
  const rig = () => {
    const hips = new THREE.Bone();
    const spine = new THREE.Bone();
    spine.position.set(0, 0.2, 0);
    hips.add(spine);
    hips.rotation.y = 0.8;
    hips.updateMatrixWorld(true);
    return { hips, spine };
  };
  const right = v(1, 0, 0);

  it('does not add up when nothing re-poses the bone between frames (the chest spun in circles)', () => {
    const { spine } = rig();
    const state = boneBend();
    bendBone(spine, state, right, 0.3);
    const once = spine.quaternion.clone();
    for (let i = 0; i < 100; i++) bendBone(spine, state, right, 0.3);
    expect(spine.quaternion.angleTo(once)).toBeLessThan(1e-6);
    // Back to level: the bone returns to the pose it had before any bend.
    bendBone(spine, state, right, 0);
    expect(spine.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  });

  it('bends on top of a fresh animation pose each frame', () => {
    const { spine } = rig();
    const state = boneBend();
    const clip = new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), 0.2);
    spine.quaternion.copy(clip);
    bendBone(spine, state, right, 0.3);
    const bent = spine.quaternion.clone();
    // The clip writes its pose again, then we bend again: the same result, not twice the bend.
    spine.quaternion.copy(clip);
    bendBone(spine, state, right, 0.3);
    expect(spine.quaternion.angleTo(bent)).toBeLessThan(1e-6);
    expect(spine.quaternion.angleTo(clip)).toBeCloseTo(0.3, 5);
  });
});

describe('drive-by hand', () => {
  it('shoots out of the driver window with the left hand, and across the cabin with the right', () => {
    expect(driveByHand(Math.PI / 2)).toBe(-1);
    expect(driveByHand(2.6)).toBe(-1);
    expect(driveByHand(-Math.PI / 2)).toBe(1);
    expect(driveByHand(-2.6)).toBe(1);
  });
});

describe('aiming down the sights', () => {
  it('looks through the carbine\'s holographic sight, above its iron sights and behind its window', () => {
    const at = HOLDS[0]!.sight!.at;
    expect(CARBINE_SIGHT_MODEL).toBe('holo-sight');
    expect(at[0]).toBeCloseTo(0, 2);
    // The old rear aperture sat 66 mm over the bore; the optic's window is a hand's depth higher.
    expect(at[1]).toBeGreaterThan(0.1);
    expect(at[1]).toBeLessThan(0.14);
  });

  it('moves every gun you aim down up to the eye with its hold, each model placed by its own weapon id', () => {
    // A list in weapon order once fell a place behind when the mortar was added: the LMG had no entry, so its model
    // stayed at the hip while the hold and camera came up to the eye, and the camera sat inside the receiver.
    expect(GUN_AT).toHaveLength(WEAPONS.length);
    HOLDS.forEach((h, i) => { if (h.sight) expect(GUN_AT[i], WEAPONS[i]!.name).not.toBeNull(); });
    expect(GUN_AT[Weapon.Mortar]).toBeNull();
    // The C4 brick and the mine sit between the hands of their own holds, and the robot dog's remote with the drones'.
    expect(GUN_AT[Weapon.C4]![0]).toBeCloseTo(HOLDS[Weapon.C4]!.muzzle[0], 5);
    expect(GUN_AT[Weapon.Mine]![0]).toBeCloseTo(HOLDS[Weapon.Mine]!.muzzle[0], 5);
    expect(GUN_AT[Weapon.RobotDog]).toEqual(GUN_AT[Weapon.CameraDrone]);
  });

  it('looks through the LMG\'s rear peep, not along the top of its feed cover', () => {
    const at = HOLDS[Weapon.Lmg]!.sight!.at;
    // The peep's middle, 111 mm over the model's bottom-centre axis less the 40 mm the hold drops it, on the leaf at the
    // back of the feed cover (model z 0.249, 0.47 behind the root).
    expect(at[1]).toBeCloseTo(0.071, 3);
    expect(at[2]).toBeCloseTo(-0.221, 3);
  });

  it('gives every gun a sight, and none to melee', () => {
    HOLDS.forEach((h, i) => expect(!!h.sight).toBe(WEAPONS[i]!.kind === 'gun'));
  });

  it('puts each gun\'s sight line straight out from the eye, the hands moving with the gun', () => {
    const eye = sightEye(1.5);
    HOLDS.forEach((hold) => {
      if (!hold.sight) return;
      const out = { ...hold } as Hold;
      const shift = aimedHold(hold, 1, eye, out);
      // The rear sight lands on the root's -Z axis (the aim), `relief` ahead of the pivot, which is the eye.
      expect(out.pivot).toEqual([eye.x, eye.y, eye.z]);
      const at = hold.sight.at;
      expect(at[0] + shift.x).toBeCloseTo(0, 9);
      expect(at[1] + shift.y).toBeCloseTo(0, 9);
      expect(at[2] + shift.z).toBeCloseTo(-hold.sight.relief, 9);
      expect(out.right[2] - hold.right[2]).toBeCloseTo(shift.z, 9);
      expect(out.muzzle[1] - hold.muzzle[1]).toBeCloseTo(shift.y, 9);
      // Half way up, half way between.
      const half = { ...hold } as Hold;
      aimedHold(hold, 0.5, eye, half);
      expect(half.pivot[1]).toBeCloseTo((hold.pivot[1] + eye.y) / 2, 9);
    });
  });
});

describe('carbine model', () => {
  it('drops the scan\'s stray edge lines, which cost a draw in each pass and show nothing', () => {
    const weapons = new Weapons({ light: false });
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
    model.add(body, edges);
    weapons.setCarbine(model);
    expect(model.children).toEqual([body]);
  });
});
