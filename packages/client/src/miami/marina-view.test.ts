import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DECK_TOP, harbourLayout, marinaLayout } from '@game/shared/miami-crossings-code';
import { provideCoast } from './coast';
import { deckGeometry, deckPolygonGeometry, fixturesGeometry, MarinaView, mergeModel, withAnchorLight } from './marina-view';

provideCoast();

describe('Miami Beach Marina view (#1510)', () => {
  it('draws the docks with their piles and the fixtures as two meshes, freed with the view', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    const view = new MarinaView(null, material, 'low');
    const meshes = view.group.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
    expect(meshes.map((m) => m.name).sort()).toEqual(['miami-marina-docks', 'miami-marina-fixtures']);
    // A bounded number of triangles for 500-odd slabs and 1,100-odd piles.
    const tris = meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    expect(tris).toBeGreaterThan(5_000);
    expect(tris).toBeLessThan(40_000);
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

  it("draws Miamarina's and the river's pier polygons flat at DECK_TOP with fascias facing out", () => {
    const g = deckPolygonGeometry(harbourLayout());
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    expect(p.count).toBeGreaterThan(300);
    let tops = 0;
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeLessThanOrEqual(DECK_TOP + 1e-5);
      if (n.getY(i) === 1) {
        tops++;
        expect(p.getY(i)).toBeCloseTo(DECK_TOP, 5);
      } else expect(n.getY(i)).toBe(0);
    }
    expect(tops).toBeGreaterThan(100);
    // Every triangle winds to face its normal (three's front face), tops up and fascias out.
    const idx = g.getIndex()!;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let k = 0; k < idx.count; k += 3) {
      a.fromBufferAttribute(p, idx.getX(k));
      b.fromBufferAttribute(p, idx.getX(k + 1));
      c.fromBufferAttribute(p, idx.getX(k + 2));
      const face = b.sub(a).cross(c.sub(a));
      if (face.lengthSq() < 1e-8) continue;
      const want = new THREE.Vector3().fromBufferAttribute(n, idx.getX(k));
      expect(face.dot(want)).toBeGreaterThan(0);
    }
    g.dispose();
  });

  it('puts an anchor light on the highest point of every hull, the only part that glows', () => {
    const hull = new THREE.BoxGeometry(2, 1, 6).toNonIndexed();
    hull.translate(0, 0.5, 0);
    hull.setAttribute('color', new THREE.Float32BufferAttribute(new Array(hull.getAttribute('position').count * 3).fill(0.5), 3));
    hull.setIndex(Array.from({ length: hull.getAttribute('position').count }, (_, i) => i));
    const g = withAnchorLight(hull);
    const glow = g.getAttribute('glow');
    const p = g.getAttribute('position');
    let lit = 0;
    for (let i = 0; i < glow.count; i++) {
      if (glow.getX(i) !== 1) continue;
      lit++;
      // On top of the hull (its top is y 1), a 0.16 m box.
      expect(p.getY(i)).toBeGreaterThanOrEqual(1 - 1e-5);
      expect(p.getY(i)).toBeLessThanOrEqual(1.16 + 1e-5);
    }
    expect(lit).toBe(36);
    g.dispose();
  });
});
