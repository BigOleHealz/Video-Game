import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { HOSTAGE_CLIPS, pingPong, CROUCH_FADE, crouchStep, crouchWeight, gaitBlend, GAITS, GETUP_INTO_CROUCH, Locomotion, PULL_END, PULL_FADE, PULL_START, pullStep, PUNCH_CLIPS, PUNCH_FADE_IN, PUNCH_FADE_OUT, punchWeight, HIT_CLIPS, upperBody, upperWeight, SpeedEstimator, type CrouchState, type PullState, strafeBlend } from './locomotion';
import { swimTimeScale, TOWED_STROKE } from './locomotion';
import { CROUCH_WALKS, crouchWalkBlend, groundIdleClip } from './locomotion';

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
    for (const s of [0.2, 0.833, 1.6, 2.363, 3.4, 5.6, 7.14, 9]) {
      const b = gaitBlend(s, clips);
      expect(b.idle + b.gaits.reduce((a, w) => a + w, 0)).toBeCloseTo(1, 6);
    }
  });

  it('moves the stance foot at the travel speed for walk, run and sprint (no sliding)', () => {
    for (const s of [0.833, 1.6, 3.4, 5.6, 7.14]) expect(footSpeed(s)).toBeCloseTo(s, 6);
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

describe('Locomotion upper-body overlays', () => {
  /** A hips bone and a spine bone: idle and the gaits hold both at 1; the flinch clips set both to 5. */
  function rig() {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'Bip01_Pelvis';
    const spine = new THREE.Bone();
    spine.name = 'Bip01_Spine1';
    root.add(hips, spine);
    const both = (name: string, y: number, d = 1) =>
      new THREE.AnimationClip(name, d, ['Bip01_Pelvis', 'Bip01_Spine1'].map((b) => new THREE.VectorKeyframeTrack(`${b}.position`, [0, d], [0, y, 0, 0, y, 0])));
    const set = new Map<string, THREE.AnimationClip>(['idle', ...GAITS].map((n) => [n, both(n, 1)]));
    for (const n of HIT_CLIPS) set.set(n, both(n, 5, 0.5));
    for (const c of PUNCH_CLIPS) set.set(c.name, both(c.name, 5));
    return { root, hips, spine, loco: new Locomotion(root, set, clips) };
  }
  const step = (loco: Locomotion, root: THREE.Object3D, seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 120) loco.update(1 / 120, root.position);
  };

  it('keeps hip and leg tracks out of an upper-body clip', () => {
    const clip = new THREE.AnimationClip('x', 1, ['Bip01', 'Bip01_Pelvis', 'Bip01_L_Thigh', 'Bip01_R_Calf', 'Bip01_L_Foot', 'Bip01_R_Toe0', 'Bip01_Spine', 'Bip01_Head', 'Bip01_R_Hand'].map((b) => new THREE.VectorKeyframeTrack(`${b}.position`, [0], [0, 0, 0])));
    expect(upperBody(clip).tracks.map((t) => t.name.split('.')[0])).toEqual(['Bip01_Spine', 'Bip01_Head', 'Bip01_R_Hand']);
  });

  it('weights an overlay to cover its share of the bones under the mixer\'s averaging', () => {
    expect(upperWeight(0)).toBe(0);
    expect(upperWeight(0.5)).toBeCloseTo(1, 5);
    expect(upperWeight(1)).toBeCloseTo(19, 5);
  });

  it('a flinch moves the spine and leaves the hips to locomotion, then settles', () => {
    const { root, hips, spine, loco } = rig();
    loco.update(1 / 120, root.position);
    loco.flinch();
    step(loco, root, 0.2);
    expect(hips.position.y).toBeCloseTo(1, 5);
    expect(spine.position.y).toBeGreaterThan(4.5);
    step(loco, root, 0.5);
    expect(spine.position.y).toBeCloseTo(1, 5);
  });

  it('a player punches from the waist up; a pedestrian plants their feet', () => {
    const player = rig();
    player.loco.upperBodyPunches = true;
    player.loco.update(1 / 120, player.root.position);
    player.loco.punch(0.27);
    step(player.loco, player.root, 0.3);
    expect(player.hips.position.y).toBeCloseTo(1, 5);
    expect(player.spine.position.y).toBeGreaterThan(4.5);
    const ped = rig();
    ped.loco.update(1 / 120, ped.root.position);
    ped.loco.punch(0.27);
    step(ped.loco, ped.root, 0.3);
    expect(ped.hips.position.y).toBeCloseTo(5, 5);
  });
});

describe('strafeBlend', () => {
  const total = (b: ReturnType<typeof strafeBlend>): number => b.forward + Object.values(b.clips).reduce((a, w) => a + w, 0);

  it('runs forward when travel and facing agree', () => {
    expect(strafeBlend(0)).toEqual({ forward: 1, clips: {} });
    expect(strafeBlend(2 * Math.PI).forward).toBeCloseTo(1, 6);
  });

  it('picks the clip for each direction (+ is to the left)', () => {
    expect(strafeBlend(Math.PI / 2).clips.jogLeft).toBeCloseTo(1, 6);
    expect(strafeBlend(-Math.PI / 2).clips.jogRight).toBeCloseTo(1, 6);
    expect(strafeBlend(Math.PI).clips.jogBack).toBeCloseTo(1, 6);
    expect(strafeBlend(-Math.PI).clips.jogBack).toBeCloseTo(1, 6);
    expect(strafeBlend(-Math.PI / 4).clips.jogFwdRight).toBeCloseTo(1, 6);
  });

  it('blends neighbours linearly and always sums to 1', () => {
    const b = strafeBlend(Math.PI / 8);
    expect(b.forward).toBeCloseTo(0.5, 6);
    expect(b.clips.jogFwdLeft).toBeCloseTo(0.5, 6);
    const back = strafeBlend((3 * Math.PI) / 4);
    expect(back.clips.jogLeft).toBeCloseTo(0.5, 6);
    expect(back.clips.jogBack).toBeCloseTo(0.5, 6);
    for (let a = -7; a <= 7; a += 0.13) expect(total(strafeBlend(a))).toBeCloseTo(1, 6);
  });
});

describe('crouchWalkBlend', () => {
  const all = new Set(CROUCH_WALKS);
  it('walks forward, back, left and right by the way the travel points, sharing between neighbours', () => {
    expect(crouchWalkBlend(0, all)).toMatchObject({ crouchWalk: 1, crouchBack: 0 });
    expect(crouchWalkBlend(Math.PI, all).crouchBack).toBeCloseTo(1);
    expect(crouchWalkBlend(Math.PI / 2, all).crouchLeft).toBeCloseTo(1);
    expect(crouchWalkBlend(-Math.PI / 2, all).crouchRight).toBeCloseTo(1);
    const diagonal = crouchWalkBlend(Math.PI / 4, all);
    expect(diagonal.crouchWalk).toBeCloseTo(0.5);
    expect(diagonal.crouchLeft).toBeCloseTo(0.5);
  });

  it('a direction the set lacks plays as the forward walk, and the weights always add up to one', () => {
    const fwd = new Set(['crouchWalk']);
    expect(crouchWalkBlend(Math.PI / 2, fwd)).toMatchObject({ crouchWalk: 1, crouchLeft: 0 });
    for (const a of [0.3, 1.9, -2.4]) expect(Object.values(crouchWalkBlend(a, all)).reduce((x, y) => x + y, 0)).toBeCloseTo(1);
  });
});

describe('prone body height', () => {
  /** The idle and gaits stand the hips at 1; the crawl drags them along at about 0.2; the crawl idle, like the real one, has no hip position track. */
  function rig() {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'hips';
    bone.position.y = 1; // the bind pose stands
    root.add(bone);
    const hold = (name: string, y: number) => new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, y, 0, 0, y, 0])]);
    const loco = new Locomotion(root, new Map(['idle', ...GAITS].map((n) => [n, hold(n, 1)])), clips);
    const crawl = new THREE.AnimationClip('crawl', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 0.5, 1], [0, 0.15, 0, 0, 0.25, 0, 0, 0.2, 0])]);
    const crawlIdle = new THREE.AnimationClip('crawlIdle', 1, [new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])]);
    loco.addStanceClips(new Map([['crawl', crawl], ['crawlIdle', crawlIdle]]), { crawl: { duration: 1, groundSpeed: 0.25 } } as never);
    loco.stance = 2;
    return { root, bone, loco };
  }

  it('lies on the ground both lying still and crawling, with the body itself never pushed below it', () => {
    const { root, bone, loco } = rig();
    for (let t = 0; t < 2; t += 1 / 60) loco.update(1 / 60, root.position);
    expect(bone.position.y).toBeCloseTo(0.2, 1);
    expect(root.position.y).toBe(0);
    for (let t = 0; t < 2; t += 1 / 60) {
      root.position.x += 0.5 / 60;
      loco.update(1 / 60, root.position);
      expect(bone.position.y).toBeGreaterThan(0.1);
    }
    expect(bone.position.y).toBeLessThan(0.3);
    expect(root.position.y).toBe(0);
  });

  it('gives a crawl idle the crawl\'s average hip position once, however many bodies share it', () => {
    const crawl = new THREE.AnimationClip('crawl', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, 0.1, 0, 0, 0.3, 0])]);
    const idle = new THREE.AnimationClip('crawlIdle', 1, []);
    groundIdleClip(idle, crawl);
    groundIdleClip(idle, crawl);
    expect(idle.tracks).toHaveLength(1);
    expect(Array.from(idle.tracks[0]!.values)).toEqual([0, expect.closeTo(0.2, 5), 0]);
  });
});

