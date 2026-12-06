import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GAITS, HOSTAGE_CLIPS, KNEEL_CLIPS, kneelWithArms, Locomotion } from './locomotion';

const info = Object.fromEntries(GAITS.map((g) => [g, { duration: 1, groundSpeed: 1 }])) as Record<(typeof GAITS)[number], { duration: number; groundSpeed: number }>;
const hold = (bone: string, y: number, d = 1): THREE.KeyframeTrack => new THREE.VectorKeyframeTrack(`${bone}.position`, [0, d], [0, y, 0, 0, y, 0]);

/** A body with a pelvis and a hand, whose clips each hold the two at heights we can read back. */
function body(withKneel: boolean) {
  const root = new THREE.Group();
  const pelvis = new THREE.Bone();
  pelvis.name = 'Bip01_Pelvis';
  const hand = new THREE.Bone();
  hand.name = 'Bip01_R_Hand';
  root.add(pelvis, hand);
  const base = new Map(['idle', ...GAITS].map((n) => [n, new THREE.AnimationClip(n, 1, [hold('Bip01_Pelvis', 1), hold('Bip01_R_Hand', 1)])]));
  const loco = new Locomotion(root, base, info);
  const hostage = new Map<string, THREE.AnimationClip>(HOSTAGE_CLIPS.map((n) => [n, new THREE.AnimationClip(n, 1, [hold('Bip01_Pelvis', 1), hold('Bip01_R_Hand', n.startsWith('handsUp') ? 2 : n.startsWith('cower') ? 3 : 1)])]));
  if (withKneel) for (const n of KNEEL_CLIPS) hostage.set(n, new THREE.AnimationClip(n, 1, [hold('Bip01_Pelvis', 0.5), hold('Bip01_R_Hand', 0.2)]));
  loco.addHostageClips(hostage);
  return { root, pelvis, hand, loco };
}
const run = (loco: Locomotion, root: THREE.Object3D, s: number): void => { for (let t = 0; t < s; t += 1 / 30) loco.update(1 / 30, root.position); };

describe('kneeling hostages', () => {
  it('kneels on the kneel clip with another clip\'s arms', () => {
    const merged = kneelWithArms(new THREE.AnimationClip('k', 1.5, [hold('Bip01_Pelvis', 0.5), hold('Bip01_R_Hand', 0.2)]), new THREE.AnimationClip('h', 1, [hold('Bip01_Pelvis', 1), hold('Bip01_R_Hand', 2)]), 'kneelHold');
    expect(merged.duration).toBe(1.5);
    expect(merged.tracks.map((t) => t.name).sort()).toEqual(['Bip01_Pelvis.position', 'Bip01_R_Hand.position']);
    expect(merged.tracks.find((t) => t.name.startsWith('Bip01_Pelvis'))!.values[1]).toBe(0.5);
    expect(merged.tracks.find((t) => t.name.startsWith('Bip01_R_Hand'))!.values[1]).toBe(2);
  });

  it('goes down on their knees with the cowering arms, and gets back up', () => {
    const { root, pelvis, hand, loco } = body(true);
    loco.surrender = 'kneel';
    run(loco, root, 3);
    expect(pelvis.position.y).toBeCloseTo(0.5, 2);
    expect(hand.position.y).toBeCloseTo(3, 2);
    loco.surrender = null;
    run(loco, root, 3);
    expect(pelvis.position.y).toBeCloseTo(1, 2);
  });

  it('puts the hands up standing when the set has no kneel', () => {
    const { root, pelvis, hand, loco } = body(false);
    loco.surrender = 'kneel';
    run(loco, root, 3);
    expect(pelvis.position.y).toBeCloseTo(1, 2);
    expect(hand.position.y).toBeCloseTo(2, 2);
  });
});

describe('crowd idles', () => {
  it('stands in the idle it is given, from where it is told to start', () => {
    const { root, pelvis, loco } = body(false);
    const wait = new THREE.AnimationClip('idleBus', 4, [new THREE.VectorKeyframeTrack('Bip01_Pelvis.position', [0, 4], [0, 0, 0, 0, 4, 0])]);
    run(loco, root, 1);
    expect(pelvis.position.y).toBeCloseTo(1, 2);
    loco.useIdle(wait, 2);
    run(loco, root, 1);
    expect(pelvis.position.y).toBeCloseTo(3, 1);
  });
});
