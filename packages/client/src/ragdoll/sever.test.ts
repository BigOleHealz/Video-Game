import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { HitZone, initPhysics, MAINLAND, PhysicsWorld } from '@game/shared';
import { Ragdolls, segmentSegment, type PersonState } from './ragdolls';
import { avatar } from './test-avatar';
import { blastParts, Dismember, DISMEMBER, PUMP_SECONDS, spurtStrength, woundPixels, zonePart, type GoreSinks } from '../dismember';

const spawn = MAINLAND.spawn;
const person = (over: Partial<PersonState> = {}): PersonState => ({ id: 7, x: spawn.x, y: 0, z: spawn.z, yaw: 0, alive: true, down: false, tick: 100, ...over });

function run(r: Ragdolls, root: THREE.Object3D, s: PersonState, seconds: number, key = 'p7', extra?: (dt: number) => void): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    r.step(1 / 60);
    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, s.yaw, 0);
    r.track(key, root, s, 1 / 60);
    r.afterAnimation(key);
    extra?.(1 / 60);
  }
}

const scaleOf = (b: THREE.Bone): number => b.getWorldScale(new THREE.Vector3()).x;

describe('severing', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });

  it('cuts only the dead (unless asked), puts a wound on the stump, and takes the part out of the physics', () => {
    const r = new Ragdolls(physics, 8);
    r.stumps = () => {
      const g = new THREE.Group();
      g.name = 'stump';
      return g;
    };
    const { root, bones } = avatar(3);
    run(r, root, person(), 0.05);
    expect(r.sever('p7', 'Lforearm')).toBeNull();
    run(r, root, person({ alive: false }), 0.3);
    const cut = r.sever('p7', 'Lforearm')!;
    expect(cut).not.toBeNull();
    // At the elbow, pointing on down the arm.
    expect(cut.at.distanceTo(bones.get('L_Forearm')!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-3);
    expect(cut.cap!.parent).toBe(bones.get('L_UpperArm'));
    expect(scaleOf(bones.get('L_Hand')!)).toBeLessThan(0.01);
    expect(scaleOf(bones.get('R_Hand')!)).toBeGreaterThan(0.5);
    // Once off, it (or anything below a cut) can't come off again; the part above it still can.
    expect(r.sever('p7', 'Lforearm')).toBeNull();
    expect(r.sever('p7', 'Lupperarm')).not.toBeNull();
    expect(r.sever('p7', 'Lforearm')).toBeNull();
    expect(r.severed('p7')).toEqual(['Lforearm', 'Lupperarm']);
    // The cut parts' bodies are out of the world.
    let disabled = 0;
    r.world.bodies.forEach((b) => { if (!b.isEnabled()) disabled++; });
    expect(disabled).toBe(2);
    r.dispose();
  });

  it('comes back whole on respawn, but the living keep cuts made while alive (a legless crawler)', () => {
    const r = new Ragdolls(physics, 8);
    r.stumps = () => new THREE.Group();
    const { root, bones } = avatar(5);
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 0.2);
    const cap = r.sever('p7', 'head')!.cap!;
    expect(scaleOf(bones.get('Head')!)).toBeLessThan(0.01);
    run(r, root, person({ x: spawn.x + 10 }), 0.05);
    expect(scaleOf(bones.get('Head')!)).toBeGreaterThan(0.5);
    expect(cap.parent).toBeNull();
    expect(r.severed('p7')).toEqual([]);
    // Alive and cut on purpose: it stays cut frame after frame.
    expect(r.sever('p7', 'Lcalf', true)).not.toBeNull();
    run(r, root, person({ x: spawn.x + 10 }), 0.2);
    expect(scaleOf(bones.get('L_Foot')!)).toBeLessThan(0.01);
    r.dispose();
  });

  it('a body drawn again later is still missing what was cut off, and a forgotten model gets its limbs back', () => {
    const r = new Ragdolls(physics, 8);
    const a = avatar(30);
    run(r, a.root, person(), 0.05);
    run(r, a.root, person({ alive: false }), 0.5);
    r.sever('p7', 'Rthigh');
    r.forget('p7');
    expect(scaleOf(a.bones.get('R_Foot')!)).toBeGreaterThan(0.5);
    const b = avatar(31);
    run(r, b.root, person({ alive: false }), 1 / 60);
    expect(r.severed('p7')).toEqual(['Rthigh']);
    expect(scaleOf(b.bones.get('R_Foot')!)).toBeLessThan(0.01);
    r.dispose();
  });

  it('a body cut while out of view is drawn without the part, and stays so when it leaves and comes back', () => {
    const r = new Ragdolls(physics, 8);
    r.remember('p7', 'Lthigh');
    r.remember('p7', 'head');
    const a = avatar(40);
    run(r, a.root, person({ alive: false }), 1 / 60);
    expect(r.severed('p7')).toEqual(['Lthigh', 'head']);
    expect(scaleOf(a.bones.get('L_Foot')!)).toBeLessThan(0.01);
    r.forget('p7');
    const b = avatar(41);
    run(r, b.root, person({ alive: false }), 1 / 60);
    expect(r.severed('p7')).toEqual(['Lthigh', 'head']);
    // Alive again (respawned out of view): whole, and nothing carries over to the next death.
    r.forget('p7');
    run(r, b.root, person({ x: spawn.x + 10 }), 1 / 60);
    run(r, b.root, person({ x: spawn.x + 10, alive: false }), 1 / 60);
    expect(r.severed('p7')).toEqual([]);
    r.dispose();
  });

    it('finds the part of a dead body a round passed through', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(7);
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 3);
    // The top of the head: 10 cm on from the neck, the way the neck runs.
    const neck = bones.get('Neck')!.getWorldPosition(new THREE.Vector3());
    const head = bones.get('Head')!.getWorldPosition(new THREE.Vector3());
    head.addScaledVector(head.clone().sub(neck).normalize(), 0.1);
    // Straight down through it, from above.
    const hit = r.traceDead([head.x, head.y + 3, head.z], [head.x, head.y - 1, head.z]);
    expect(hit?.key).toBe('p7');
    expect(hit?.part).toBe('head');
    // A miss well to the side finds nothing.
    expect(r.traceDead([head.x + 3, head.y + 3, head.z], [head.x + 3, head.y - 1, head.z])).toBeNull();
    r.dispose();
  });

  it('a blast that kills tells gore, with how close it was', () => {
    const r = new Ragdolls(physics, 8);
    const seen: { key: string; strength: number }[] = [];
    r.onBlastDeath = (key, b) => seen.push({ key, strength: b.strength });
    const { root } = avatar(9);
    run(r, root, person(), 0.05);
    r.blast({ tick: 100, x: spawn.x + 1, y: 0.7, z: spawn.z });
    run(r, root, person({ alive: false }), 0.1);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.key).toBe('p7');
    expect(seen[0]!.strength).toBeGreaterThan(0.5);
    r.dispose();
  });

  it('closest approach of two segments', () => {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const hit = segmentSegment(v(0, 0, 0), v(10, 0, 0), v(5, -1, 0.2), v(5, 1, 0.2));
    expect(hit.distance).toBeCloseTo(0.2);
    expect(hit.s).toBeCloseTo(0.5);
  });
});