describe('pingPong', () => {
  it('runs a hold clip forwards then back, so it has no seam', () => {
    expect(pingPong(0, 2)).toBe(0);
    expect(pingPong(1.5, 2)).toBe(1.5);
    expect(pingPong(2.5, 2)).toBeCloseTo(1.5);
    expect(pingPong(4, 2)).toBeCloseTo(0);
    expect(pingPong(-0.5, 2)).toBeCloseTo(0.5);
    expect(pingPong(3, 0)).toBe(0);
  });
});

describe('Locomotion at gunpoint', () => {
  /** One bone whose height each clip sets: standing is 1, each hold-up clip a height of its own. */
  function rig() {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'hips';
    root.add(bone);
    const hold = (name: string, y: number, d = 1) => new THREE.AnimationClip(name, d, [new THREE.VectorKeyframeTrack('hips.position', [0, d], [0, y, 0, 0, y, 0])]);
    const set = new Map<string, THREE.AnimationClip>(['idle', ...GAITS].map((n) => [n, hold(n, 1)]));
    const loco = new Locomotion(root, set, clips);
    const heights: Record<string, number> = { handsUpIn: 3, handsUpHold: 3, handsUpOut: 3, cowerIn: 0.4, cowerHold: 0.4, cowerOut: 0.4, handOver: 7 };
    loco.addHostageClips(new Map(HOSTAGE_CLIPS.map((n) => [n, hold(n, heights[n]!, n === 'handOver' ? 2 : 1)])));
    return { root, bone, loco };
  }
  const run = (loco: Locomotion, root: THREE.Object3D, seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) loco.update(1 / 60, root.position);
  };

  it('ignores a clip set that is missing clips', () => {
    const { loco } = rig();
    const bare = new Locomotion(new THREE.Group(), new Map(['idle', ...GAITS].map((n) => [n, new THREE.AnimationClip(n, 1, [])])), clips);
    bare.addHostageClips(new Map([['cowerIn', new THREE.AnimationClip('cowerIn', 1, [])]]));
    expect(bare.hasHostage).toBe(false);
    expect(loco.hasHostage).toBe(true);
  });

  it('takes the pose it is asked for, holds it, then stands back up', () => {
    const { root, bone, loco } = rig();
    run(loco, root, 0.5);
    expect(bone.position.y).toBeCloseTo(1, 2);
    loco.surrender = 'cower';
    run(loco, root, 2);
    expect(bone.position.y).toBeCloseTo(0.4, 2);
    expect(loco.hostageWeight).toBe(1);
    loco.surrender = 'handsUp';
    loco.surrender = null;
    run(loco, root, 0.6);
    run(loco, root, 2);
    expect(bone.position.y).toBeCloseTo(1, 2);
    expect(loco.hostageWeight).toBe(0);
  });

  it('puts the hands up when asked to, and plays the hand-over once over it', () => {
    const { root, bone, loco } = rig();
    loco.surrender = 'handsUp';
    run(loco, root, 2);
    expect(bone.position.y).toBeCloseTo(3, 2);
    loco.startHandOver();
    run(loco, root, 1);
    expect(bone.position.y).toBeCloseTo(7, 2);
    run(loco, root, 1.5);
    expect(bone.position.y).toBeCloseTo(3, 2);
    run(loco, root, 3);
    expect(bone.position.y).toBeCloseTo(3, 2);
  });
});

