import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { plainBatch } from './plain-batch';

describe('plainBatch', () => {
  it('merges flat-coloured surfaces into one mesh, each vertex with its surface\'s colour, roughness and metalness', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const plane = new THREE.PlaneGeometry(2, 2).translate(5, 0, 0);
    const mesh = plainBatch([
      { geometries: [box], color: 0xff0000, roughness: 0.2 },
      { geometries: [plane], color: 0x00ff00, roughness: 0.9, metalness: 0.5 },
    ]);
    const g = mesh.geometry;
    // Every triangle kept (36 box vertices, 6 plane vertices, unindexed), nothing else carried along.
    expect(g.getAttribute('position').count).toBe(42);
    expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position', 'surface']);
    const colour = g.getAttribute('color');
    const surface = g.getAttribute('surface');
    expect([colour.getX(0), colour.getY(0), surface.getX(0), surface.getY(0)]).toEqual([1, 0, expect.closeTo(0.2), 0]);
    expect([colour.getX(41), colour.getY(41), surface.getX(41), surface.getY(41)]).toEqual([0, 1, expect.closeTo(0.9), 0.5]);
    const material = mesh.material as THREE.MeshStandardNodeMaterial;
    expect(material.vertexColors).toBe(true);
    expect(material.roughnessNode).toBeTruthy();
    expect(material.metalnessNode).toBeTruthy();
    g.dispose();
    material.dispose();
  });
});
