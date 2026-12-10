import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { AIRPORT_TOWER, TOWER_STAIR_CORE, TOWER_HATCH } from '@game/shared';
import { AirportTowerView, towerParts } from './airport-tower-view';

describe('the airport tower view', () => {
  it('is one mesh in a few thousand triangles (most of them the stair), from the ground to the mast top over its own plan', () => {
    const view = new AirportTowerView(false, 720);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    expect(meshes.length).toBe(1);
    const g = meshes[0]!.geometry;
    expect(g.getAttribute('position').count / 3).toBeLessThan(7000);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const T = AIRPORT_TOWER;
    expect(b.min.y).toBeCloseTo(0, 6);
    expect(b.max.y).toBeGreaterThan(T.mastTop);
    expect(b.max.y).toBeLessThan(T.mastTop + 1);
    expect(b.min.x).toBeGreaterThan(T.x - T.baseX - 0.5);
    expect(b.max.x).toBeLessThan(T.x + T.baseX + 0.5);
    expect(b.min.z).toBeGreaterThan(T.z - T.cab - 2.5);
    expect(b.max.z).toBeLessThan(T.z + T.cab + 2.5);
    view.dispose();
  });

  it('gives every part a colour, a normal and a uv so they merge', () => {
    for (const p of towerParts()) {
      expect(p.index).toBeNull();
      for (const name of ['position', 'normal', 'uv', 'color']) expect(p.getAttribute(name), name).toBeDefined();
      p.dispose();
    }
  });

  it('hides past its draw distance and shows inside it', () => {
    const view = new AirportTowerView(false, 300);
    view.update(new THREE.Vector3(AIRPORT_TOWER.x + 300 + AIRPORT_TOWER.mastTop + 1, 2, AIRPORT_TOWER.z));
    expect(view.group.visible).toBe(false);
    view.update(new THREE.Vector3(AIRPORT_TOWER.x + 300, 2, AIRPORT_TOWER.z));
    expect(view.group.visible).toBe(true);
    view.dispose();
  });

  it('leaves the hatch in the cab floor open over the stair', () => {
    const T = AIRPORT_TOWER;
    const h = TOWER_HATCH;
    let floor = 0;
    for (const p of towerParts()) {
      const pos = p.getAttribute('position');
      for (let i = 0; i < pos.count; i += 3) {
        const c = [0, 1, 2].reduce((acc, k) => acc.add(new THREE.Vector3(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k))), new THREE.Vector3()).divideScalar(3);
        const [x, z] = [c.x - T.x, c.z - T.z];
        const overHatch = x > h.x0 + 0.1 && x < h.x1 - 0.1 && z > h.z0 + 0.1 && z < h.z1 - 0.1;
        expect(overHatch && c.y > T.shaftTop + 0.01 && c.y < T.shaftTop + 2, `triangle at ${c.toArray()}`).toBe(false);
        // The floor's hole: nothing flat at the floor's height over the last flight (only the top landing, in the corner).
        if (overHatch && x > -TOWER_STAIR_CORE + 0.1) expect(Math.abs(c.y - T.shaftTop) < 0.01, `floor at ${c.toArray()}`).toBe(false);
        if (Math.abs(c.y - T.shaftTop) < 0.01 && Math.abs(x) < T.cab && Math.abs(z) < T.cab) floor++;
      }
      p.dispose();
    }
    // ...while the rest of the cab has a floor.
    expect(floor).toBeGreaterThan(8);
  });
});
