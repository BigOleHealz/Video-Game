import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PropKind, type KnockableProp } from '@game/shared';
import type { AssetLibrary } from './assets';
import { StreetFurnitureView } from './street-furniture';

/** An asset library holding one box model for every street model id. */
const library = (): AssetLibrary => ({
  has: () => true,
  gltf: () => Promise.resolve({ scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())) }),
}) as unknown as AssetLibrary;

const bins = (xs: number[]): KnockableProp[] => xs.map((x, id) => ({ id, kind: PropKind.Bin, x, z: 0, yaw: 0 }));
const mesh = (view: StreetFurnitureView) => view.group.children[0] as THREE.InstancedMesh;
const positions = (m: THREE.InstancedMesh) => Array.from({ length: m.count }, (_, i) => {
  const at = new THREE.Matrix4();
  m.getMatrixAt(i, at);
  return Math.round(new THREE.Vector3().setFromMatrixPosition(at).x);
});

/** Loads the models and runs the frames that draw every item once (so each model is on the GPU), with the camera at (x, z). */
async function loaded(view: StreetFurnitureView, x = 0, z = 0): Promise<void> {
  await view.load(library(), async () => {});
  for (let i = 0; i < 4; i++) view.update(x, z);
}

describe('street furniture view', () => {
  it('draws every item for its first frames, so a model with nothing in range is still on the GPU, then only those in range', async () => {
    const view = new StreetFurnitureView(bins([0, 30, 100, 300]), 50);
    await view.load(library(), async () => {});
    view.update(0, 0);
    expect(mesh(view).count).toBe(4);
    expect(view.ready).toBe(false);
    for (let i = 0; i < 3; i++) view.update(0, 0);
    expect(view.ready).toBe(true);
    expect(positions(mesh(view))).toEqual([0, 30]);
  });

  it('draws only the items within its range of the camera, and picks again as the camera moves', async () => {
    const view = new StreetFurnitureView(bins([0, 30, 100, 300]), 50);
    await loaded(view);
    expect(positions(mesh(view))).toEqual([0, 30]);
    view.update(1, 0);
    expect(mesh(view).count).toBe(2);
    view.update(280, 0);
    expect(positions(mesh(view))).toEqual([300]);
  });

  it('draws everything with no range, and casts shadows only where the tier gives props shadows', async () => {
    const all = new StreetFurnitureView(bins([0, 30, 100, 3000]));
    await loaded(all);
    expect(mesh(all).count).toBe(4);
    expect(mesh(all).castShadow).toBe(true);
    const low = new StreetFurnitureView(bins([0]), 50, false);
    await low.load(library(), async () => {});
    expect(mesh(low).castShadow).toBe(false);
  });

  it('moves a knocked item where it lies, in or out of range, and back when it stands again', async () => {
    const view = new StreetFurnitureView(bins([0, 30]), 50);
    await loaded(view);
    view.place(1, { x: 40, y: 0.2, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    view.update(0, 0);
    expect(positions(mesh(view))).toEqual([0, 40]);
    view.place(0, { x: 200, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    view.update(0, 0);
    expect(positions(mesh(view))).toEqual([40]);
    view.place(0, null);
    view.update(0, 0);
    expect(positions(mesh(view))).toEqual([0, 40]);
  });
});
