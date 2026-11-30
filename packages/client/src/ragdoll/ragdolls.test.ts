import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Axle, beachGround, CITY, HARBOR_BEACH, initPhysics, KNOCKDOWN_TICKS, MAINLAND, PhysicsWorld, TICK_DT, WATER_LEVEL } from '@game/shared';
import { buildRig, PARTS } from './rig';
import { GETUP_SECONDS, Ragdolls, type PersonState } from './ragdolls';
import { chooseImpact } from './impact';

/** Bip01 joint positions (model space, metres) from civilian-1, with parents. */
const JOINTS: [string, string | null, [number, number, number]][] = [
  ['Pelvis', null, [0, 0.923, 0]],
  ['Spine', 'Pelvis', [0, 1.044, 0.002]],
  ['L_Thigh', 'Spine', [-0.088, 0.923, 0]],
  ['L_Calf', 'L_Thigh', [-0.104, 0.499, 0.032]],
  ['L_Foot', 'L_Calf', [-0.118, 0.1, 0.063]],
  ['R_Thigh', 'Spine', [0.088, 0.923, 0]],
  ['R_Calf', 'R_Thigh', [0.104, 0.499, 0.032]],
  ['R_Foot', 'R_Calf', [0.118, 0.1, 0.063]],
  ['Spine1', 'Spine', [0, 1.168, 0.004]],
  ['Spine2', 'Spine1', [0, 1.289, 0.018]],
  ['Neck', 'Spine2', [0, 1.454, 0.072]],
  ['Head', 'Neck', [0, 1.522, 0.056]],
  ['L_Clavicle', 'Neck', [-0.077, 1.403, 0.056]],
  ['L_UpperArm', 'L_Clavicle', [-0.172, 1.38, 0.061]],
  ['L_Forearm', 'L_UpperArm', [-0.359, 1.21, 0.063]],
  ['L_Hand', 'L_Forearm', [-0.524, 1.063, -0.031]],
  ['R_Clavicle', 'Neck', [0.077, 1.403, 0.056]],
  ['R_UpperArm', 'R_Clavicle', [0.172, 1.38, 0.061]],
  ['R_Forearm', 'R_UpperArm', [0.359, 1.21, 0.063]],
  ['R_Hand', 'R_Forearm', [0.524, 1.063, -0.031]],
];

/**
 * A skinned stand-in for a Rocketbox avatar. Each bone gets an arbitrary rest rotation (as the
 * real rig's bones have), so the tests show the ragdoll doesn't depend on the rig's bone axes.
 */
function avatar(seed = 1, centimetres = false): { root: THREE.Group; model: THREE.Group; bones: Map<string, THREE.Bone> } {
  const bones = new Map<string, THREE.Bone>();
  const world = new Map<string, THREE.Matrix4>();
  let r = seed;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const [name, parent, pos] of JOINTS) {
    const bone = new THREE.Bone();
    bone.name = `Bip01_${name}`;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
    // Like the Rocketbox exports: an armature scaled 0.01 over bones laid out in centimetres.
    const w = new THREE.Matrix4().compose(new THREE.Vector3(...pos).multiplyScalar(centimetres ? 100 : 1), q, new THREE.Vector3(1, 1, 1));
    world.set(name, w);
    const local = parent ? world.get(parent)!.clone().invert().multiply(w) : w;
    local.decompose(bone.position, bone.quaternion, bone.scale);
    if (parent) bones.get(parent)!.add(bone);
    bones.set(name, bone);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 0, 0], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  const model = new THREE.Group();
  const armature = new THREE.Group();
  if (centimetres) armature.scale.setScalar(0.01);
  armature.add(bones.get('Pelvis')!);
  model.add(armature, mesh);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([...bones.values()]));
  const root = new THREE.Group();
  root.add(model);
  return { root, model, bones };
}

const at = (bone: THREE.Bone): THREE.Vector3 => bone.getWorldPosition(new THREE.Vector3());
const spawn = MAINLAND.spawn;

function person(over: Partial<PersonState> = {}): PersonState {
  return { id: 7, x: spawn.x, y: 0, z: spawn.z, yaw: 0, alive: true, down: false, tick: 100, ...over };
}

