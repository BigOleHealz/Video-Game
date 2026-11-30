import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PROFILES } from '../quality';
import { BayWater } from './water';
import { bayLands } from './lands';
import { bentPositions, Causeway, CAUSEWAY, causewayFootprints, deckHeight } from './causeway';

const BOUNDS = { west: -76, east: 43, north: -60, south: 76 };

/** Every geometry, material and texture reachable from a group, and a check that each fired 'dispose'. */
function trackDisposal(group: THREE.Object3D): () => string[] {
  const disposed = new Set<object>();
  const owned = new Set<THREE.EventDispatcher<{ dispose: object }>>();
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    owned.add(mesh.geometry);
    for (const m of [mesh.material].flat()) {
      owned.add(m);
      for (const value of Object.values(m)) if ((value as THREE.Texture)?.isTexture) owned.add(value as THREE.Texture);
    }
  });
  for (const o of owned) o.addEventListener('dispose', () => disposed.add(o));
  return () => [...owned].filter((o) => !disposed.has(o)).map((o) => (o as { type?: string }).type ?? 'object');
}

describe('bay water', () => {
  for (const tier of ['low', 'medium', 'high'] as const) {
    it(`${tier}: builds and frees every GPU resource it made`, () => {
      const { lands, shelf } = bayLands(BOUNDS, 0.5, causewayFootprints());
      const bay = new BayWater({ level: -0.9, lands, shelf, quality: PROFILES[tier].water });
      const meshes: THREE.Mesh[] = [];
      bay.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      // Low is a single flat quad: one draw, two triangles, no seabed.
      if (tier === 'low') {
        expect(meshes.length).toBe(1);
        expect(meshes[0]!.geometry.index!.count).toBe(6);
      } else {
        expect(meshes.map((m) => m.name).sort()).toEqual(['bay-surface', 'seabed']);
      }
      const leftover = trackDisposal(bay.group);
      bay.update(new THREE.PerspectiveCamera());
      bay.dispose();
      expect(leftover()).toEqual([]);
      expect(bay.group.children.length).toBe(0);
    });
  }
});

describe('causeway', () => {
  it('meets the street at the mainland and the island, and rises to the drawbridge', () => {
    expect(deckHeight(CAUSEWAY.south)).toBe(0);
    expect(deckHeight(CAUSEWAY.north)).toBe(0);
    expect(deckHeight((CAUSEWAY.openSouth + CAUSEWAY.openNorth) / 2)).toBe(CAUSEWAY.rise);
    // Smooth: no step between samples a metre apart anywhere along it.
    for (let z = CAUSEWAY.south; z > CAUSEWAY.north; z -= 1) expect(Math.abs(deckHeight(z - 1) - deckHeight(z))).toBeLessThan(0.25);
  });

  it('keeps its pier bents on the approach spans, clear of the opening and the leaf piers', () => {
    for (const z of bentPositions()) {
      expect(z).toBeLessThan(CAUSEWAY.south);
      expect(z).toBeGreaterThan(CAUSEWAY.north);
      expect(z > CAUSEWAY.openSouth + CAUSEWAY.pierLength || z < CAUSEWAY.openNorth - CAUSEWAY.pierLength).toBe(true);
    }
    for (const f of causewayFootprints()) expect(f.z1).toBeLessThanOrEqual(CAUSEWAY.south);
  });

  it('builds a handful of draws and frees them', () => {
    const material = () => new THREE.MeshStandardNodeMaterial();
    const shared = { concrete: material(), asphalt: material(), sidewalk: material(), metal: material(), stucco: material() };
    const causeway = new Causeway(shared, -9.9);
    const meshes: THREE.Mesh[] = [];
    causeway.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBeLessThanOrEqual(7);
    const triangles = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
    // Low has little triangle budget to spare.
    expect(triangles).toBeLessThan(8000);
    const leftover = trackDisposal(causeway.group);
    causeway.dispose();
    // The kit's shared materials are the kit's to free; everything else must go.
    expect(leftover().length).toBe(Object.keys(shared).length);
  });
});

describe('what the reflection draws', () => {
  it('keeps lights and tall things, drops street-level clutter and people', async () => {
    const { reflects } = await import('./water');
    const at = (h: number, y = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2, h, 2).translate(0, h / 2, 0));
      m.position.y = y;
      m.updateMatrixWorld();
      return m;
    };
    expect(reflects(new THREE.DirectionalLight())).toBe(true);
    expect(reflects(at(20))).toBe(true);
    expect(reflects(at(1.4))).toBe(false);
    // A low thing raised high (a lamp head on its post) still reflects.
    expect(reflects(at(0.3, 7))).toBe(true);
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 20, 1));
    expect(reflects(skinned)).toBe(false);
    expect(reflects(new THREE.Group())).toBe(false);
  });
});
