import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DECK_TOP, marinaLayout } from '@game/shared/miami-crossings-code';
import { provideCoast } from './coast';
import { deckGeometry, fixturesGeometry, MarinaView, mergeModel } from './marina-view';

provideCoast();

describe('Miami Beach Marina view (#1510)', () => {
  it('draws the docks with their piles and the fixtures as two meshes, freed with the view', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    const view = new MarinaView(null, material, 'low');
    const meshes = view.group.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
    expect(meshes.map((m) => m.name).sort()).toEqual(['miami-marina-docks', 'miami-marina-fixtures']);
    // A bounded number of triangles for 500-odd slabs, 1,100-odd piles and 90-odd ladders (~12k of it; the ticket's
    // Low cap for the whole marina is 150k).
    const tris = meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    expect(tris).toBeGreaterThan(5_000);
    expect(tris).toBeLessThan(55_000);
    const geometries = meshes.map((m) => m.geometry);
    let freed = 0;
    for (const g of geometries) g.addEventListener('dispose', () => freed++);
    view.dispose();
    expect(freed).toBe(geometries.length);
    expect(view.group.parent).toBeNull();
    material.dispose();
  });

  it("tops every deck at the layout's slab tops, the dock decks at DECK_TOP", () => {
    const g = deckGeometry(marinaLayout());
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeLessThan(0.63);
    expect(g.boundingBox!.max.y).toBeGreaterThanOrEqual(DECK_TOP);
    g.dispose();
  });

  it('marks the lamp heads and the fuel sign to glow, nothing else', () => {
    const g = fixturesGeometry(marinaLayout());
    const glow = g.getAttribute('glow');
    let lit = 0;
    for (let i = 0; i < glow.count; i++) if (glow.getX(i) > 0) lit++;
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(glow.count);
    // At most 8 vertex buffers a mesh (WebGPU): position, normal, uv, color, glow.
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(5);
    g.dispose();
  });

  it("merges a model's parts into one vertex-coloured geometry in the model's frame", () => {
    const scene = new THREE.Group();
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    b.position.set(0, 0, -4);
    b.scale.setScalar(2);
    scene.add(a, b);
    const g = mergeModel(scene);
    expect(g.getAttribute('position').count).toBe(48);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.z).toBeCloseTo(-5);
    const c = g.getAttribute('color');
    expect([c.getX(0), c.getZ(0)]).toEqual([1, 0]);
    expect([c.getX(47), c.getZ(47)]).toEqual([0, 1]);
    g.dispose();
  });
});
