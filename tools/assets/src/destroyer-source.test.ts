import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const read = () => new NodeIO().registerExtensions(ALL_EXTENSIONS).read(fileURLToPath(new URL('../../../assets/models/destroyer.glb', import.meta.url)));

// Issue #933: her textures were 1024 px for a 154 m ship, and her rails and rigging aliased into a dotted white fringe
// from a hundred metres. destroyer-source.ts puts the 2048 sources back and splits the thin parts out for marine.ts.
describe('the destroyer model (destroyer-source.ts)', () => {
  it('carries every material at its full 2048 px source', async () => {
    const doc = await read();
    for (const m of doc.getRoot().listMaterials()) {
      const meta = await sharp(m.getBaseColorTexture()!.getImage()!).metadata();
      expect(meta.width, m.getName()).toBe(2048);
    }
  });

  it('has her thin parts split out per material, a minority of her triangles', async () => {
    const doc = await read();
    const tris = (name: (n: string) => boolean) =>
      doc
        .getRoot()
        .listNodes()
        .filter((n) => n.getMesh() && name(n.getName()))
        .reduce((s, n) => s + n.getMesh()!.listPrimitives().reduce((t, p) => t + p.getIndices()!.getCount() / 3, 0), 0);
    for (const m of doc.getRoot().listMaterials()) expect(tris((n) => n === `thin-${m.getName()}`), m.getName()).toBeGreaterThan(0);
    const thin = tris((n) => n.startsWith('thin-'));
    const all = tris(() => true);
    expect(thin / all).toBeGreaterThan(0.1);
    expect(thin / all).toBeLessThan(0.4);
  });
});
