import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { WATER_LEVEL } from '@game/shared';
import { FarLayers } from './far-layers';
import { HighwayView } from './highway-view';

describe('far layers', () => {
  it('hides every squeezed layer while the camera is under water, and shows them again at the surface', () => {
    const layers = new FarLayers();
    const a = new THREE.Group();
    const b = new THREE.Mesh();
    layers.add(a);
    layers.setSubmerged(true);
    // One registered while submerged starts hidden too.
    layers.add(b);
    expect([a.visible, b.visible]).toEqual([false, false]);
    layers.setSubmerged(false);
    expect([a.visible, b.visible]).toEqual([true, true]);
  });

  it("puts the highway's squeezed proxy and aviation lights in its far group, and nothing near", () => {
    const mat = new THREE.MeshStandardNodeMaterial();
    const view = new HighwayView({ asphalt: mat, concrete: mat }, () => WATER_LEVEL - 6, 300);
    const names = view.far.children.map((o) => o.name).sort();
    expect(names).toEqual(['highway-aviation-lights', 'highway-far']);
    // The near cells and the deck's night lamps stay outside it: they're real geometry, fogged by the water.
    expect(view.group.children.filter((o) => o !== view.far).some((o) => o.name === 'highway-far' || o.name === 'highway-aviation-lights')).toBe(false);
    view.dispose();
  });
});
