import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { InteriorMaterials } from './interior-kit';
import type { AssetLibrary } from './assets';

const fakeAssets = {
  material: () => ({ tile: 1.6 }),
  setMaps: () => ({ color: 'c.webp', normal: 'n.webp', orm: 'o.webp' }),
  setTexture: async () => new THREE.Texture(),
  releaseTexture: () => {},
} as unknown as AssetLibrary;

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('stone cladding panels', () => {
  it('lays a texture set as panels (own colour and normal lookups) only when asked', async () => {
    const mats = new InteriorMaterials(fakeAssets, 512, 2);
    const panelled = mats.surface('travertine', 0xcdbfa4, { color: 0xeadfca, panels: [1.2, 0.6] });
    const sheet = mats.surface('travertine', 0xcdbfa4, { color: 0xeadfca });
    await settle();
    await settle();
    expect(panelled.map).not.toBeNull();
    expect(panelled.colorNode).not.toBeNull();
    expect(panelled.normalNode).not.toBeNull();
    expect(sheet.map).not.toBeNull();
    expect(sheet.colorNode).toBeNull();
    mats.dispose();
  });
});
