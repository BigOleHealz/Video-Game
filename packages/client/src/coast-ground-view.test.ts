import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { BlockLayout, Land } from '@game/shared';
import { CoastGroundView } from './coast-ground-view';
import { buildStreets } from './block-view';

const land: Land = {
  name: 'local test island', kind: 'land', west: 0, east: 100, north: 0, south: 100,
  terrainHeight: () => 0,
  coast: { vertices: [
    { x: 0, z: 0, edge: 'sand' }, { x: 100, z: 0, edge: 'limestone' },
    { x: 100, z: 100, edge: 'limestone' }, { x: 0, z: 100, edge: 'sand' },
  ] },
};

describe('island ground streaming', () => {
  it('lets a polygon-only layout leave the street layers empty without a merge error', () => {
    const layout: BlockLayout = {
      bounds: { west: 0, east: 100, north: 0, south: 100 }, lands: [land],
      roads: [], buildings: [], spawn: { x: 50, z: 50, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
    };
    const material = new THREE.MeshStandardNodeMaterial();
    const streets = buildStreets(layout, { asphalt: material, sidewalk: material, concrete: material, sand: material, grass: material });
    try {
      expect(streets.group.getObjectByName('coast-cliffs')).toBeDefined();
      expect(streets.group.getObjectByName('sidewalk')).toBeUndefined();
    } finally {
      streets.dispose();
      material.dispose();
    }
  });
  it('keeps a small distant silhouette and releases dense triangles after departure', () => {
    const material = new THREE.MeshBasicMaterial();
    const view = new CoastGroundView([land], () => material, 40, 60);
    try {
      const far = view.group.children[0] as THREE.Mesh;
      const farTriangles = far.geometry.getIndex()!.count / 3;
      expect(view.activeNear).toBe(0);
      view.update(110, 50);
      expect(view.activeNear).toBe(1);
      expect(far.visible).toBe(false);
      const near = view.group.children[1] as THREE.Mesh;
      expect(near.geometry.getIndex()!.count / 3).toBeGreaterThan(farTriangles);
      view.update(150, 50);
      expect(view.activeNear).toBe(1); // hysteresis prevents churn near the threshold
      view.update(170, 50);
      expect(view.activeNear).toBe(0);
      expect(view.group.children).toHaveLength(1);
      expect(far.visible).toBe(true);
    } finally {
      view.dispose();
      material.dispose();
    }
  });
});
