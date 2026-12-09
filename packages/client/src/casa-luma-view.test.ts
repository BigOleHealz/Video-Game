import * as THREE from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ESTATES, HOOP } from '@game/shared';
import { CasaLumaView, distanceToBounds, hedgesInDetail } from './casa-luma-view';
import type { Kit } from './kit/kit-view';

// Drawing Casa Luma's clipped boxwood from the basketball court took the Low tier from 7.7 to 1.4 fps in software
// rendering and broke the basketball e2e (#372). Seen from that far, the hedges are plain boxes.
describe('Casa Luma hedges', () => {
  const bounds = ESTATES.find((e) => e.house.id === 'casa')!.house.bounds;

  it('are plain boxes from the basketball court on every tier', () => {
    const d = distanceToBounds(bounds, HOOP.x, HOOP.z + 6);
    expect(d).toBeGreaterThan(130);
    for (const tier of ['low', 'medium', 'high'] as const) expect(hedgesInDetail(tier, d)).toBe(false);
  });

  it('are clipped boxwood in the garden and from the street outside the gate', () => {
    expect(distanceToBounds(bounds, (bounds.west + bounds.east) / 2, (bounds.north + bounds.south) / 2)).toBe(0);
    for (const tier of ['low', 'medium', 'high'] as const) {
      expect(hedgesInDetail(tier, 0)).toBe(true);
      expect(hedgesInDetail(tier, 30)).toBe(true);
    }
  });
});

// The fire table's quads went into the shadow proxy without their transform, at the world origin: the proxy's bounds ran
// from the spawn to the house, so its 35k triangles drew into the sun's shadow map from Palazzo Mare's street (#1125).
describe('Casa Luma shadow proxy', () => {
  // The foliage paints its cards on a canvas: a 2D context that ignores every call is enough here.
  const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
    vi.stubGlobal('Path2D', class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays inside the estate', () => {
    const house = ESTATES.find((e) => e.house.id === 'casa')!.house;
    const kit = { materials: new Map(), shadowCasterMaterial: new THREE.MeshBasicNodeMaterial() } as unknown as Kit;
    const view = new CasaLumaView(house, kit, null, { tier: 'low' });
    const proxy = view.group.getObjectByName('shadow-proxy') as THREE.Mesh;
    expect(proxy).toBeDefined();
    // The shadow camera culls the proxy by its bounding sphere: it must be the estate's size, round the estate.
    proxy.geometry.computeBoundingSphere();
    const sphere = proxy.geometry.boundingSphere!;
    const b = house.bounds;
    expect(sphere.radius).toBeLessThan(Math.hypot(b.east - b.west, b.south - b.north));
    expect(sphere.center.x).toBeGreaterThan(b.west);
    expect(sphere.center.x).toBeLessThan(b.east);
    expect(sphere.center.z).toBeGreaterThan(b.north);
    expect(sphere.center.z).toBeLessThan(b.south);
    view.dispose();
  });
});
