import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FISH, FishKind, SCHOOLS, TICK_HZ, WATER_LEVEL } from '@game/shared';
import { fishOfKind, ReefFish } from './reef-fish';

const at = (x: number, z: number, y = -3): THREE.Vector3 => new THREE.Vector3(x, y, z);
const school = (kind: number): (typeof SCHOOLS)[number] => SCHOOLS.find((s) => s.kind === kind)!;

describe('reef fish view', () => {
  it('draws only the schools near the camera, one species at a time', () => {
    // Without assets each species is a code-built stand-in, which is enough to test what is drawn.
    const view = new ReefFish(null, 40);
    const marlin = school(FishKind.Marlin);
    view.update(100 * TICK_HZ, null, at(marlin.x, marlin.z));
    expect(view.loaded).toEqual(['marlin']);
    const near = SCHOOLS.filter((s) => Math.hypot(s.x - marlin.x, s.z - marlin.z) < 40 + Math.max(s.rx, s.rz) * 1.3 + 3).reduce((n, s) => n + s.count, 0);
    expect(view.drawn).toBe(near);
    expect(view.group.visible).toBe(true);
    // Far from every school: nothing drawn, nothing more built.
    view.update(101 * TICK_HZ, null, at(900, 900));
    expect(view.drawn).toBe(0);
    expect(view.group.visible).toBe(false);
    expect(view.loaded).toEqual(['marlin']);
    view.dispose();
    expect(view.loaded).toEqual([]);
  });

  it('leaves out speared fish until they come back', () => {
    const view = new ReefFish(null, 40);
    const s = school(FishKind.YellowfinTuna);
    const cam = at(s.x, s.z);
    view.update(10 * TICK_HZ, null, cam);
    const all = view.drawn;
    const key = SCHOOLS.slice(0, SCHOOLS.indexOf(s)).reduce((n, o) => n + o.count, 0);
    const state = { speared: [{ key, until: 20 * TICK_HZ }], startles: SCHOOLS.map(() => null) } as unknown as Parameters<ReefFish['update']>[1];
    view.update(10 * TICK_HZ, state, cam);
    expect(view.drawn).toBe(all - 1);
    view.update(21 * TICK_HZ, state, cam);
    expect(view.drawn).toBe(all);
    view.dispose();
  });

  it('says where every fish of a species is, in its habitat', () => {
    for (let kind = 0; kind < FISH.length; kind++) {
      const fish = fishOfKind(kind, 123 * TICK_HZ, null);
      expect(fish.length, FISH[kind]!.id).toBe(SCHOOLS.filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0));
      for (const f of fish) expect(f.y).toBeLessThan(WATER_LEVEL - 0.4);
    }
  });
});

describe('speared fish', () => {
  const first = SCHOOLS[0]!;
  const camera = new THREE.Vector3(first.x, WATER_LEVEL - 2, first.z + 5);
  const dead = (reef: ReefFish, delay = 0) => reef.spear(0, first.x, WATER_LEVEL - 1.5, first.z, 0, { x: 0.1, y: 0.2, z: 0.4 }, new THREE.Vector3(0, 0, -1), WATER_LEVEL - 6, delay)!;

  it('hangs on the shaft, rolls over and sinks to the bottom, lies there a while and is then gone', () => {
    const reef = new ReefFish(null, 200);
    const { mount, at, dir } = dead(reef);
    // The shaft goes in along the fish's own length (it faces -z with no turn), tip out the far side.
    expect(dir.z).toBeCloseTo(-1);
    expect(at.z).toBeLessThan(-0.2);
    reef.update(0, null, camera, 0.1);
    expect(mount.live).toBe(true);
    const y0 = new THREE.Vector3().setFromMatrixPosition(mount.matrix).y;
    for (let i = 0; i < 40; i++) reef.update(0, null, camera, 0.1);
    const y1 = new THREE.Vector3().setFromMatrixPosition(mount.matrix).y;
    expect(y1).toBeLessThan(y0 - 0.5);
    // Belly up: its up axis points down.
    expect(new THREE.Vector3(0, 1, 0).applyMatrix4(new THREE.Matrix4().extractRotation(mount.matrix)).y).toBeLessThan(-0.5);
    expect(reef.dead).toBe(1);
    for (let i = 0; i < 400; i++) reef.update(0, null, camera, 0.1);
    expect(reef.dead).toBe(0);
    // Nothing is left for its shaft to ride.
    expect(mount.live).toBe(false);
    reef.dispose();
  });

  it('waits for the shaft to arrive, and is not drawn while the camera is far from the reef', () => {
    const reef = new ReefFish(null, 200);
    const { mount } = dead(reef, 0.5);
    reef.update(0, null, camera, 0.2);
    expect(mount.live).toBe(false);
    reef.update(0, null, camera, 0.4);
    expect(mount.live).toBe(true);
    reef.update(0, null, new THREE.Vector3(first.x + 5000, 0, first.z), 0.1);
    expect(mount.live).toBe(false);
    reef.dispose();
  });

  it('keeps only the newest few', () => {
    const reef = new ReefFish(null, 200);
    for (let i = 0; i < 30; i++) dead(reef);
    expect(reef.dead).toBeLessThanOrEqual(6);
    reef.dispose();
  });
});