describe('swimTimeScale', () => {
  // Regression: a diver towed by the scooter kept playing the fin-kick stroke.
  it('plays the stroke with the pace when swimming free', () => {
    expect(swimTimeScale(0.3, false)).toBe(0.6);
    expect(swimTimeScale(100, false)).toBe(3.4);
  });

  it('all but stops the stroke when towed, at any speed', () => {
    for (const pace of [0, 1, 8]) expect(swimTimeScale(pace, true)).toBe(TOWED_STROKE);
  });
});

describe('Locomotion after a ragdoll (#939)', () => {
  /** A still idle that holds the hips turned one way, and an arm no clip moves. */
  function rig() {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'hips';
    const arm = new THREE.Bone();
    arm.name = 'arm';
    root.add(hips, arm);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3).toArray();
    const hold = (name: string) => new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [...q, ...q])]);
    const set = new Map<string, THREE.AnimationClip>(['idle', ...GAITS].map((n) => [n, hold(n)]));
    set.set('wave', new THREE.AnimationClip('wave', 1, [new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1], [...q, ...q])]));
    return { root, hips, arm, loco: new Locomotion(root, set, clips), idle: new THREE.Quaternion().fromArray(q) };
  }
  const lying = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

  it('the mixer alone leaves a pose written behind its back (why the body hung in the air)', () => {
    const { root, hips, loco } = rig();
    for (let i = 0; i < 5; i++) loco.update(1 / 60, root.position);
    hips.quaternion.copy(lying);
    for (let i = 0; i < 30; i++) loco.update(1 / 60, root.position);
    expect(hips.quaternion.angleTo(lying)).toBeLessThan(1e-6);
  });

  it('once the ragdoll lets go (reset while it lay), the still idle poses the body again', () => {
    const { root, hips, arm, loco, idle } = rig();
    for (let i = 0; i < 5; i++) loco.update(1 / 60, root.position);
    // Lying as a ragdoll: the bones are written by it, and the clips are told so.
    hips.quaternion.copy(lying);
    loco.reset();
    loco.update(1 / 60, root.position);
    expect(hips.quaternion.angleTo(idle)).toBeLessThan(1e-4);
    // A bone no clip weighs isn't spoiled by the forced write.
    expect(Number.isFinite(arm.quaternion.x)).toBe(true);
    expect(Number.isNaN(hips.quaternion.w)).toBe(false);
  });

  it('a get-up blend that wrote over the clips hands back to them once resync() is called', () => {
    const { root, hips, loco, idle } = rig();
    for (let i = 0; i < 5; i++) loco.update(1 / 60, root.position);
    hips.quaternion.copy(lying);
    loco.resync();
    loco.update(1 / 60, root.position);
    expect(hips.quaternion.angleTo(idle)).toBeLessThan(1e-4);
  });
});
