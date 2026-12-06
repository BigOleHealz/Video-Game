import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, cellsInRadius, cellKey } from '@game/shared';
import { CellStreamer } from '../streaming';
import { FarCity, farShown } from './far-city';

const QUALITY_LOW_DRAW_DISTANCE = 180;

describe('FarCity (#905: towers past the draw distance vanished under their signs)', () => {
  const buildings = CITY.buildings.filter((b) => !b.open && !b.bespoke);
  const hero = buildings.findIndex((b) => b.id === 'hero-maravela');

  it('draws a tower whose cell the streamer has not loaded, and not one whose cell it has', () => {
    expect(hero).toBeGreaterThanOrEqual(0);
    // A player out in the bay 300 m south of downtown: the downtown cells are past Low's draw distance.
    const streamer = new CellStreamer(() => null, QUALITY_LOW_DRAW_DISTANCE, 32, Infinity);
    streamer.update(0, 300);
    const away = farShown(buildings, (cx, cz) => streamer.has(cx, cz), () => false);
    expect(away[hero]).toBe(true);
    // Back at the spawn its cell is loaded: the kit city draws it, so the far city must not draw it twice.
    streamer.update(0, 0);
    const home = farShown(buildings, (cx, cz) => streamer.has(cx, cz), () => false);
    expect(home[hero]).toBe(false);
  });

  it('covers every building outside the loaded cells, wherever the player stands', () => {
    for (const [x, z] of [[0, 0], [0, 300], [-400, -200], [600, 100]] as const) {
      const loaded = new Set(cellsInRadius(x, z, QUALITY_LOW_DRAW_DISTANCE).map((c) => cellKey(c.cx, c.cz)));
      const shown = farShown(buildings, (cx, cz) => loaded.has(cellKey(cx, cz)), () => false);
      buildings.forEach((b, i) => {
        const inLoaded = loaded.has(cellKey(Math.floor(b.x / 64), Math.floor(b.z / 64)));
        // Exactly one of the two draws each building: the loaded cell or the far city.
        expect(shown[i]).toBe(!inLoaded);
      });
    }
  });

  it('leaves out a damaged building', () => {
    const shown = farShown(buildings, () => false, (id) => id === 'hero-maravela');
    expect(shown[hero]).toBe(false);
    expect(shown.filter(Boolean).length).toBe(buildings.length - 1);
  });

  it('draws ten triangles per shown building in one mesh, and hides when it has none', () => {
    const far = new FarCity(CITY, buildings, new THREE.MeshBasicNodeMaterial());
    far.update(() => false, () => false);
    expect(far.drawn).toBe(buildings.length);
    expect(far.mesh.geometry.drawRange.count).toBe(buildings.length * 30);
    expect(far.mesh.visible).toBe(true);
    // Its bounds hold every box, so drawing a few never culls them wrongly.
    const sphere = far.mesh.geometry.boundingSphere!;
    for (const b of buildings) expect(sphere.distanceToPoint(new THREE.Vector3(b.x, b.h, b.z))).toBeLessThanOrEqual(1e-3);
    far.update(() => true, () => false);
    expect(far.drawn).toBe(0);
    expect(far.mesh.visible).toBe(false);
    // Under the WebGPU limit of eight vertex buffers (a mesh over it is silently not drawn there).
    expect(Object.keys(far.mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
    far.dispose();
  });
});
