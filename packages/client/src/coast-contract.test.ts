import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, type BlockLayout, type Land } from '@game/shared';
import { coastGround } from './coast-ground';

beforeAll(() => initPhysics());

const land: Land = {
  name: 'shared coast', kind: 'land', west: 0, east: 30, north: 0, south: 30,
  coast: { vertices: [
    { x: 0, z: 0, edge: 'sand' }, { x: 30, z: 0, edge: 'limestone' },
    { x: 30, z: 30, edge: 'limestone' }, { x: 0, z: 30, edge: 'sand' },
  ] },
  terrainHeight: (x, z) => Math.min(x, 30 - x, z, 30 - z) * 0.15,
  terrainCutouts: [{ vertices: [
    { x: 10, z: 10, edge: 'limestone' }, { x: 20, z: 10, edge: 'limestone' },
    { x: 20, z: 20, edge: 'limestone' }, { x: 10, z: 20, edge: 'limestone' },
  ] }],
};
const layout: BlockLayout = {
  bounds: { west: -5, east: 35, north: -5, south: 35 }, lands: [land],
  roads: [], buildings: [], spawn: { x: 5, z: 5, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
};

describe('coast render and server collision contract', () => {
  it('gives two independent client meshes the same walkable height as Rapier and the same skylight opening', () => {
    const physics = new PhysicsWorld(layout);
    const clients = [0, 1].map(() => new THREE.Mesh(coastGround(land), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    try {
      for (const client of clients) client.updateMatrixWorld(true);
      for (const [x, z] of [[5, 15], [25, 15], [15, 5], [15, 25], [15, 15]] as const) {
        const server = physics.surfaceRay(x, 6, z, 0, -1, 0, 10);
        const hits = clients.map((c) => new THREE.Raycaster(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0), 0, 10).intersectObject(c)[0]);
        expect(!!hits[0]).toBe(!!server);
        expect(!!hits[1]).toBe(!!server);
        if (server && hits[0] && hits[1]) {
          expect(hits[0].point.y).toBeCloseTo(6 - server.t + 0.01, 2);
          expect(hits[1].point.y).toBeCloseTo(hits[0].point.y, 5);
        }
      }
    } finally {
      physics.dispose();
      for (const client of clients) { client.geometry.dispose(); (client.material as THREE.Material).dispose(); }
    }
  });
});
