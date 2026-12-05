import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, WATER_LEVEL } from '@game/shared';
import { FarLayers } from './far-layers';
import { HighwayView } from './highway-view';
import { CaysView } from './cays-view';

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

  it("puts every key's squeezed proxies in its far group, and hides them all under water", () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new CaysView(CITY.lands, { sand: mat(), grass: mat() }, 'low');
    const far = view.farGroup.children.map((o) => o.name);
    expect(far.length).toBeGreaterThanOrEqual(6);
    expect(far.every((n) => /^cay-.+-far(-coarse)?$/.test(n))).toBe(true);
    // The near ground and the bank stay outside it: real geometry, fogged by the water.
    expect(view.group.children.some((o) => o !== view.farGroup && /-far/.test(o.name))).toBe(false);
    const layers = new FarLayers();
    layers.add(view.farGroup);
    layers.setSubmerged(true);
    view.update(0, 0, true);
    let shown = 0;
    view.farGroup.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) shown++; });
    expect(shown).toBe(0);
    view.dispose();
  });
});
