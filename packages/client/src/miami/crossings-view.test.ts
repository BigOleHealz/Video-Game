import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, crossingBoxes, measuredY } from '@game/shared';
import { stationsOf, type Part } from './crossings-geometry';
import { drawsOf, pierParts } from './crossings-dress';
import { CrossingsView } from './crossings-view';
import { provideCoast } from './coast';

const lands = CITY_WITH_BASE.lands;
const crossings = provideCoast();
const byId = (id: string) => crossings.filter((m) => m.data.id === id || m.crossing.id === id);

describe("Miami's crossings drawn (docs/MIAMI-ISLAND.md, MI4)", () => {
  it('finds each drawbridge at the crest of its measured deck', () => {
    const [brickell] = byId('brickell-ave-bridge');
    const draws = drawsOf(brickell!);
    expect(draws).toHaveLength(1);
    // The deck crests at about 160 m along (LiDAR): the leaves' joint is there.
    expect(Math.abs(draws[0]!.centre - 160)).toBeLessThan(5);
    expect(draws[0]!.leaf).toBe(brickell!.crossing.bascule!.leafM);
    for (const id of ['s-miami-ave-nb', 's-miami-ave-sb']) {
      const [m] = byId(id);
      const [d] = drawsOf(m!);
      // Within a leaf of the highest point of the deck.
      const top = Math.max(...m!.data.profile.map((p) => p[1]));
      expect(measuredY(m!.data, d!.centre)).toBeGreaterThan(measuredY(m!.data, 0) + 2);
      expect(top - m!.data.profile.find((p) => Math.abs(p[0] - d!.centre) <= 10)![1]).toBeLessThan(0.3);
    }
    // The Venetian's two draws, where its deck humps over the channels; its fixed spans are plain.
    const [venetian] = byId('venetian');
    expect(drawsOf(venetian!)).toHaveLength(2);
    expect(drawsOf(byId('macarthur-eb')[0]!)).toHaveLength(0);
  });

  it('draws each pier on its collider, within a metre', () => {
    for (const m of crossings) {
      const cols = crossingBoxes(m).filter((b) => b.kind === 'pier');
      const parts: Part[] = [];
      pierParts(m, stationsOf(m, 0.05), lands, true, (_x, _z, b, p) => {
        if (b === 'wet') parts.push(...p);
      });
      for (const p of parts) {
        p.computeBoundingBox();
        const box = p.boundingBox!;
        const c = box.getCenter(new THREE.Vector3());
        const near = cols.reduce((best, b) => (Math.hypot(b.x - c.x, b.z - c.z) < Math.hypot(best.x - c.x, best.z - c.z) ? b : best));
        const reach = Math.hypot(near.sx, near.sz) / 2;
        expect(Math.hypot(near.x - c.x, near.z - c.z)).toBeLessThan(1);
        expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2).toBeLessThan(reach + 1);
        p.dispose();
      }
    }
  });

  it('builds every square in a bounded number of triangles, and frees it all', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    for (const [fine, cap] of [[false, 120_000], [true, 170_000]] as const) {
      const view = new CrossingsView(crossings, lands, { asphalt: mat(), concrete: mat(), grass: mat(), seawall: mat() }, fine).buildAll();
      const names = new Set<string>();
      view.group.traverse((o) => names.add(o.name.replace(/-[-\d]+,[-\d]+$/, '')));
      for (const n of ['road', 'concrete', 'wet', 'grass', 'paint']) expect(names.has(`miami-crossings-${n}`)).toBe(true);
      expect(view.triangles).toBeLessThan(cap);
      view.dispose();
      expect(view.triangles).toBe(0);
    }
  });
});
