import { beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { asset, loadGlb as load } from '../test/glb';
import { initPhysics, MAINLAND, PhysicsWorld } from '@game/shared';
import { Ragdolls } from './ragdolls';
import { buildRig } from './rig';
import { GAITS, Locomotion, type ClipInfo } from '../locomotion';

const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

beforeAll(async () => {
  await initPhysics();
});

it('the real Rocketbox rig: someone shot dead mid-sprint pitches forward and lies on the ground', async () => {
  const model = (await load('models/characters/civilian-1.glb')).scene;
  const clips = (await load('animations/rocketbox/female.glb')).animations;
  const info = JSON.parse(readFileSync(asset('animations/rocketbox/female.json'), 'utf8')) as Record<(typeof GAITS)[number], ClipInfo>;
  expect(buildRig(model)).not.toBeNull();
  const root = new THREE.Group();
  root.add(model);
  const loco = new Locomotion(model, new Map(clips.map((c) => [c.name, c])), info);
  const r = new Ragdolls(new PhysicsWorld(MAINLAND), 8);
  const { x } = MAINLAND.spawn;
  let z = MAINLAND.spawn.z;
  const pelvis = model.getObjectByName('Bip01_Pelvis')!;
  const head = model.getObjectByName('Bip01_Head')!;
  let lowestHead = Infinity;
  for (let i = 0; i < 300; i++) {
    const alive = i < 60;
    if (alive) z -= 5 / 60; // sprinting toward -Z
    r.step(1 / 60);
    root.position.set(x, 0, z);
    root.rotation.set(0, 0, 0);
    const mode = r.track('n1', root, { id: 1, x, y: 0, z, yaw: 0, alive, down: false, tick: 100 + i }, 1 / 60);
    if (mode !== 'limp') loco.update(1 / 60, root.position);
    // Momentum carries the body on forwards; it never flips up over its head.
    if (!alive) {
      expect(at(pelvis).y).toBeLessThan(1.05);
      lowestHead = Math.min(lowestHead, at(head).y);
    }
  }
  const p = at(pelvis);
  expect(p.y).toBeLessThan(0.3);
  expect(p.z).toBeLessThan(z - 0.5);
  expect(p.z).toBeGreaterThan(z - 5);
  expect(lowestHead).toBeLessThan(0.3);
  r.dispose();
});

it('the real Rocketbox rig: knocked down by a car, then back on their feet in the walk clip', async () => {
  const model = (await load('models/characters/civilian-2.glb')).scene;
  const clips = (await load('animations/rocketbox/male.glb')).animations;
  const info = JSON.parse(readFileSync(asset('animations/rocketbox/male.json'), 'utf8')) as Record<(typeof GAITS)[number], ClipInfo>;
  const root = new THREE.Group();
  root.add(model);
  const loco = new Locomotion(model, new Map(clips.map((c) => [c.name, c])), info);
  const r = new Ragdolls(new PhysicsWorld(MAINLAND), 8);
  const { x, z } = MAINLAND.spawn;
  const head = model.getObjectByName('Bip01_Head')!;
  const frame = (i: number, down: boolean, sx = x) => {
    r.step(1 / 60);
    root.position.set(sx, 0, z);
    root.rotation.set(0, 0, 0);
    const mode = r.track('n2', root, { id: 2, x: sx, y: 0, z, yaw: 0, alive: true, down, tick: 100 + i }, 1 / 60);
    if (mode !== 'limp') loco.update(1 / 60, root.position);
    r.afterAnimation('n2');
    return mode;
  };
  for (let i = 0; i < 10; i++) frame(i, false);
  // A car doing 10 m/s along +X (yaw -90°) clips them.
  r.setCars([{ id: 1, x: x - 2.4, z, yaw: -Math.PI / 2, speed: 10 }]);
  let lowest = Infinity;
  let i = 10;
  for (; i < 100; i++) {
    frame(i, true);
    lowest = Math.min(lowest, at(head).y);
  }
  expect(lowest).toBeLessThan(0.5);
  // The car has driven on by the time they get up (one still touching them at speed would knock them down again).
  r.setCars([]);
  for (; i < 300; i++) frame(i, i < 80 + 78);
  expect(frame(i, false)).toBe('anim');
  expect(at(head).y).toBeGreaterThan(1.4);
  r.dispose();
});
