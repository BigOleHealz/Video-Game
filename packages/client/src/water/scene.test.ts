import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY } from '@game/shared';
import { PROFILES } from '../quality';
import { BayWater } from './water';
import { bayLands } from './lands';
import { deckAt, LEAF_LENGTH, LEAF_OPEN, LeafPhase } from '@game/shared';
import { bentPositions, BRIDGES, Causeway, CAUSEWAY, causewayFootprints, LANTERN_SPAN } from './causeway';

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
      const { lands, shelves } = bayLands(CITY.lands, 0.5, causewayFootprints());
      const bay = new BayWater({ level: -0.9, lands, shelves, quality: PROFILES[tier].water });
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
  it('runs on the shared bridge lands, on the physics deck\'s raised profile', () => {
    const lands = CITY.lands.filter((l) => l.kind === 'bridge');
    expect(lands).toHaveLength(2);
    for (const [spec, land] of [[CAUSEWAY, lands[0]!], [LANTERN_SPAN, lands[1]!]] as const) {
      expect([spec.south, spec.north, spec.x - spec.width / 2, spec.x + spec.width / 2]).toEqual([land.south, land.north, land.west, land.east]);
      // Past the abutments, the deck's underside clears the water at rest plus the highest swell.
      for (let z = spec.south - 2; z > spec.north + 2; z -= 0.5) expect(deckAt(spec, z)!.h - spec.deckDepth).toBeGreaterThan(-0.9 + 0.2);
    }
    expect([CAUSEWAY.openSouth, CAUSEWAY.openNorth]).toEqual([-97, -115]);
  });

  it('keeps each bridge\'s pier bents on its approach spans, clear of the opening and the leaf piers', () => {
    for (const c of BRIDGES) {
      expect(bentPositions(c).length).toBeGreaterThan(0);
      for (const z of bentPositions(c)) {
        expect(z).toBeLessThan(c.south);
        expect(z).toBeGreaterThan(c.north);
        expect(z > c.openSouth + c.pierLength || z < c.openNorth - c.pierLength).toBe(true);
      }
      for (const f of causewayFootprints([c])) expect(f.z1 <= c.south && f.z0 >= c.north).toBe(true);
    }
  });

  it('builds a handful of draws and frees them', () => {
    const material = () => new THREE.MeshStandardNodeMaterial();
    const shared = { concrete: material(), metal: material(), stucco: material() };
    const causeway = new Causeway(shared, -9.9);
    const meshes: THREE.Mesh[] = [];
    causeway.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    // Four for the fixed structure, and one instanced draw each for every bridge's leaves, gate arms and gate lights.
    expect(meshes.length).toBeLessThanOrEqual(7);
    const triangles = meshes.reduce((n, m) => n + ((m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3) * ((m as THREE.InstancedMesh).count ?? 1), 0);
    // Low has little triangle budget to spare: both bridges together.
    expect(triangles).toBeLessThan(12000);
    const leftover = trackDisposal(causeway.group);
    causeway.dispose();
    // The kit's shared materials are the kit's to free; everything else must go.
    expect(leftover().length).toBe(Object.keys(shared).length);
  });

  it('lifts the leaves about their hinges and lowers the gates while the bridge is open', () => {
    const material = () => new THREE.MeshStandardNodeMaterial();
    const causeway = new Causeway({ concrete: material(), metal: material(), stucco: material() }, -9.9);
    const leaves = causeway.group.getObjectByName('causeway-leaves') as THREE.InstancedMesh;
    const arms = causeway.group.getObjectByName('causeway-gates') as THREE.InstancedMesh;
    const tip = (k: number) => new THREE.Vector3(0, 0, -LEAF_LENGTH).applyMatrix4(new THREE.Matrix4().fromArray(leaves.instanceMatrix.array, k * 16));
    const armTop = (k: number) => new THREE.Vector3(0, 3, 0).applyMatrix4(new THREE.Matrix4().fromArray(arms.instanceMatrix.array, k * 16));
    const rise = deckAt(CAUSEWAY, CAUSEWAY.openSouth)!.h;
    // Closed: both tips meet at mid-span at road height, and the arms stand up.
    const mid = (CAUSEWAY.openSouth + CAUSEWAY.openNorth) / 2;
    expect(tip(0).z).toBeCloseTo(mid, 3);
    expect(tip(1).z).toBeCloseTo(mid, 3);
    expect(tip(0).y).toBeCloseTo(rise, 3);
    expect(armTop(0).y).toBeGreaterThan(rise + 3);
    // Open: the tips stand where the shared deck has them, and the arms are down across the road.
    causeway.update([{ phase: LeafPhase.Open, since: 0 }, { phase: LeafPhase.Closed, since: 0 }], 10, [LEAF_OPEN, 0]);
    for (const k of [0, 1]) {
      const t = tip(k);
      expect(deckAt(CAUSEWAY, t.z + (k ? -0.01 : 0.01), LEAF_OPEN)!.h).toBeCloseTo(t.y, 1);
    }
    expect(tip(0).y).toBeGreaterThan(rise + 3);
    expect(armTop(0).y).toBeLessThan(rise + 1.2);
    // The other bridge stays closed.
    expect(tip(2).y).toBeCloseTo(deckAt(LANTERN_SPAN, LANTERN_SPAN.openSouth)!.h, 3);
    causeway.dispose();
  });
});

describe('bay lands', () => {
  it('foams against solid land, not along the bridge, and gives touching lands one shelf', () => {
    const { lands, shelves } = bayLands(CITY.lands, 0.5);
    // Mainland, Harbor Key and its beach; the causeway is left to its piers.
    expect(lands.length).toBe(CITY.lands.filter((l) => l.kind !== 'bridge').length);
    // Harbor Key and the beach share an edge, so one shelf; Lantern Point and East Quay another; the mainland has its own.
    expect(shelves.length).toBe(3);
    // The channel under the causeway stays open water.
    expect(lands.some((r) => r.x0 < 0 && r.x1 > 0 && r.z0 < -100 && r.z1 > -100)).toBe(false);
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
