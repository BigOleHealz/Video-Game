// TEMPORARY (flaky-test-hardening): candidate machine-speed workloads, timed on CI runners beside the tick.
import { performance } from 'node:perf_hooks';
import { calibrationWork } from '../src/cpu-calibration';
import { initPhysics } from '@game/shared';
import RAPIER from '../../shared/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs';

function best(fn: () => number, runs = 20, batches = 40): number {
  let sink = 0;
  for (let i = 0; i < runs * 3; i++) sink += fn();
  let b = Infinity;
  for (let k = 0; k < batches; k++) {
    const t = performance.now();
    for (let i = 0; i < runs; i++) sink += fn();
    b = Math.min(b, (performance.now() - t) / runs);
  }
  if (Number.isNaN(sink)) throw new Error('nan');
  return b;
}

// B: object, Map and array churn, branches, no transcendental math.
function churn(): number {
  const m = new Map<number, { id: number; x: number; z: number; hp: number; tags: number[] }>();
  for (let i = 0; i < 300; i++) m.set(i * 7919 % 1021, { id: i, x: i * 0.5, z: (i * 13) % 97, hp: 100, tags: [i & 3, i & 7] });
  let acc = 0;
  for (let round = 0; round < 6; round++) {
    const near: { id: number; d: number }[] = [];
    for (const [k, e] of m) {
      const dx = e.x - 75, dz = e.z - 48;
      const d = dx * dx + dz * dz;
      if (d < 2500) near.push({ id: k, d });
      e.x += (e.tags[0]! - 1.5) * 0.1;
      e.hp -= e.tags[1]! & 1;
      if (e.hp < 90) e.hp = 100;
    }
    near.sort((a, b) => a.d - b.d);
    acc += near.length + (near[0]?.d ?? 0);
    const out = new Float32Array(512);
    for (let i = 0; i < 512; i++) out[i] = (acc + i) % 17;
    acc += out[round * 11]!;
  }
  return acc;
}

let world: InstanceType<typeof RAPIER.World> | undefined;
function physics(): number {
  world!.step();
  return world!.bodies.len();
}

await initPhysics();
world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.5, 100));
for (let i = 0; i < 120; i++) {
  const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setTranslation((i % 12) * 1.1, 1 + Math.floor(i / 12) * 1.1, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5), b);
}
for (let i = 0; i < 200; i++) world.step();
const r = { math: best(calibrationWork), churn: best(churn), physics: best(physics, 10, 40) };
console.log('CALIB ' + JSON.stringify(r));
