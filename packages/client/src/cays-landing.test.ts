import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CAY_ISLES, CAY_LANDINGS, CAYS, isleField, isleFieldAt, WATER_LEVEL } from '@game/shared';
import { CayLandingMaterials, CayLandingView, landingFrame, landingPlan } from './cays-landing';

describe("the keys' landing marks", () => {
  it('puts the red triangle on the right coming in from the sea and the green square on the left, off the deck', () => {
    for (let k = 0; k < CAYS.length; k++) {
      const c = CAYS[k]!;
      const f = landingFrame(c);
      const plan = landingPlan(c, isleField(CAY_ISLES[k]!));
      // Heading in is against `out`; the right hand of that heading.
      const [ix, iz] = [-f.out[0], -f.out[1]];
      const rightOf = (x: number, z: number) => ix * (z - f.head[1]) - iz * (x - f.head[0]);
      expect(rightOf(plan.red.x, plan.red.z)).toBeGreaterThan(0);
      expect(rightOf(plan.green.x, plan.green.z)).toBeLessThan(0);
      // Both stand just off the deck's edges (not on the walkway), near the head, in the water.
      const deck = CAY_LANDINGS[k]!;
      for (const m of [plan.red, plan.green]) {
        const inside = m.x > deck.west && m.x < deck.east && m.z > deck.north && m.z < deck.south;
        expect(inside).toBe(false);
        expect(Math.hypot(m.x - f.head[0], m.z - f.head[1])).toBeLessThan(f.halfWidth + 1.5);
        expect(m.foot).toBeLessThan(WATER_LEVEL);
        // They face the sea.
        expect(m.face).toEqual(f.out);
      }
      // The sign and the buoy stand ashore, off the deck.
      for (const m of [plan.sign, plan.buoy]) {
        const inside = m.x > deck.west && m.x < deck.east && m.z > deck.north && m.z < deck.south;
        expect(inside).toBe(false);
      }
      expect(plan.sign.foot).toBeGreaterThan(WATER_LEVEL + 0.5);
    }
  });

  it("lays each tide pool's water inside its basin, and frees what it built", () => {
    const k = CAYS.findIndex((c) => c.pools.length > 0);
    const c = CAYS[k]!;
    const field = isleField(CAY_ISLES[k]!);
    for (const p of c.pools) {
      // Water stands in the middle of the basin, and its rock shelf stands over it a little way out.
      expect(isleFieldAt(field, p.x, p.z)!).toBeLessThan(p.surface - 0.15);
      expect(isleFieldAt(field, p.x + p.r * 1.6, p.z)!).toBeGreaterThan(p.surface);
      expect(isleFieldAt(field, p.x + p.r * 1.6, p.z)!).toBeLessThan(p.surface + 0.6);
    }
    const mats = new CayLandingMaterials();
    const view = new CayLandingView(c, field, mats);
    const group = new THREE.Group();
    view.build(group, null);
    const pools = group.getObjectByName(`cay-${c.id}-tide-pools`) as THREE.Mesh;
    expect(pools).toBeDefined();
    const geos = new Set<THREE.BufferGeometry>();
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      geos.add(m.geometry);
      // WebGPU's limit of 8 vertex buffers a mesh.
      expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(3);
    });
    let freed = 0;
    for (const g of geos) g.addEventListener('dispose', () => freed++);
    view.dispose();
    mats.dispose();
    expect(freed).toBe(geos.size);
  });

  // Regression: a stand-in document left by another test (a canvas with no 2D context) threw in the sign's texture.
  afterEach(() => vi.unstubAllGlobals());
  it('builds without a sign texture when the canvas has no 2D context', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }) });
    const field = isleField(CAY_ISLES[0]!);
    const view = new CayLandingView(CAYS[0]!, field, new CayLandingMaterials());
    const group = new THREE.Group();
    expect(() => view.build(group, null)).not.toThrow();
    view.dispose();
  });
});
