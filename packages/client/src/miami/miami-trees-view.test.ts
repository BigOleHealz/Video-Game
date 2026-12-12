import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MIAMI_LANDS, groundFieldOf, miamiToWorld, resolvePlace, CITY_WITH_BASE } from '@game/shared';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, treeRecordsOf } from '@game/shared/miami-tables';
import { PROFILES } from '../quality';
import { MiamiTreesView } from './miami-trees-view';

const repo = resolve(import.meta.dirname, '../../../..');
const rows = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-trees.json'), 'utf8')) as { trees: number[][] }).trees;
const records = treeRecordsOf(
  rows.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return { x: w.x, z: w.z, yaw: r[2]!, species: MIAMI_TREE_SPECIES[r[3]!]!, height: r[4]!, lean: r[5]!, leanYaw: r[6]!, source: MIAMI_TREE_SOURCES[r[7]!]!, solid: r[8] === 1 };
  }),
);
const field = groundFieldOf(MIAMI_LANDS);
/**
 * The real models' triangles, on the LOD the view asks for on Low and Medium. Read from a built dist-assets manifest
 * when there is one (local runs after `pnpm assets`); CI's unit job has no dist-assets, so it uses the counts that
 * build gave on 2026-12-12 (the same numbers; a test below checks them against the manifest when it exists).
 */
const BUILT: Record<string, [string, number, number]> = {
  'miami-palms': ['marina-palm', 0, 5318],
  'miami-palms-far': ['marina-palm-far', 0, 2428],
  'miami-palms-distant': ['marina-palm-distant', 0, 1073],
  'miami-oaks': ['glades/hammock-oak', 1, 8326],
  'miami-oaks-far': ['glades/hammock-oak-far', 0, 8],
};
const manifestPath = join(repo, 'dist-assets/manifest.json');
const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as { models: Record<string, { lods: { triangles: number }[] }> }) : null;
const built = (id: string, lod: number, recorded: number) => manifest?.models[id]?.lods[lod]?.triangles ?? recorded;
const TRIS: Record<string, number> = {
  ...Object.fromEntries(Object.entries(BUILT).map(([name, [id, lod, n]]) => [name, built(id, lod, n)])),
  'miami-palm-cards': 2,
  'miami-seagrape': built('cays/scrub-cards', 0, 32) / 4,
};

/** A stand-in model: one mesh, `height` metres tall (no files in unit tests). */
function fake(height: number): GLTF {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, height, 1).translate(0, height / 2, 0), new THREE.MeshStandardMaterial()));
  return { scene } as unknown as GLTF;
}
const gltf = (id: string) => Promise.resolve(fake(id.includes('palm') ? 10 : id.includes('scrub') ? 1.5 : 12));

/** Flora triangles drawn now with the real models' counts (only one instanced mesh each in the fakes). */
function triangles(view: MiamiTreesView): number {
  let t = 0;
  for (const m of view.group.children) if (m instanceof THREE.InstancedMesh && m.visible) t += m.count * (TRIS[m.name] ?? 0);
  return t;
}

function cameraAt(x: number, z: number, yaw: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 3000);
  c.position.set(x, 1.7, z);
  c.rotation.set(0, yaw, 0, 'YXZ');
  c.updateMatrixWorld(true);
  return c;
}

describe("real Miami's street trees view (#1445)", () => {
  it('draws Ocean Drive, Brickell Avenue and the islands within Low’s flora budget (8 draws, 80k triangles), one mesh per model per level', async () => {
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.low });
    await view.ready;
    expect(view.counts.ready).toBe(true);
    const spots = ['south-beach', 'ocean-drive', 'brickell-ave'].map((id) => resolvePlace(CITY_WITH_BASE, id)!);
    for (const p of spots) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        view.update(cameraAt(p.x, p.z, yaw));
        expect(view.counts.draws).toBeLessThanOrEqual(8);
        expect(triangles(view)).toBeLessThan(80_000);
        for (const m of view.group.children) if (m instanceof THREE.InstancedMesh) expect(m.castShadow).toBe(false);
      }
    }
    // Something is drawn round Brickell, and as many meshes as models and levels whatever is in view.
    const brickell = spots[2]!;
    view.update(cameraAt(brickell.x, brickell.z, 0));
    expect(view.counts.palmFar + view.counts.palmDistant + view.counts.palmNear + view.counts.palmCards).toBeGreaterThan(20);
    expect(view.group.children.length).toBeLessThanOrEqual(8);
    for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    view.dispose();
    expect(view.group.parent).toBeNull();
  });

  it('places the same instances twice from the same camera, nothing far from every tree, and no lights', async () => {
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.medium });
    await view.ready;
    const p = resolvePlace(CITY_WITH_BASE, 'ocean-drive')!;
    view.update(cameraAt(p.x, p.z, Math.PI));
    const first = { ...view.counts };
    view.update(cameraAt(p.x + 100, p.z, Math.PI));
    view.update(cameraAt(p.x, p.z, Math.PI));
    expect(view.counts).toEqual(first);
    view.update(cameraAt(0, 0, 0));
    expect(view.counts.draws).toBe(0);
    let lights = 0;
    view.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
    view.dispose();
  });

  it.skipIf(!manifest)('uses the triangle counts the built manifest gives (when dist-assets is built)', () => {
    for (const [id, lod, n] of Object.values(BUILT)) expect(manifest!.models[id]!.lods[lod]!.triangles).toBe(n);
    expect(manifest!.models['cays/scrub-cards']!.lods[0]!.triangles).toBe(32);
  });
});