describe('dismemberment', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });

  const sinks = (): GoreSinks & { log: string[] } => {
    const log: string[] = [];
    return { log, gush: () => log.push('gush'), burst: () => log.push('burst'), splat: () => log.push('splat'), splash: () => log.push('splash') };
  };
  const cast = (ox: number, oy: number, _oz: number, _dx: number, dy: number): number | null => (dy < -0.5 && oy > 0 ? oy : null);

  it('maps every limb zone to a part, and the torso to none', () => {
    expect(zonePart(HitZone.Torso)).toBeNull();
    expect(zonePart(HitZone.Head)).toBe('head');
    expect(zonePart(HitZone.LCalf)).toBe('Lcalf');
    expect(zonePart(HitZone.RUpperArm)).toBe('Rupperarm');
  });

  it('a blast takes more off the closer it was, the same parts every time for one body', () => {
    expect(blastParts('n1003', 50, 0.3)).toEqual([]);
    expect(blastParts('n1003', 50, 0.5)).toHaveLength(1);
    expect(blastParts('n1003', 50, 0.95)).toHaveLength(3);
    expect(blastParts('n1003', 50, 0.95)).toEqual(blastParts('n1003', 50, 0.95));
    expect(new Set(blastParts('n1003', 50, 0.95)).size).toBe(3);
  });

  it('stumps pump hard at first and bleed out', () => {
    expect(spurtStrength(0)).toBe(1);
    expect(spurtStrength(PUMP_SECONDS / 2)).toBeLessThan(0.5);
    expect(spurtStrength(PUMP_SECONDS)).toBe(0);
  });

  it('the wound shows a pale bone end in dark red meat', () => {
    const px = woundPixels(31, 64);
    const at = (x: number, y: number) => [px[(y * 64 + x) * 4]!, px[(y * 64 + x) * 4 + 1]!, px[(y * 64 + x) * 4 + 2]!];
    const bone = at(32 + 4, 32);
    expect(Math.min(...bone)).toBeGreaterThan(140);
    const meat = at(32 + 16, 32);
    expect(meat[0]!).toBeGreaterThan(meat[1]! * 3);
    expect(meat[0]!).toBeLessThan(150);
  });

  it('a cut limb flies off as a copy of the body\'s own, falls, and comes to rest on the ground; the stump spurts', () => {
    const r = new Ragdolls(physics, 8);
    const s = sinks();
    const d = new Dismember(DISMEMBER.medium, cast, s);
    r.stumps = (radius, part) => d.stump(radius, part);
    const scene = new THREE.Scene();
    scene.add(d.group);
    const { root } = avatar(11);
    scene.add(root);
    run(r, root, person(), 0.05);
    // Called before the body is down here: it waits, then cuts.
    d.call('p7', 'Rthigh', [1, 0, 0]);
    run(r, root, person({ alive: false }), 0.5, 'p7', (dt) => {
      d.settle(r, dt);
      d.update(dt);
    });
    expect(r.severed('p7')).toEqual(['Rthigh']);
    expect(d.counts.limbs).toBe(1);
    expect(d.counts.bleeders).toBe(1);
    const limb = d.group.getObjectByName('severed-limb')!;
    expect(limb).toBeDefined();
    let skinned = 0;
    limb.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned++; });
    expect(skinned).toBe(1);
    for (let t = 0; t < 4; t += 1 / 60) d.update(1 / 60);
    // At rest on the ground (y 0 here), not sunk through it or still in the air.
    const bone = limb.children.find((c) => (c as THREE.Bone).isBone)!;
    const p = bone.getWorldPosition(new THREE.Vector3());
    expect(p.y).toBeGreaterThan(-0.05);
    expect(p.y).toBeLessThan(0.4);
    expect(s.log).toContain('gush');
    expect(s.log).toContain('splat');
    d.dispose();
    expect(d.group.parent).toBeNull();
    r.dispose();
  });

  it('a limb that comes down over the bay splashes and sinks out of sight instead of hovering at street height', () => {
    const r = new Ragdolls(physics, 8);
    const s = sinks();
    // Nothing to hit below, and the water everywhere: the bay.
    const d = new Dismember(DISMEMBER.medium, () => null, s, () => true);
    r.stumps = (radius, part) => d.stump(radius, part);
    const scene = new THREE.Scene();
    scene.add(d.group);
    const { root } = avatar(11);
    scene.add(root);
    run(r, root, person(), 0.05);
    d.call('p7', 'Rthigh', [1, 0, 0]);
    run(r, root, person({ alive: false }), 0.5, 'p7', (dt) => {
      d.settle(r, dt);
      d.update(dt);
    });
    expect(d.counts.limbs).toBe(1);
    const limb = d.group.getObjectByName('severed-limb')!;
    const bone = limb.children.find((c) => (c as THREE.Bone).isBone)!;
    let lowest = Infinity;
    let t = 0;
    for (; t < 1.5; t += 1 / 60) {
      d.update(1 / 60);
      lowest = Math.min(lowest, bone.getWorldPosition(new THREE.Vector3()).y);
    }
    // It went into the water (-0.9) and kept going: not resting on it.
    expect(s.log).toContain('splash');
    expect(lowest).toBeLessThan(-0.9);
    for (; t < 12 && d.counts.limbs > 0; t += 1 / 60) d.update(1 / 60);
    expect(d.counts.limbs).toBe(0);
    d.dispose();
    r.dispose();
  });

  it('a burst head throws bone and brain that land, and leaves a neck stump', () => {
    const r = new Ragdolls(physics, 8);
    const s = sinks();
    const d = new Dismember(DISMEMBER.low, cast, s);
    r.stumps = (radius, part) => d.stump(radius, part);
    const scene = new THREE.Scene();
    scene.add(d.group);
    const { root } = avatar(13);
    scene.add(root);
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 0.2);
    expect(d.cut(r, 'p7', 'head', [0, 0, -1])).toBe(true);
    expect(d.counts.heads).toBe(1);
    expect(d.counts.chunks).toBe(DISMEMBER.low.perHead);
    expect(d.counts.limbs).toBe(0);
    expect(s.log).toContain('burst');
    // A second burst of the same head does nothing.
    expect(d.cut(r, 'p7', 'head', [0, 0, -1])).toBe(false);
    for (let t = 0; t < 3; t += 1 / 60) d.update(1 / 60);
    expect(s.log.filter((e) => e === 'splat').length).toBeGreaterThan(3);
    d.dispose();
    r.dispose();
  });
});
