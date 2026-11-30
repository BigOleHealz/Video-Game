import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CROUCH_FADE, crouchStep, crouchWeight, gaitBlend, GAITS, GETUP_INTO_CROUCH, Locomotion, PULL_END, PULL_FADE, PULL_START, pullStep, PUNCH_CLIPS, PUNCH_FADE_IN, PUNCH_FADE_OUT, punchWeight, SpeedEstimator, type CrouchState, type PullState } from './locomotion';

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

describe('crouchStep', () => {
  const IN = 2.5;
  const OUT = 2.6;
  const run = (start: CrouchState, down: boolean, seconds: number): CrouchState => {
    let c = start;
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) c = crouchStep(c, down, 1 / 60, IN, OUT);
    return c;
  };

  it('crouches down once, holds, then stands back up', () => {
    const down = run({ phase: 'stand', t: 0 }, true, 1);
    expect(down.phase).toBe('in');
    const held = run(down, true, 5);
    expect(held.phase).toBe('hold');
    expect(crouchWeight(held, OUT)).toBe(1);
    const up = run(held, false, 1);
    expect(up.phase).toBe('out');
    expect(run(up, false, 3)).toEqual({ phase: 'stand', t: 0 });
  });

  it('reverses half way from the matching point of the other clip', () => {
    const half = { phase: 'in' as const, t: IN / 2 };
    expect(crouchStep(half, false, 0, IN, OUT)).toEqual({ phase: 'out', t: OUT / 2 });
    expect(crouchStep({ phase: 'out', t: OUT / 4 }, true, 0, IN, OUT)).toEqual({ phase: 'in', t: IN * 0.75 });
  });

  it('fades the layer in and out over locomotion with no jump', () => {
    expect(crouchWeight({ phase: 'stand', t: 0 }, OUT)).toBe(0);
    expect(crouchWeight({ phase: 'in', t: 0 }, OUT)).toBe(0);
    expect(crouchWeight({ phase: 'in', t: CROUCH_FADE / 2 }, OUT)).toBeCloseTo(0.5);
    expect(crouchWeight({ phase: 'out', t: OUT }, OUT)).toBe(0);
    // A crouch abandoned right at the start fades back out from the same small weight.
    const early = { phase: 'in' as const, t: 0.05 };
    expect(crouchWeight(crouchStep(early, false, 0, IN, OUT), OUT)).toBeCloseTo(crouchWeight(early, OUT), 1);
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

describe('door pull layer', () => {
  const run = (s: PullState, progress: (t: number) => number | null, seconds: number, dt = 1 / 60) => {
    for (let t = 0; t < seconds; t += dt) s = pullStep(s, progress(t), dt, 1.5);
    return s;
  };

  it('plays the reach-and-haul part of the clip over the pull, fading in over locomotion', () => {
    let s = pullStep({ time: -1, weight: 0 }, 0, 1 / 60, 1.5);
    expect(s.time).toBe(PULL_START);
    expect(s.weight).toBeCloseTo(1 / 60 / PULL_FADE, 5);
    s = run(s, (t) => t / 1.5, 0.75);
    expect(s.weight).toBe(1);
    expect(s.time).toBeCloseTo((PULL_START + PULL_END) / 2, 1);
    s = run(s, () => 1, 2);
    expect(s.time).toBe(PULL_END);
  });

  it('joins a pull already under way at the matching point, and fades out when it is called off', () => {
    let s = pullStep({ time: -1, weight: 0 }, 0.6, 1 / 60, 1.5);
    expect(s.time).toBeCloseTo(PULL_START + 0.6 * (PULL_END - PULL_START), 5);
    // The local clock runs smoothly, but falls back in step when the server's progress is far off.
    s = pullStep(s, 0.1, 1 / 60, 1.5);
    expect(s.time).toBeCloseTo(PULL_START + 0.1 * (PULL_END - PULL_START), 5);
    s = run(s, () => null, PULL_FADE + 0.05);
    expect(s).toEqual({ time: -1, weight: 0 });
  });
});

describe('Locomotion punches', () => {
  /** Idle stands the hips at 1; each punch clip moves them up its own track with clip time (y = 10 + t), so a pose gives away the clip time. */
  function rig() {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'hips';
    root.add(bone);
    const hold = (name: string, y: number) => new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, y, 0, 0, y, 0])]);
    const set = new Map<string, THREE.AnimationClip>(['idle', ...GAITS].map((n) => [n, hold(n, 1)]));
    for (const c of PUNCH_CLIPS) set.set(c.name, new THREE.AnimationClip(c.name, 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, 10, 0, 0, 11, 0])]));
    return { root, bone, loco: new Locomotion(root, set, clips) };
  }
  const step = (loco: Locomotion, root: THREE.Object3D, seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 120) loco.update(1 / 120, root.position);
  };

  it('lands each punch on the server\'s tick: the clip reaches its contact frame `lead` seconds after the throw', () => {
    const { root, bone, loco } = rig();
    loco.update(1 / 120, root.position);
    loco.punch(0.27);
    step(loco, root, 0.27);
    // Jab first: contact at 0.2 s into the clip.
    expect(bone.position.y).toBeCloseTo(10 + PUNCH_CLIPS[0].contact, 1);
    step(loco, root, 1.2);
    expect(bone.position.y).toBeCloseTo(1, 5);
    // Then the cross.
    loco.punch(0.27);
    step(loco, root, 0.27);
    expect(bone.position.y).toBeCloseTo(10 + PUNCH_CLIPS[1].contact, 1);
  });

  it('comes up into the guard, holds, and settles back over the end of the clip', () => {
    expect(punchWeight(0, 0, 1)).toBe(0);
    expect(punchWeight(PUNCH_FADE_IN / 2, 0, 1)).toBeCloseTo(0.5, 5);
    expect(punchWeight(0.5, 0.5, 1)).toBe(1);
    expect(punchWeight(1, 1 - PUNCH_FADE_OUT / 2, 1)).toBeCloseTo(0.5, 5);
    expect(punchWeight(2, 1, 1)).toBe(0);
  });
});
