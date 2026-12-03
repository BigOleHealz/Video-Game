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
