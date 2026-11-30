import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { gaitBlend, GAITS, GETUP_INTO_CROUCH, Locomotion, SpeedEstimator } from './locomotion';

// Values the asset build reports for the Quaternius clips on our rig.
const clips = {
  walk: { duration: 1.333, groundSpeed: 0.833 },
  jog: { duration: 0.933, groundSpeed: 2.363 },
  sprint: { duration: 0.667, groundSpeed: 3.441 },
};
const footSpeed = (speed: number): number => {
  const b = gaitBlend(speed, clips);
  const strides = [clips.walk, clips.jog, clips.sprint].map((c) => c.groundSpeed * c.duration);
  return b.gaits.reduce((sum, w, i) => sum + w * strides[i]!, 0) / b.cycle;
};

describe('gaitBlend', () => {
  it('stands still on idle', () => {
    expect(gaitBlend(0, clips)).toMatchObject({ idle: 1, gaits: [0, 0, 0] });
  });

  it('weights always sum to one', () => {
    for (const s of [0.2, 0.833, 1.6, 2.363, 3.4, 5.6, 9]) {
      const b = gaitBlend(s, clips);
      expect(b.idle + b.gaits.reduce((a, w) => a + w, 0)).toBeCloseTo(1, 6);
    }
  });

  it('moves the stance foot at the travel speed for walk, run and sprint (no sliding)', () => {
    for (const s of [0.833, 1.6, 3.4, 5.6]) expect(footSpeed(s)).toBeCloseTo(s, 6);
  });

  it('blends the two nearest gaits', () => {
    const b = gaitBlend(1.6, clips);
    expect(b.gaits[0]).toBeGreaterThan(0);
    expect(b.gaits[1]).toBeGreaterThan(0);
    expect(b.gaits[2]).toBe(0);
  });
});

describe('SpeedEstimator', () => {
  // Regression: on a 120 Hz screen the avatar moves in 30 Hz steps, so single-frame speeds hit
  // 13+ m/s. Those were thrown away as teleports, the speed decayed to zero and running players
  // slid in the idle pose.
  it.each([30, 60, 120, 144])('reads a steady run at %i fps', (fps) => {
    const est = new SpeedEstimator();
    const dt = 1 / fps;
    for (let t = 0; t < 3; t += dt) {
      // Position advances only on 30 Hz ticks.
      const x = Math.floor((t + 1e-9) * 30) * (3.4 / 30);
      est.update(dt, x, 0);
    }
    expect(est.speed).toBeCloseTo(3.4, 1);
  });

  it('ignores a teleport', () => {
    const est = new SpeedEstimator();
    for (let i = 0; i < 60; i++) est.update(1 / 60, 0, 0);
    est.update(1 / 60, 40, 0);
    for (let i = 0; i < 30; i++) est.update(1 / 60, 40, 0);
    expect(est.speed).toBeLessThan(0.1);
  });
});

describe('Locomotion get-up', () => {
  /** One bone whose height each clip sets: idle and gaits stand (1), the crouch holds 0.4, the stand-up rises 0.4 → 1 over a second. */
  function rig(withCrouch: boolean) {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'hips';
    root.add(bone);
    const hold = (name: string, y: number) => new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, y, 0, 0, y, 0])]);
    const set = new Map<string, THREE.AnimationClip>(['idle', ...GAITS].map((n) => [n, hold(n, 1)]));
    if (withCrouch) {
      set.set('crouchIdle', hold('crouchIdle', 0.4));
      set.set('crouchOut', new THREE.AnimationClip('crouchOut', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, 0.4, 0, 0, 1, 0])]));
    }
    return { root, bone, loco: new Locomotion(root, set, clips) };
  }

  it('holds the crouch, plays the stand-up, then hands back to the gaits', () => {
    const { root, bone, loco } = rig(true);
    loco.update(1 / 60, root.position);
    expect(loco.getUp()).toEqual({ blend: GETUP_INTO_CROUCH, total: GETUP_INTO_CROUCH + 1 });
    const at = (t: number) => {
      for (let s = 0; s < t; s += 1 / 60) loco.update(1 / 60, root.position);
      return bone.position.y;
    };
    expect(at(0.2)).toBeCloseTo(0.4, 2);
    expect(at(0.5)).toBeGreaterThan(0.45);
    expect(bone.position.y).toBeLessThan(0.9);
    expect(at(1)).toBeCloseTo(1, 2);
  });

  it('says so when the clip set has no stand-up', () => {
    expect(rig(false).loco.getUp()).toBeNull();
  });
});
