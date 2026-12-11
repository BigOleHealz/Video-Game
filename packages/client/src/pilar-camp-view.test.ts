import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CampKind, PILAR_CAMP } from '@game/shared';
import { PilarCampView } from './pilar-camp-view';

const meshes = (view: PilarCampView): THREE.Mesh[] => view.group.children.filter((o) => (o as THREE.Mesh).isMesh && o.name === 'pilar-camp') as THREE.Mesh[];
const triangles = (ms: THREE.Mesh[]) => ms.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
const camp = PILAR_CAMP.filter((c) => c.kind === CampKind.Tent);
const middle = camp[Math.floor(camp.length / 2)]!;

describe('the camp under the highway', () => {
  it('draws the whole camp in a mesh per stretch, light enough for Low', () => {
    const view = new PilarCampView(180);
    const ms = meshes(view);
    expect(ms.length).toBeGreaterThanOrEqual(4);
    expect(ms.length).toBeLessThanOrEqual(6);
    expect(triangles(ms)).toBeLessThan(60_000);
    view.dispose();
  });

  it('shows only the stretches within reach, and none from across the bay', () => {
    const view = new PilarCampView(180);
    view.update(new THREE.Vector3(middle.x, 2, middle.z));
    const shown = meshes(view).filter((m) => m.visible).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(meshes(view).length);
    view.update(new THREE.Vector3(0, 2, 0));
    expect(meshes(view).some((m) => m.visible)).toBe(false);
    view.dispose();
  });

  it('starts the cars once, when the camp first comes near, and burns the fires within reach only', () => {
    const view = new PilarCampView(180);
    let asked = 0;
    view.onNear = () => asked++;
    view.update(new THREE.Vector3(0, 2, 0));
    expect(asked).toBe(0);
    const fires: number[] = [];
    view.flames((id) => fires.push(id));
    expect(fires).toEqual([]);
    view.update(new THREE.Vector3(middle.x, 2, middle.z));
    view.update(new THREE.Vector3(middle.x + 20, 2, middle.z));
    expect(asked).toBe(1);
    view.flames((id, x, _y, z) => {
      fires.push(id);
      expect(Math.hypot(x - middle.x - 20, z - middle.z)).toBeLessThan(180);
    });
    expect(fires.length).toBeGreaterThan(2);
    expect(new Set(fires).size).toBe(fires.length);
    view.dispose();
  });
});
