import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PALM_CAY, palmCayHeight } from '../../../shared/src/world/palm-cay';
import { SUNBREAK_CAVE_MESH } from '../../../shared/src/sunbreak-caves';
import { SunbreakCavesView } from './sunbreak-caves-view';

describe('Sunbreak cave view', () => {
  it('draws the shared collision triangles, lights the visitor at night and releases near detail', () => {
    const view = new SunbreakCavesView(PALM_CAY);
    const camera = { x: 340, z: 110 };
    const visitor = { x: 340, y: 0.55, z: 110 };
    view.update(camera, visitor, 1, palmCayHeight);
    expect(view.loaded).toBe(true);
    expect(view.triangles).toBe(SUNBREAK_CAVE_MESH.indices.length / 3);
    const rock = view.group.children.find((c) => c.name === 'shared Sunbreak cave rock') as THREE.Mesh;
    expect(rock.geometry.getAttribute('position').array).toBe(SUNBREAK_CAVE_MESH.positions);
    const lamp = view.group.children.find((c) => c.name === 'automatic Sunbreak cave light') as THREE.PointLight;
    expect(lamp.intensity).toBeGreaterThan(0);
    view.update(camera, visitor, 0, palmCayHeight);
    expect(lamp.intensity).toBe(0);
    view.update({ x: 1000, z: 1000 }, visitor, 1, palmCayHeight);
    expect(view.loaded).toBe(false);
    view.update(camera, visitor, 1, palmCayHeight);
    expect(view.loaded).toBe(true);
    view.dispose();
  });
});
