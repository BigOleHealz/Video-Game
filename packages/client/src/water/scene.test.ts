import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY } from '@game/shared';
import { PROFILES } from '../quality';
import { BayWater } from './water';
import { bayLands } from './lands';
import { BRIDGE_PARAPET, deckAt, LEAF_LENGTH, LEAF_OPEN, LeafPhase, ROAD_WIDTH } from '@game/shared';
import { bentPositions, BRIDGES, Causeway, CAUSEWAY, causewayFootprints, LANTERN_SPAN, LEAF_GROUPS, leafGeometry } from './causeway';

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
      bay.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name !== 'pocket zone buoys') meshes.push(o as THREE.Mesh); });
      // Every tier: the buoy line round the pocket rooms' water, one mesh, hidden until the camera comes near it.
      const buoys = bay.group.getObjectByName('pocket zone buoys') as THREE.Mesh;
      expect(buoys.visible).toBe(false);
      const near = new THREE.PerspectiveCamera();
      near.position.set(0, 2, 100);
      bay.update(near);
      expect(buoys.visible).toBe(true);
      // Not from the spawn (the perf check's view), 90 m short of the fence.
      near.position.set(5, 2, 36);
      bay.update(near);
      expect(buoys.visible).toBe(false);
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
    // The causeway, the Lantern Bridge and the airport drawbridge.
    expect(lands).toHaveLength(3);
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
    const casters: THREE.Mesh[] = [];
    causeway.group.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      if ((o as THREE.Mesh).castShadow) casters.push(o as THREE.Mesh);
      if (o.layers.isEnabled(0)) meshes.push(o as THREE.Mesh);
    });
    // Four for the fixed structure, and one instanced draw each for every bridge's leaves, gate arms and gate lights.
    expect(meshes.length).toBeLessThanOrEqual(7);
    // In the sun's shadow: the fixed structure's merged caster, the leaves' (one draw, not one per material) and the arms.
    expect(casters.map((m) => m.name).sort()).toEqual(['causeway-gates', 'causeway-leaves-shadow', 'causeway-shadow']);
    const triangles = meshes.reduce((n, m) => n + ((m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3) * ((m as THREE.InstancedMesh).count ?? 1), 0);
    // Low has little triangle budget to spare: both bridges together.
    expect(triangles).toBeLessThan(12000);
    const leftover = trackDisposal(causeway.group);
    causeway.dispose();
    // The kit's shared materials are the kit's to free; everything else must go.
    expect(leftover().length).toBe(Object.keys(shared).length);
  });

  it('lays the street itself across the leaves: its asphalt and paving at its own heights, in its own materials', () => {
    const leaf = leafGeometry(20, 1.2);
    expect(leaf.groups.map((g) => g.materialIndex)).toEqual(LEAF_GROUPS.map((_, i) => i));
    const pos = leaf.getAttribute('position');
    const span = (k: (typeof LEAF_GROUPS)[number]) => {
      const g = leaf.groups[LEAF_GROUPS.indexOf(k)]!;
      let [x0, x1, y1] = [Infinity, -Infinity, -Infinity];
      for (let i = g.start; i < g.start + g.count; i++) [x0, x1, y1] = [Math.min(x0, pos.getX(i)), Math.max(x1, pos.getX(i)), Math.max(y1, pos.getY(i))];
      return { x0, x1, y1 };
    };
    // The roadway is the street's width at the street's asphalt height (block-view.ts), the paving out to the parapets.
    expect(span('asphalt')).toEqual({ x0: -ROAD_WIDTH / 2, x1: ROAD_WIDTH / 2, y1: expect.closeTo(0.02, 5) });
    expect(span('sidewalk').x1).toBeCloseTo(10 - BRIDGE_PARAPET, 5);
    expect(span('sidewalk').y1).toBeCloseTo(0.01, 5);
    leaf.dispose();
    // In the game the leaves take the street's own asphalt and paving.
    const material = () => new THREE.MeshStandardNodeMaterial();
    const street = { asphalt: material(), sidewalk: material() };
    const causeway = new Causeway({ concrete: material(), metal: material(), stucco: material() }, -9.9, undefined, street);
    const leaves = causeway.group.getObjectByName('causeway-leaves') as THREE.InstancedMesh;
    expect((leaves.material as THREE.Material[]).slice(0, 2)).toEqual([street.sidewalk, street.asphalt]);
    causeway.dispose();
  });

  it('keeps the leaf piers under the road, so no concrete band shows across the asphalt where the ramp starts down', () => {
    const material = () => new THREE.MeshStandardNodeMaterial();
    const concrete = material();
    const causeway = new Causeway({ concrete, metal: material(), stucco: material() }, -9.9);
    const mesh = causeway.group.getObjectByName('causeway-concrete') as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position');
    for (const b of BRIDGES) {
      const kerb = b.width / 2 - BRIDGE_PARAPET - 0.05;
      let worst = -Infinity;
      const piers = [[b.openSouth, b.openSouth + b.pierLength], [b.openNorth - b.pierLength, b.openNorth]] as const;
      for (let t = 0; t < pos.count; t += 3) {
        const v = [0, 1, 2].map((k) => [pos.getX(t + k), pos.getY(t + k), pos.getZ(t + k)] as const);
        const [x0, x1] = [Math.min(...v.map((p) => p[0])), Math.max(...v.map((p) => p[0]))];
        const [z0, z1] = [Math.min(...v.map((p) => p[2])), Math.max(...v.map((p) => p[2]))];
        if (x1 < b.x - kerb || x0 > b.x + kerb) continue;
        for (const [p0, p1] of piers) {
          const [a0, a1] = [Math.max(z0, p0), Math.min(z1, p1)];
          if (a1 < a0) continue;
          // The triangle's lowest point against the road's lowest point over the stretch of pier it covers.
          let road = Infinity;
          for (let i = 0; i <= 8; i++) road = Math.min(road, deckAt(b, a0 + ((a1 - a0) * i) / 8)!.h);
          worst = Math.max(worst, Math.min(...v.map((p) => p[1])) - road);
        }
      }
      expect(worst, b.name ?? String(b.x)).toBeLessThanOrEqual(0.02);
    }
    causeway.dispose();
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
    // Mainland, Harbor Key and its beach; the causeway is left to its piers, and the marina's piers to the water under them.
    expect(lands.length).toBe(CITY.lands.filter((l) => l.kind !== 'bridge' && !l.piled && !l.outline).length);
    // Harbor Key and the beach share an edge, so one shelf; Lantern Point and East Quay another; the mainland has its own;
    // the airport island has its own (its drawbridge now lands on Cayo Pilar, an isle that is beach all round); the
    // Strip's lands on Isla Larga share one; and so do the Mudshark Tunnel's portal islands (one shelf for the two,
    // which touch), kept off the mainland's so the cut's water mask stays its own.
    expect(shelves.length).toBe(6);
    // The channel under the causeway stays open water.
    expect(lands.some((r) => r.x0 < 0 && r.x1 > 0 && r.z0 < -100 && r.z1 > -100)).toBe(false);
  });

  it('leaves no surf line round the marina piers (a pale band hugged every pier)', async () => {
    const { bakeShoreField, shoreDistance } = await import('./shore');
    const piers = CITY.lands.filter((l) => l.piled);
    expect(piers.length).toBeGreaterThan(0);
    const field = bakeShoreField(bayLands(CITY.lands, 0.5).lands, 512, 40);
    // Beside finger B (z -451, x 74 to 89), well out from Lantern Point's seawall at x 67, the water is far from any shore.
    expect(shoreDistance(field, 85, -453)).toBeGreaterThan(5);
    expect(shoreDistance(field, 85, -449)).toBeGreaterThan(5);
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
    // A light kept off layer 0 stays out of the reflection's light set, or every reflected shader would rebuild when it
    // came and went.
    const lamp = new THREE.PointLight();
    lamp.layers.set(30);
    expect(reflects(lamp)).toBe(false);
    expect(reflects(at(20))).toBe(true);
    expect(reflects(at(1.4))).toBe(false);
    // A low thing raised high (a lamp head on its post) still reflects.
    expect(reflects(at(0.3, 7))).toBe(true);
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 20, 1));
    expect(reflects(skinned)).toBe(false);
    expect(reflects(new THREE.Group())).toBe(false);
  });

  it("never draws a shadow-only proxy: once it had picked up the reflection's layer it drew a white hull on the night sea", async () => {
    const { reflects, REFLECTED_LAYER } = await import('./water');
    const { SHADOW_ONLY_LAYER } = await import('../shadow-casters');
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(150, 40, 20));
    proxy.layers.set(SHADOW_ONLY_LAYER);
    proxy.updateMatrixWorld();
    expect(reflects(proxy)).toBe(false);
    // Even after an earlier sort had enabled the reflection's layer on it.
    proxy.layers.enable(REFLECTED_LAYER);
    expect(reflects(proxy)).toBe(false);
    // A mesh the view camera draws that also casts is still reflected.
    const hull = new THREE.Mesh(new THREE.BoxGeometry(150, 40, 20));
    hull.layers.enable(SHADOW_ONLY_LAYER);
    hull.updateMatrixWorld();
    expect(reflects(hull)).toBe(true);
  });

  it('never draws a mesh that reads the frame (heat shimmer), however tall: the shared frame copy froze the picture', async () => {
    const { reflects } = await import('./water');
    const { screenOnly, SCREEN_ONLY_LAYER } = await import('../screen-only');
    const shimmer = new THREE.Mesh(new THREE.BoxGeometry(2, 20, 2));
    shimmer.updateMatrixWorld();
    expect(reflects(shimmer)).toBe(true);
    screenOnly(shimmer);
    expect(reflects(shimmer)).toBe(false);
    // Only a camera that enables its layer (the main one) draws it: not a tower window's view camera.
    expect(new THREE.PerspectiveCamera().layers.test(shimmer.layers)).toBe(false);
    const main = new THREE.PerspectiveCamera();
    main.layers.enable(SCREEN_ONLY_LAYER);
    expect(main.layers.test(shimmer.layers)).toBe(true);
  });
});
