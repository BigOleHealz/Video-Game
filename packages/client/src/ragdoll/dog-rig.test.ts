import { beforeAll, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { loadGlb as load } from '../test/glb';
import { DOG_BODY_Y, DOG_FRONT_LEG, DOG_HEAD, DOG_HEAD_RADIUS, DOG_HEAD_Y, DOG_HIND_LEG, DOG_RUMP, DOG_SHOULDER, DogAct, initPhysics, MAINLAND, PhysicsWorld } from '@game/shared';
import { Ragdolls } from './ragdolls';
import { buildRig, DOG_RIG } from './rig';
import { DOG_SCALE, DogsView } from '../dogs-view';

const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

beforeAll(async () => {
  await initPhysics();
});

/** The dog as the view draws it: the model scaled down and turned to face -Z under a root at its feet. */
async function drawnDog() {
  const gltf = await load('models/dog/pitbull.glb');
  const model = gltf.scene;
  model.scale.setScalar(DOG_SCALE);
  model.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.add(model);
  root.updateMatrixWorld(true);
  return { root, model, clips: gltf.animations };
}

it('the dog model has its clips and a dog rig with the people part names (so gore takes its legs and head)', async () => {
  const { model, clips } = await drawnDog();
  expect(clips.map((c) => c.name).sort()).toEqual(['bark', 'eat', 'idle', 'run', 'sit', 'walk']);
  const rig = buildRig(model)!;
  expect(rig).not.toBeNull();
  expect(rig.spec).toBe(DOG_RIG);
  expect(rig.parts.map((p) => p.def.name)).toEqual(expect.arrayContaining(['pelvis', 'chest', 'head', 'Lthigh', 'Rcalf', 'Lupperarm', 'Rforearm']));
});

it('stands in its idle clip where the server traces it, so a round goes in where the player sees the dog', async () => {
  const { root, model, clips } = await drawnDog();
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clips.find((c) => c.name === 'idle')!).play();
  mixer.update(0.3);
  root.updateMatrixWorld(true);
  // The root faces -Z, so "ahead" along its facing is -z.
  const head = at(model.getObjectByName('Head_M_026')!);
  expect(head.y).toBeCloseTo(DOG_HEAD_Y, 1);
  expect(-head.z).toBeGreaterThan(DOG_HEAD - DOG_HEAD_RADIUS * 1.5);
  expect(-head.z).toBeLessThan(DOG_HEAD + DOG_HEAD_RADIUS);
  const chest = at(model.getObjectByName('Chest_M_016')!);
  expect(chest.y).toBeCloseTo(DOG_BODY_Y, 1);
  expect(-chest.z).toBeLessThan(DOG_SHOULDER + 0.05);
  const rump = at(model.getObjectByName('backRump_L_038')!);
  expect(-rump.z).toBeGreaterThan(DOG_RUMP - 0.05);
  expect(-rump.z).toBeLessThan(DOG_RUMP + 0.1);
  const front = at(model.getObjectByName('frontAnkle_L_036')!);
  const hind = at(model.getObjectByName('backAnkle_L_041')!);
  expect(Math.abs(-front.z - DOG_FRONT_LEG)).toBeLessThan(0.08);
  expect(Math.abs(-hind.z - DOG_HIND_LEG)).toBeLessThan(0.08);
});

it('the real dog rig: shot dead mid-run it drops and lies on its side on the ground', async () => {
  const { root, model } = await drawnDog();
  const r = new Ragdolls(new PhysicsWorld(MAINLAND), 8);
  const { x } = MAINLAND.spawn;
  let z = MAINLAND.spawn.z;
  const spine = model.getObjectByName('Spine1_M_014')!;
  const head = model.getObjectByName('Head_M_026')!;
  let mode = 'anim';
  for (let i = 0; i < 240; i++) {
    const alive = i < 30;
    if (alive) z -= 6 / 60;
    r.step(1 / 60);
    root.position.set(x, 0, z);
    root.rotation.set(0, 0, 0);
    mode = r.track('d1', root, { id: 0xe880, x, y: 0, z, yaw: 0, alive, down: false, tick: 100 + i }, 1 / 60);
    r.afterAnimation('d1');
  }
  expect(mode).toBe('limp');
  // Lying down: its back and head on the ground, not stood on its legs or flung off somewhere.
  expect(at(spine).y).toBeLessThan(0.3);
  expect(at(head).y).toBeLessThan(0.35);
  expect(Math.abs(at(spine).z - z)).toBeLessThan(2.5);
  r.dispose();
});

it('plays the clip for what the server says it is doing', () => {
  expect(DogsView.clipFor({ act: DogAct.Move, speed: 0 }).clip).toBe('idle');
  expect(DogsView.clipFor({ act: DogAct.Move, speed: 1.3 }).clip).toBe('walk');
  expect(DogsView.clipFor({ act: DogAct.Attack, speed: 7.5 }).clip).toBe('run');
  expect(DogsView.clipFor({ act: DogAct.Bark, speed: 0 }).clip).toBe('bark');
  expect(DogsView.clipFor({ act: DogAct.Sit, speed: 0 }).clip).toBe('sit');
  expect(DogsView.clipFor({ act: DogAct.Sniff, speed: 0 }).clip).toBe('eat');
});
