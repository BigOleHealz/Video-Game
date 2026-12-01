import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { initPhysics, MAINLAND, PhysicsWorld } from '@game/shared';
import { Ragdolls, type PersonState } from './ragdoll/ragdolls';
import { avatar } from './ragdoll/test-avatar';
import { BLEED_SECONDS, holePixels, placeHit, POUR_SECONDS, Wounds, WOUNDS } from './wounds';

const spawn = MAINLAND.spawn;
const person = (over: Partial<PersonState> = {}): PersonState => ({ id: 7, x: spawn.x, y: 0, z: spawn.z, yaw: 0, alive: true, down: false, tick: 100, ...over });

function run(r: Ragdolls, root: THREE.Object3D, s: PersonState, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    r.step(1 / 60);
    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, s.yaw, 0);
    r.track('p7', root, s, 1 / 60);
    r.afterAnimation('p7');
  }
}

/** Where a part's body is now (world). */
function partAt(r: Ragdolls, part: string): THREE.Vector3 {
  const rig = r.rigOf('p7')!;
  const p = rig.parts.find((q) => q.def.name === part)!;
  const k = rig.model.getWorldScale(new THREE.Vector3()).x;
  const q = p.bone.getWorldQuaternion(new THREE.Quaternion()).multiply(p.restInv);
  return p.capsule.center.clone().multiplyScalar(k).applyQuaternion(q).add(p.bone.getWorldPosition(new THREE.Vector3()));
}

describe('bullet wounds', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });

  it('draws a hole: dark in the middle, clear in the corners, with blood run down below it', () => {
    const px = holePixels(3, 64);
    const at = (i: number, j: number) => (j * 64 + i) * 4;
    expect(px[at(32, 32) + 3]).toBe(255);
    expect(px[at(32, 32)]).toBeLessThan(60);
    expect(px[at(0, 0) + 3]).toBe(0);
    expect(px[at(63, 63) + 3]).toBe(0);
    // The run: below the hole (row 0 is the bottom of the quad, turned down the world) blood runs straight down; none above.
    let below = 0;
    let above = 0;
    for (let j = 4; j < 16; j++) below += px[at(32, j) + 3]! > 0 ? 1 : 0;
    for (let j = 48; j < 60; j++) above += px[at(32, j) + 3]! > 0 ? 1 : 0;
    expect(below).toBeGreaterThan(6);
    expect(above).toBe(0);
  });

  it('puts the hole on the part the round hit, on the skin facing the shooter, stuck to its bone', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(4);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    const from = [chest.x, chest.y, chest.z - 6];
    const place = placeHit(r.rigOf('p7')!, [], from, [chest.x, chest.y, chest.z])!;
    expect(place.part).toBe('chest');
    // On the near side, facing back at the shooter.
    expect(place.at.z).toBeLessThan(chest.z);
    expect(place.normal.z).toBeLessThan(-0.5);
    const sinks: number[] = [];
    const wounds = new Wounds(WOUNDS.medium, { drip: (_x, y) => sinks.push(y) });
    expect(wounds.hit(r, 'p7', from, [chest.x, chest.y, chest.z])).toBe(true);
    expect(wounds.on('p7')).toEqual([{ part: 'chest', big: false }]);
    const mesh = r.rigOf('p7')!.parts.find((p) => p.def.name === 'chest')!.bone.children.find((c) => c.name === 'wound');
    expect(mesh).toBeDefined();
    // Not drawn: nothing to put it on.
    expect(wounds.hit(r, 'p99', from, [chest.x, chest.y, chest.z])).toBe(false);
    wounds.dispose();
    r.dispose();
  });

  it('a head shot wounds the head, a leg shot the leg; a part already cut off is skipped', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(5);
    run(r, root, person(), 0.05);
    const head = partAt(r, 'head');
    expect(placeHit(r.rigOf('p7')!, [], [head.x - 5, head.y, head.z], [head.x, head.y, head.z])!.part).toBe('head');
    const calf = partAt(r, 'Lcalf');
    expect(placeHit(r.rigOf('p7')!, [], [calf.x, calf.y, calf.z - 5], [calf.x, calf.y, calf.z])!.part).toMatch(/calf|thigh/);
    expect(placeHit(r.rigOf('p7')!, ['head'], [head.x - 5, head.y, head.z], [head.x, head.y, head.z])!.part).not.toBe('head');
    r.dispose();
  });

  it('bleeds while alive for a while, pours after death, then stops; pools only once the body lies still', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(6);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    let drips = 0;
    const wounds = new Wounds(WOUNDS.medium, { drip: () => drips++ });
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => true);
    expect(drips).toBeGreaterThan(1);
    // Long after: stopped.
    for (let t = 0; t < BLEED_SECONDS; t += 0.05) wounds.update(0.05, () => true);
    const before = drips;
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => true);
    expect(drips).toBe(before);
    expect(wounds.pools(() => true)).toEqual([]);
    // Killed: it pours again, then stops; once lying still, it starts a pool of its own.
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => false);
    expect(drips).toBeGreaterThan(before);
    for (let t = 0; t < POUR_SECONDS; t += 0.05) wounds.update(0.05, () => false);
    expect(wounds.pools(() => false)).toEqual([]);
    expect(wounds.pools(() => true).map((p) => p.key)).toEqual(['p7~0']);
    // Not drawn: it waits.
    const n = drips;
    wounds.update(5, () => null);
    expect(drips).toBe(n);
    wounds.dispose();
    r.dispose();
  });

  it('a close shotgun blast leaves one big torn wound and throws blood at once; the cap drops the oldest', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(7);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    let drips = 0;
    const wounds = new Wounds({ max: 3, drips: 1, pools: 1 }, { drip: () => drips++ });
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z], true);
    expect(wounds.on('p7')).toEqual([{ part: 'chest', big: true }]);
    expect(drips).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z]);
    expect(wounds.count).toBe(3);
    expect(wounds.on('p7').some((w) => w.big)).toBe(false);
    wounds.dispose();
    r.dispose();
  });

  it('a torn chest wraps round the body in pieces, none wider than the part it is on (no flap sticking out of an arm)', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(9);
    run(r, root, person(), 0.05);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    const chest = partAt(r, 'chest');
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z], true);
    const rig = r.rigOf('p7')!;
    const on = (part: string) => rig.parts.find((p) => p.def.name === part)!.bone.children.filter((c) => c.name === 'wound');
    expect(on('chest').length).toBeGreaterThan(4);
    const arm = partAt(r, 'Lupperarm');
    wounds.hit(r, 'p7', [arm.x - 3, arm.y, arm.z], [arm.x, arm.y, arm.z], true);
    const k = rig.model.getWorldScale(new THREE.Vector3()).x;
    const radius = rig.parts.find((p) => p.def.name === 'Lupperarm')!.capsule.radius * k;
    const sizes = on('Lupperarm').map((m) => m.getWorldScale(new THREE.Vector3()).x);
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(2.2 * radius + 1e-6);
    wounds.dispose();
    r.dispose();
  });

  it('goes when the body is reset (respawned, or no longer drawn)', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(8);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    r.onReset = (key) => wounds.forget(key);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    run(r, root, person({ alive: false }), 0.3);
    expect(wounds.count).toBe(1);
    run(r, root, person({ alive: true }), 0.1);
    expect(wounds.count).toBe(0);
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    r.forget('p7');
    expect(wounds.count).toBe(0);
    wounds.dispose();
    r.dispose();
  });
});