/** Runs frames at 60 fps: step, then track (the root placed where the snapshot says first). */
function run(r: Ragdolls, root: THREE.Object3D, s: PersonState, seconds: number, key = 'p7'): string {
  let mode = '';
  for (let t = 0; t < seconds; t += 1 / 60) {
    r.step(1 / 60);
    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, s.yaw, 0);
    mode = r.track(key, root, s, 1 / 60);
    r.afterAnimation(key);
  }
  return mode;
}

describe('ragdolls', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });

  it('builds a body for each part from the bind pose', () => {
    const { model } = avatar();
    const rig = buildRig(model)!;
    expect(rig.parts.map((p) => p.def.name)).toEqual(PARTS.map((p) => p.name));
    const thigh = rig.parts.find((p) => p.def.name === 'Lthigh')!;
    // Thigh capsule spans most of the 0.42 m bone, pointing down.
    expect(thigh.capsule.halfHeight * 2 + thigh.capsule.radius * 2).toBeGreaterThan(0.38);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(thigh.capsule.rotation).y).toBeLessThan(-0.9);
    expect(buildRig(new THREE.Group())).toBeNull();
  });

  it('falls on death, lies on the ground with its joints together, and goes to sleep', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(3);
    const thighLength = at(bones.get('L_Thigh')!).distanceTo(at(bones.get('L_Calf')!));
    expect(run(r, root, person(), 0.1)).toBe('anim');
    expect(run(r, root, person({ alive: false }), 4.5)).toBe('limp');
    const pelvis = at(bones.get('Pelvis')!);
    expect(pelvis.y).toBeLessThan(0.4);
    expect(pelvis.y).toBeGreaterThan(0.02);
    expect(at(bones.get('Head')!).y).toBeLessThan(0.5);
    for (const b of bones.values()) expect(Number.isFinite(at(b).x + at(b).y + at(b).z)).toBe(true);
    expect(Math.abs(at(bones.get('L_Thigh')!).distanceTo(at(bones.get('L_Calf')!)) - thighLength)).toBeLessThan(0.03);
    // It landed near where they stood.
    expect(Math.hypot(pelvis.x - spawn.x, pelvis.z - spawn.z)).toBeLessThan(1.6);
    // Settled, it freezes where it lies and hands its bodies back.
    expect(r.limp).toBe(1);
    expect(r.active).toBe(0);
    let bodies = 0;
    r.world.bodies.forEach(() => bodies++);
    expect(bodies).toBe(0);
    // A shot wakes it again.
    r.shot({ tick: 300, target: 7, from: [spawn.x + 5, 1, spawn.z], to: [pelvis.x, pelvis.y, pelvis.z], head: false });
    expect(r.active).toBe(1);
    run(r, root, person({ alive: false }), 0.3);
    expect(at(bones.get('Pelvis')!).distanceTo(pelvis)).toBeGreaterThan(0.01);
    r.dispose();
  });

  it('works the same on a centimetre armature (as the Rocketbox exports are)', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(4, true);
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 3);
    const pelvis = at(bones.get('Pelvis')!);
    expect(pelvis.y).toBeLessThan(0.4);
    expect(pelvis.y).toBeGreaterThan(0.02);
    expect(Math.hypot(pelvis.x - spawn.x, pelvis.z - spawn.z)).toBeLessThan(1.6);
    expect(at(bones.get('L_Thigh')!).distanceTo(at(bones.get('L_Calf')!))).toBeCloseTo(0.425, 1);
    r.dispose();
  });

  it('knees and elbows bend only the way they should', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(5);
    run(r, root, person(), 0.05);
    // Thrown hard by a blast in front of them, so the limbs flail.
    r.blast({ tick: 100, x: spawn.x, y: 0.7, z: spawn.z - 1.5 });
    run(r, root, person({ alive: false }), 0.02);
    for (let i = 0; i < 150; i++) {
      run(r, root, person({ alive: false }), 1 / 60);
      for (const s of ['L', 'R']) {
        const thigh = at(bones.get(`${s}_Thigh`)!);
        const knee = at(bones.get(`${s}_Calf`)!);
        const ankle = at(bones.get(`${s}_Foot`)!);
        // Model axes travel with the thigh body: the shin may fold back (+Z of the thigh frame), never forward past straight.
        const rig = buildRig(root.children[0]!)!;
        const part = rig.parts.find((p) => p.def.name === `${s}thigh`)!;
        const q = part.bone.getWorldQuaternion(new THREE.Quaternion()).multiply(part.restInv);
        const inv = q.clone().invert();
        const upper = knee.clone().sub(thigh).applyQuaternion(inv).normalize();
        const lower = ankle.clone().sub(knee).applyQuaternion(inv).normalize();
        const bend = Math.atan2(upper.clone().cross(lower).x * -1, upper.dot(lower));
        expect(bend).toBeGreaterThan(-0.2);
      }
    }
    r.dispose();
  });

  it('a blast throws the body away from it; a car carries it along', () => {
    const r = new Ragdolls(physics, 8);
    const a = avatar(7);
    run(r, a.root, person(), 0.05, 'p7');
    r.blast({ tick: 100, x: spawn.x + 3, y: 0.7, z: spawn.z });
    run(r, a.root, person({ alive: false }), 0.4, 'p7');
    expect(at(a.bones.get('Pelvis')!).x).toBeLessThan(spawn.x - 1);

    const b = avatar(9);
    const s = person({ id: 8, z: spawn.z + 6 });
    run(r, b.root, s, 0.05, 'p8');
    // A car doing 15 m/s down -Z (yaw 0), on top of them.
    r.setCars([{ id: 1, x: s.x, z: s.z + 1.8, yaw: 0, speed: 15 }]);
    run(r, b.root, { ...s, alive: false, tick: 140 }, 0.3, 'p8');
    expect(at(b.bones.get('Pelvis')!).z).toBeLessThan(s.z - 2);
    r.dispose();
  });

  it('a knocked-down body gets up and goes back to its animation', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(11);
    run(r, root, person(), 0.05);
    expect(run(r, root, person({ down: true }), 0.5)).toBe('limp');
    // Starts getting up before the server lets go, and is standing again by then.
    const before = KNOCKDOWN_TICKS * TICK_DT - 0.5;
    expect(run(r, root, person({ down: true }), before - 0.1)).toBe('blend');
    expect(r.active).toBe(0);
    expect(run(r, root, person({ down: false }), GETUP_SECONDS)).toBe('anim');
    expect(root.position.x).toBeCloseTo(spawn.x, 5);
    r.dispose();
  });

  it('a shove nobody saw the cause of is read off the server\'s slide', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(15);
    run(r, root, person(), 0.05);
    // Thrown out of a car door: the server slides them +X at 6 m/s, decelerating.
    let x = spawn.x;
    let v = 6;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      x += v / 60;
      v = Math.max(0, v - 7 / 60);
      run(r, root, person({ down: true, x }), 1 / 60);
    }
    expect(at(bones.get('Pelvis')!).x).toBeGreaterThan(spawn.x + 1);
    r.dispose();
  });

  it('bailing out of a fast car tumbles along the server\'s slide, isn\'t hit by that car, and gets up where it ends', () => {
    const r = new Ragdolls(physics, 8);
    const hits: number[] = [];
    r.onCarHit = (car) => hits.push(car);
    const { root, bones } = avatar(21);
    const z0 = spawn.z + 12;
    run(r, root, person({ z: z0 }), 0.05, 'p7');
    // Their own car, doing 20 m/s down -Z, right beside them as they go out of the door.
    r.setCars([{ id: 3, x: spawn.x + 1, z: z0, yaw: 0, speed: 20 }]);
    const launch = { vx: 0, vz: -8 };
    let z = z0;
    let v = 8;
    let top = 0;
    for (let t = 0; t < 2; t += 1 / 60) {
      z -= v / 60;
      v = Math.max(0, v - 7 / 60);
      run(r, root, person({ down: true, z, launch }), 1 / 60, 'p7');
      top = Math.max(top, at(bones.get('Pelvis')!).y);
    }
    expect(hits).toEqual([]);
    // A roll along the road, not a flight: the pelvis never gets far above standing height.
    expect(top).toBeLessThan(1.4);
    const pelvis = at(bones.get('Pelvis')!);
    expect(pelvis.z).toBeLessThan(z0 - 2);
    expect(Math.hypot(pelvis.x - spawn.x, pelvis.z - z)).toBeLessThan(1.5);
    // Getting up blends from where the body lies, with nothing to snap back over.
    run(r, root, person({ down: true, z, launch }), KNOCKDOWN_TICKS * TICK_DT - 2, 'p7');
    run(r, root, person({ z }), GETUP_SECONDS, 'p7');
    expect(Math.hypot(root.position.x - spawn.x, root.position.z - z)).toBeLessThan(0.05);
    r.dispose();
  });

  it('with a stand-up clip, the body blends into it and stays out of its gun until the clip ends', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(12);
    run(r, root, person(), 0.05);
    run(r, root, person({ down: true }), 0.5);
    let calls = 0;
    const getUp = () => { calls++; return { blend: 0.4, total: 1.6 }; };
    const frame = (s: PersonState) => { r.step(1 / 60); root.position.set(s.x, 0, s.z); return r.track('p7', root, s, 1 / 60, getUp); };
    let mode = '';
    let t = 0;
    for (; mode !== 'blend'; t += 1 / 60) mode = frame(person({ down: true }));
    expect(calls).toBe(1);
    for (let k = 0; k < 1.5 * 60; k++) expect(frame(person({ down: k < 30 }))).toBe('blend');
    for (let k = 0; k < 10; k++) mode = frame(person());
    expect(mode).toBe('anim');
    expect(calls).toBe(1);
    r.dispose();
  });

  it('respawning drops the body at once', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(13);
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 0.5);
    expect(run(r, root, person({ x: spawn.x + 20 }), 1 / 60)).toBe('anim');
    expect(r.limp).toBe(0);
    // Standing height back for the clips (they only rotate the pelvis).
    expect(at(bones.get('Pelvis')!).y).toBeGreaterThan(0.85);
    r.dispose();
  });

  it('keeps only the newest bodies simulating, and frees everything it made', () => {
    const r = new Ragdolls(physics, 2);
    const people = [0, 1, 2].map((i) => ({ ...avatar(20 + i), s: person({ id: 10 + i, x: spawn.x + i * 2 }) }));
    for (const p of people) run(r, p.root, p.s, 0.03, `p${p.s.id}`);
    for (const p of people) run(r, p.root, { ...p.s, alive: false }, 0.2, `p${p.s.id}`);
    expect(r.limp).toBe(3);
    expect(r.active).toBe(2);
    for (const p of people) r.forget(`p${p.s.id}`);
    r.step(1 / 60);
    let bodies = 0;
    r.world.bodies.forEach(() => bodies++);
    expect(bodies).toBe(0);
    expect(r.world.impulseJoints.len?.() ?? 0).toBe(0);
    r.dispose();
  });

  it('in the bay a body floats at the surface instead of sinking, and something holding it drags it about', () => {
    const r = new Ragdolls(new PhysicsWorld(CITY), 8);
    const { root, bones } = avatar(5);
    const swimmer = person({ x: 150, z: 0, y: WATER_LEVEL - 1.25 });
    run(r, root, swimmer, 0.1);
    expect(run(r, root, { ...swimmer, alive: false }, 6)).toBe('limp');
    const pelvis = at(bones.get('Pelvis')!);
    // Awash: the pelvis just under the surface, nowhere near the 9 m bay floor.
    expect(pelvis.y).toBeGreaterThan(WATER_LEVEL - 0.5);
    expect(pelvis.y).toBeLessThan(WATER_LEVEL + 0.3);
    // Jaws take hold and swim off down and away: the body follows, and is let go.
    const jaw = new THREE.Vector3(pelvis.x, WATER_LEVEL - 0.3, pelvis.z);
    for (let t = 0; t < 2.5; t += 1 / 60) {
      jaw.x += 1 / 60;
      jaw.y -= 0.6 / 60;
      r.hold('p7', jaw);
      run(r, root, { ...swimmer, alive: false }, 1 / 60);
    }
    expect(at(bones.get('Pelvis')!).distanceTo(jaw)).toBeLessThan(0.6);
    expect(at(bones.get('Pelvis')!).x - pelvis.x).toBeGreaterThan(1.8);
    r.hold('p7', null);
    // Let go, it comes back up.
    run(r, root, { ...swimmer, alive: false }, 6);
    expect(at(bones.get('Pelvis')!).y).toBeGreaterThan(WATER_LEVEL - 0.5);
    r.dispose();
  });

  it('on a beach\'s slope a body lies on the sand, not sunk into it', () => {
    const r = new Ragdolls(new PhysicsWorld(CITY), 8);
    const { root, bones } = avatar(6);
    // Up the slope, above the waterline.
    const x = HARBOR_BEACH.east + 3;
    const ground = beachGround(CITY.lands, x, -215)!;
    const walker = person({ x, z: -215, y: ground });
    run(r, root, walker, 0.1);
    expect(run(r, root, { ...walker, alive: false }, 4)).toBe('limp');
    const pelvis = at(bones.get('Pelvis')!);
    expect(pelvis.y).toBeGreaterThan(beachGround(CITY.lands, pelvis.x, pelvis.z)! + 0.03);
    expect(pelvis.y).toBeLessThan(beachGround(CITY.lands, pelvis.x, pelvis.z)! + 0.4);
    r.dispose();
  });

  it('a dead body drawn again later lies where it fell', () => {
    const r = new Ragdolls(physics, 8);
    const a = avatar(30);
    run(r, a.root, person(), 0.05);
    r.blast({ tick: 100, x: spawn.x + 3, y: 0.7, z: spawn.z });
    run(r, a.root, person({ alive: false }), 2);
    const lay = at(a.bones.get('Pelvis')!);
    r.forget('p7');
    const b = avatar(31);
    run(r, b.root, person({ alive: false }), 1 / 60);
    expect(at(b.bones.get('Pelvis')!).distanceTo(lay)).toBeLessThan(0.01);
    expect(r.active).toBe(0);
    r.dispose();
  });
});

