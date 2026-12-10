import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Axle, beachGround, CHEETAH, CITY, HARBOR_BEACH, initPhysics, KNOCKDOWN_TICKS, MAINLAND, PhysicsWorld, TICK_DT, WATER_LEVEL } from '@game/shared';
import { buildRig, PARTS } from './rig';
import { CRUSH_FLAT, CRUSH_SECONDS, CRUSH_SPREAD, crushSquash, GETUP_SECONDS, GRIP_EASE, Ragdolls, type PersonState } from './ragdolls';
import { chooseImpact, shotPush } from './impact';
import { avatar } from './test-avatar';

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

  it('a close shotgun kill throws the body back a metre or two; a pistol round only tips it the way the round went', () => {
    // Shot from 3 m east (+x) heading west: a shell's 9 pellets on one tick, or one pistol round.
    const thrown = (id: number, pellets: number, range: number): number => {
      const r = new Ragdolls(physics, 8);
      const a = avatar(id);
      const s = person({ id, z: spawn.z + id * 4 });
      run(r, a.root, s, 0.05, `p${id}`);
      for (let i = 0; i < pellets; i++) r.shot({ tick: 100, target: id, from: [s.x + range, 1.3, s.z], to: [s.x, 1.1 + i * 0.02, s.z + (i % 3 - 1) * 0.06], head: false });
      const from = at(a.bones.get('Pelvis')!).x;
      run(r, a.root, { ...s, alive: false }, 1.5, `p${id}`);
      const moved = from - at(a.bones.get('Pelvis')!).x;
      r.dispose();
      return moved;
    };
    const blast = thrown(21, 9, 3);
    const far = thrown(22, 9, 13);
    const pistol = thrown(23, 1, 3);
    expect(blast).toBeGreaterThan(1.5);
    expect(blast).toBeLessThan(3.5);
    expect(far).toBeLessThan(blast);
    expect(pistol).toBeGreaterThan(0.05);
    expect(pistol).toBeLessThan(blast / 2);
  });

  it('crushed under rubble (the server says so), the body is driven down, flattened and splayed, and stays flat when drawn again', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(3);
    const gored: string[] = [];
    r.onCrushDeath = (key) => gored.push(key);
    run(r, root, person(), 0.1);
    r.crush(7, 101);
    expect(run(r, root, person({ alive: false, tick: 102 }), 2)).toBe('limp');
    expect(gored).toEqual(['p7']);
    expect(r.crushed('p7')).toBe(true);
    // Flattened to a sixth of itself from the ground, and spread wider.
    expect(root.scale.y).toBeCloseTo(CRUSH_FLAT, 2);
    expect(root.scale.x).toBeCloseTo(CRUSH_SPREAD, 2);
    expect(at(bones.get('Head')!).y).toBeLessThan(0.12);
    expect(at(bones.get('Pelvis')!).y).toBeLessThan(0.12);
    // Out of view and back: still flat. Respawned: whole again.
    r.forget('p7');
    expect(root.scale.y).toBe(1);
    run(r, root, person({ alive: false, tick: 200 }), 0.1);
    expect(root.scale.y).toBeCloseTo(CRUSH_FLAT, 2);
    run(r, root, person({ alive: true, tick: 400 }), 0.1);
    expect(root.scale.y).toBe(1);
  });

  it('a death with no word of rubble is no crush, and the flattening is quick with a little give', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(3);
    r.onCrushDeath = () => { throw new Error('not crushed'); };
    run(r, root, person(), 0.1);
    // Someone else was crushed; not them.
    r.crush(8, 101);
    run(r, root, person({ alive: false, tick: 102 }), 1);
    expect(root.scale.y).toBe(1);
    expect(r.crushed('p7')).toBe(false);
    expect(crushSquash(0)).toBe(0);
    expect(crushSquash(CRUSH_SECONDS / 2)).toBeGreaterThan(0);
    expect(crushSquash(CRUSH_SECONDS * 1.5)).toBeGreaterThan(1);
    expect(crushSquash(1)).toBe(1);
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

  it('getting up turns the body from how it lay to the clip\'s pose over the blend, not all at once at its end', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(14);
    // The clip's pose: what a mixer writes into the bones every frame before afterAnimation (here, the bind pose).
    const clip = new Map([...bones.values()].map((b) => [b, b.quaternion.clone()]));
    const pose = () => { for (const [b, q] of clip) b.quaternion.copy(q); };
    // The pelvis: the root of the chain, so its blend isn't compounded by its parents'.
    const hips = () => bones.get('Pelvis')!.getWorldQuaternion(new THREE.Quaternion());
    root.position.set(spawn.x, 0, spawn.z);
    root.updateMatrixWorld(true);
    const standing = hips();
    const getUp = () => ({ blend: 0.6, total: 1 });
    const frame = (s: PersonState) => {
      r.step(1 / 60);
      root.position.set(s.x, 0, s.z);
      pose();
      const mode = r.track('p7', root, s, 1 / 60, getUp);
      r.afterAnimation('p7');
      return mode;
    };
    frame(person());
    for (let k = 0; k < 30; k++) frame(person({ down: true }));
    let mode = '';
    for (let k = 0; mode !== 'blend' && k < 600; k++) mode = frame(person({ down: true }));
    expect(mode).toBe('blend');
    const lying = hips().angleTo(standing);
    expect(lying).toBeGreaterThan(0.5);
    // Halfway through the blend it's well on its way up, not still lying as it fell.
    for (let k = 0; k < 18; k++) frame(person({ down: true }));
    const mid = hips().angleTo(standing);
    expect(mid).toBeLessThan(lying * 0.8);
    expect(mid).toBeGreaterThan(lying * 0.1);
    r.dispose();
  });

  it('a shove nobody saw the cause of is read off the server\'s slide', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(15);
    run(r, root, person(), 0.05);
    // Thrown out of a car door: the server slides them -X at 6 m/s, decelerating (out over the road: the tower's wall is
    // a metre and a half the other way, and stopped the body short of where the slide went).
    let x = spawn.x;
    let v = 6;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      x -= v / 60;
      v = Math.max(0, v - 7 / 60);
      run(r, root, person({ down: true, x }), 1 / 60);
    }
    expect(at(bones.get('Pelvis')!).x).toBeLessThan(spawn.x - 1);
    r.dispose();
  });

  it('a driver thrown out of a car and first drawn already down tumbles out with the shove, not folding where they appear', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(23);
    // A pooled view last drawn somewhere else: its matrices still say so when it's placed on the first frame.
    root.position.set(spawn.x + 30, 0, spawn.z - 30);
    root.updateMatrixWorld(true);
    // Never seen standing: the server put them on the road mid-throw, sliding +X.
    const launch = { vx: 3.9, vz: 0, thrown: true };
    // Drawn standing for the first frame, so the body is built from an animated skeleton, not the model's unposed one.
    expect(run(r, root, person({ down: true, launch }), 1 / 60, 'n40')).toBe('anim');
    let x = spawn.x;
    let v = 3.9;
    for (let t = 0; t < 1; t += 1 / 60) {
      run(r, root, person({ down: true, x, launch }), 1 / 60, 'n40');
      x += v / 60;
      v = Math.max(0, v - 7 / 60);
    }
    const pelvis = at(bones.get('Pelvis')!);
    expect(pelvis.x).toBeGreaterThan(spawn.x + 0.6);
    expect(Math.abs(pelvis.z - spawn.z)).toBeLessThan(1);
    // Down on the road, not gliding along upright: the head is no higher than a body lying on it.
    expect(at(bones.get('Head')!).y).toBeLessThan(0.6);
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

  it('a body forgotten while it lies (our own, hidden for the kill cam) stands back up when drawn alive again', () => {
    const r = new Ragdolls(physics, 8);
    const { root, bones } = avatar(14);
    run(r, root, person(), 0.05);
    r.crush(7, 101);
    run(r, root, person({ alive: false, tick: 102 }), 1);
    expect(at(bones.get('Pelvis')!).y).toBeLessThan(0.12);
    // Hidden (the kill cam draws a stand-in), so not tracked: swept.
    r.step(1 / 60);
    r.sweep();
    expect(r.limp).toBe(0);
    // Respawned: drawn fresh, alive. The clips only rotate the pelvis, so its height must already be back.
    expect(run(r, root, person({ x: spawn.x + 20, tick: 400 }), 1 / 60)).toBe('anim');
    expect(root.scale.y).toBe(1);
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

  it("an alligator's jaws pin a knocked-down swimmer crosswise at the waist and spin them with its roll, then let go", () => {
    const world = new PhysicsWorld(CITY);
    // Open water, nothing solid for the body to rest on or be propped by (the ragdoll world copies statics from round
    // the body): what the grip does is all that's tested. If something gets built here, move the spot.
    const X = 60;
    const Z = -120;
    let near = 0;
    world.forEachStaticNear(X, 0, Z, 30, 30, 30, () => near++);
    expect(near).toBe(0);
    const r = new Ragdolls(world, 8);
    const { root, bones } = avatar(5);
    // Treading water, upright: the jaws have to turn the body a quarter turn to hold it across them.
    const swimmer = person({ x: X, z: Z, y: WATER_LEVEL - 1.25 });
    run(r, root, swimmer, 0.1);
    expect(run(r, root, { ...swimmer, down: true }, 0.3)).toBe('limp');
    // Its head points down -Z at the surface; the roll turns it about its own length.
    const jaws = new THREE.Matrix4();
    const place = new THREE.Vector3(X, WATER_LEVEL - 0.1, Z - 0.5);
    const spin = (angle: number) => jaws.compose(place, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle), new THREE.Vector3(1, 1, 1));
    const pelvis = () => at(bones.get('Pelvis')!);
    const chest = () => at(bones.get('Spine1')!);
    const spine = () => chest().sub(pelvis()).normalize();
    let angle = 0;
    // Swung in, the trunk goes round with the hips: it doesn't stand up out of the water first and lie down later.
    let upright = 0;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      r.grip('p7', spin(angle));
      run(r, root, { ...swimmer, down: true }, 1 / 60);
      if (t > GRIP_EASE + 0.05) upright = Math.max(upright, spine().y);
    }
    expect(upright).toBeLessThan(0.45);
    expect(r.gripped('p7')).toBe(true);
    // In the jaws, across them: the spine runs out sideways (along X), not along the animal.
    expect(pelvis().distanceTo(place)).toBeLessThan(0.3);
    const across = spine();
    expect(Math.abs(across.x)).toBeGreaterThan(0.8);
    // Rolled half a turn: the body goes round with it, the chest now out the other side.
    const before = Math.sign(across.x);
    for (let t = 0; t < 0.6; t += 1 / 60) {
      angle += Math.PI / 36;
      r.grip('p7', spin(angle));
      run(r, root, { ...swimmer, down: true }, 1 / 60);
    }
    const after = spine();
    expect(Math.sign(after.x)).toBe(-before);
    for (const b of bones.values()) expect(Number.isFinite(at(b).x + at(b).y + at(b).z)).toBe(true);
    // Let go: free again, it floats off rather than staying stuck where the jaws were.
    r.grip('p7', null);
    expect(r.gripped('p7')).toBe(false);
    run(r, root, { ...swimmer, down: true }, 1);
    expect(pelvis().y).toBeGreaterThan(WATER_LEVEL - 0.8);
    r.dispose();
  });

  it('jaws shutting turn the pelvis into their hold over the ease, not in one step at its end', () => {
    const world = new PhysicsWorld(CITY);
    const r = new Ragdolls(world, 8);
    const { root, bones } = avatar(9);
    const swimmer = person({ x: 60, z: -120, y: WATER_LEVEL - 1.25 });
    run(r, root, swimmer, 0.1);
    run(r, root, { ...swimmer, down: true }, 0.3);
    const jaws = new THREE.Matrix4().compose(new THREE.Vector3(60, WATER_LEVEL - 0.1, -120.5), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    const turn = () => bones.get('Pelvis')!.getWorldQuaternion(new THREE.Quaternion());
    const start = turn();
    const steps: number[] = [];
    let last = start;
    for (let t = 0; t < GRIP_EASE + 0.1; t += 1 / 60) {
      r.grip('p7', jaws);
      run(r, root, { ...swimmer, down: true }, 1 / 60);
      const now = turn();
      steps.push(now.angleTo(last));
      last = now;
    }
    const total = last.angleTo(start);
    expect(total).toBeGreaterThan(1);
    // No single frame carries more than half the turn (it used to snap the whole way in the ease's last frame).
    expect(Math.max(...steps)).toBeLessThan(total / 2);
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

describe('hit by a car as drawn', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });
  /** How deep (m) any joint below the bonnet is inside a car's lower body (0 when clear of it). */
  function inside(bones: Map<string, THREE.Bone>, car: { x: number; z: number; yaw: number }): number {
    let worst = 0;
    for (const b of bones.values()) {
      const p = at(b);
      if (p.y > 0.85 || p.y < 0.35) continue;
      const fx = -Math.sin(car.yaw);
      const fz = -Math.cos(car.yaw);
      const along = (p.x - car.x) * fx + (p.z - car.z) * fz;
      const side = (p.x - car.x) * -fz + (p.z - car.z) * fx;
      worst = Math.max(worst, Math.min(CHEETAH.halfLength - Math.abs(along), CHEETAH.halfWidth - Math.abs(side)));
    }
    return worst;
  }

  for (const speed of [6, 15, 28]) {
    it(`at ${speed} m/s the body goes down where the bumper meets it and never sinks into the car, before the server's word`, () => {
      const r = new Ragdolls(physics, 8);
      const hits: number[] = [];
      r.onCarHit = (car) => hits.push(car);
      const { root, bones } = avatar(31);
      const s = person({ z: spawn.z + 20 });
      run(r, root, s, 0.1, 'p7');
      // A car down -Z (yaw 0) at `speed`, its nose 3 m short of them; the server's word comes 150 ms after it touches.
      const car = { id: 5, x: s.x + 0.3, z: s.z + CHEETAH.halfLength + 3, yaw: 0, speed };
      let touched = -1;
      let limpAt = -1;
      let worst = 0;
      for (let f = 0; f < 120; f++) {
        car.z -= speed / 60;
        r.setCars([{ ...car }]);
        if (touched < 0 && car.z - CHEETAH.halfLength < s.z + 0.3) touched = f;
        const down = touched >= 0 && f >= touched + 9;
        const mode = run(r, root, { ...s, down, tick: 100 + f }, 1 / 60, 'p7');
        if (mode === 'limp' && limpAt < 0) limpAt = f;
        worst = Math.max(worst, inside(bones, car));
      }
      expect(touched).toBeGreaterThan(0);
      expect(limpAt).toBe(touched);
      expect(worst).toBeLessThan(0.12);
      // Thrown on the way the car was going, once.
      expect(at(bones.get('Pelvis')!).z).toBeLessThan(s.z - 1);
      expect(hits).toEqual([5]);
      r.dispose();
    });
  }

  it('a hit the server never confirms gets back up', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(32);
    const s = person({ z: spawn.z + 20 });
    run(r, root, s, 0.1, 'p7');
    r.setCars([{ id: 5, x: s.x, z: s.z + CHEETAH.halfLength + 0.1, yaw: 0, speed: 10 }]);
    expect(run(r, root, s, 1 / 60, 'p7')).toBe('limp');
    r.setCars([]);
    expect(run(r, root, s, 0.4, 'p7')).toBe('limp');
    run(r, root, s, 0.3 + GETUP_SECONDS, 'p7');
    expect(run(r, root, s, 1 / 60, 'p7')).toBe('anim');
    r.dispose();
  });

  it('someone standing is drawn against a car they are inside, not in its body', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(33);
    const s = person({ z: spawn.z + 20 });
    // Stopped with its bonnet over where they stand.
    r.setCars([{ id: 5, x: s.x, z: s.z + 1.5, yaw: 0, speed: 0 }]);
    expect(run(r, root, s, 0.1, 'p7')).toBe('anim');
    expect(root.position.z).toBeLessThan(s.z + 1.5 - CHEETAH.halfLength - 0.29);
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
    // Regression: on a slow frame the death is drawn a second or two after the round that caused it arrived; the
    // body still takes that round's push. Long after, it doesn't.
    expect(chooseImpact(me, 70, [shot], [], [])).toMatchObject({ kind: 'shot' });
    expect(chooseImpact(me, 120, [shot], [], []).kind).toBe('none');
    expect(chooseImpact({ ...me, id: 6 }, 10, [shot], [], []).kind).toBe('none');
  });

  it('counts a shell\'s pellets on one tick as one shot, and any pellet to the head makes it a head shot', () => {
    const pellet = (i: number, head = false) => ({ tick: 10, target: 5, from: [0, 1.4, 4] as const, to: [i * 0.05, 1.2, 0] as const, head });
    const blast = chooseImpact(me, 10, [pellet(0), pellet(1), pellet(2, true), pellet(3)], [], []);
    expect(blast).toMatchObject({ kind: 'shot', pellets: 4, head: true });
    expect(blast.kind === 'shot' && blast.range).toBeCloseTo(4, 1);
    // Another shooter's round that tick isn't one of them.
    expect(chooseImpact(me, 10, [pellet(0), { ...pellet(1), from: [9, 1.4, 0] as const }], [], [])).toMatchObject({ pellets: 1 });
  });
});

describe('shotPush', () => {
  it('throws harder up close with a shotgun, less with range, and gives a head shot its snap', () => {
    expect(shotPush(9, 2, false).whole).toBeGreaterThan(shotPush(9, 12, false).whole);
    expect(shotPush(9, 2, false).whole).toBeGreaterThan(shotPush(1, 2, false).whole * 3);
    expect(shotPush(1, 5, true).local).toBeGreaterThan(shotPush(1, 5, false).local);
  });
});
