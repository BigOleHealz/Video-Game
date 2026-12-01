import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { aimedHold, bendBone, boneBend, driveByHand, HOLDS, Weapons, type Hold, sightEye, solveElbow } from './weapons';
import { WEAPONS } from '@game/shared';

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


describe('weapon GPU warm-up', () => {
  it('keeps its off-screen sidearm drawable until the warm-up finishes', async () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    const weapons = new Weapons({ light: false });
    const scene = new THREE.Scene();
    const renderer = {
      info: { frame: 0 },
      compileAsync: vi.fn(async (holder: THREE.Object3D) => {
        const meshes: THREE.Object3D[] = [];
        holder.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
        expect(meshes).toHaveLength(2);
        expect(meshes.every((m) => !m.frustumCulled)).toBe(true);
      }),
    };
    try {
      const warm = weapons.warm(renderer as unknown as THREE.WebGPURenderer, scene, new THREE.PerspectiveCamera());
      await Promise.resolve();
      await Promise.resolve();
      expect(scene.children).toHaveLength(1);
      for (let frame = 1; frame <= 2; frame++) {
        renderer.info.frame = frame;
        for (const cb of callbacks.splice(0)) cb(frame);
        await Promise.resolve();
      }
      await warm;
      expect(scene.children).toHaveLength(0);
    } finally {
      weapons.dispose();
      vi.unstubAllGlobals();
    }
  });
});