describe('car hits', () => {
  it('reports a car knocking a standing person down, once, rig or not; a fall with no car near is not one', async () => {
    await initPhysics();
    const r = new Ragdolls(new PhysicsWorld(MAINLAND), 4);
    const hits: [number, number][] = [];
    r.onCarHit = (car, _x, _z, speed) => hits.push([car, speed]);
    const root = new THREE.Group();
    r.setCars([{ id: 42, x: spawn.x, z: spawn.z + 2, yaw: 0, speed: 14 }]);
    run(r, root, person(), 0.1);
    run(r, root, person({ down: true }), 0.5);
    expect(hits).toEqual([[42, 14]]);
    r.setCars([]);
    run(r, root, person({ id: 8 }), 0.1, 'p8');
    run(r, root, person({ id: 8, down: true }), 0.5, 'p8');
    expect(hits).toHaveLength(1);
  });
});

describe('running over a body', () => {
  it('a car rolling over a body that has settled wakes it, reports the front axle then the rear, and shoves it', async () => {
    await initPhysics();
    const r = new Ragdolls(new PhysicsWorld(MAINLAND), 4);
    const axles: number[] = [];
    r.onRunOver = (car, _x, _z, speed, axle) => {
      expect(car).toBe(5);
      expect(speed).toBeCloseTo(10);
      axles.push(axle);
    };
    const { root, bones } = avatar(11);
    run(r, root, person(), 0.1);
    run(r, root, person({ alive: false }), 4.5);
    expect(r.active).toBe(0);
    const lay = at(bones.get('Pelvis')!);
    // A car at 10 m/s heading -Z (yaw 0) straight over where they lie, from 7 m behind them to 7 m past.
    let z = lay.z + 7;
    for (let t = 0; t < 1.4; t += 1 / 60) {
      r.setCars([{ id: 5, x: lay.x, z, yaw: 0, speed: 10 }]);
      r.step(1 / 60);
      root.position.set(spawn.x, 0, spawn.z);
      r.track('p7', root, person({ alive: false }), 1 / 60);
      r.afterAnimation('p7');
      z -= 10 / 60;
    }
    expect(axles).toEqual([Axle.Front, Axle.Rear]);
    expect(at(bones.get('Pelvis')!).distanceTo(lay)).toBeGreaterThan(0.1);
    r.dispose();
  });
});

describe('chooseImpact', () => {
  const me = { id: 5, x: 0, z: 0 };
  it('prefers a nearby blast, then a fast car, then a shot that hit them', () => {
    const shot = { tick: 10, target: 5, from: [0, 1.4, 10] as const, to: [0, 1.4, 0] as const, head: false };
    const car = { x: 0, z: 2.5, yaw: 0, speed: 12 };
    expect(chooseImpact(me, 10, [shot], [{ tick: 9, x: 2, y: 0.7, z: 0 }], [car]).kind).toBe('blast');
    expect(chooseImpact(me, 10, [shot], [{ tick: 9, x: 20, y: 0.7, z: 0 }], [car]).kind).toBe('car');
    expect(chooseImpact(me, 10, [shot], [], [{ ...car, speed: 1 }])).toMatchObject({ kind: 'shot', dz: -1 });
    expect(chooseImpact(me, 60, [shot], [], []).kind).toBe('none');
    expect(chooseImpact({ ...me, id: 6 }, 10, [shot], [], []).kind).toBe('none');
  });
});
