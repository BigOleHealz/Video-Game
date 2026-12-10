import { describe, expect, it } from 'vitest';
import { INTERCHANGE_RAMP_VIADUCTS, ANCHOR_PIERS, CARRIAGEWAY, CHANNEL, CROSSING_Z, EB_Z, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, PIER_XS, PYLON_TOP, PYLONS, WATER_LEVEL, WB_Z } from '@game/shared';
import { aviationLightParts, deckParts, HighwayView, lampXs, proxyParts, pylonParts, roadParts } from './highway-view';
import * as THREE from 'three/webgpu';

const flatSeabed = () => WATER_LEVEL - 6;

describe('highway view', () => {
  it('keeps every pier and pylon footing out of the cruise channel', () => {
    for (const x of [...PIER_XS, ...ANCHOR_PIERS]) expect(x < CHANNEL.west - 3 || x > CHANNEL.east + 3, `pier at ${x}`).toBe(true);
    for (const x of PYLONS) {
      // The pile cap is the widest part at the waterline.
      const cap = pylonParts(x, false)[0]!;
      cap.computeBoundingBox();
      const b = cap.boundingBox!;
      expect(b.max.x < CHANNEL.west || b.min.x > CHANNEL.east, `pylon at ${x}`).toBe(true);
    }
  });

  it('spans no more than a girder can between supports outside the cable-stayed span', () => {
    const supports = [...PIER_XS, ...ANCHOR_PIERS, ...PYLONS].sort((a, b) => a - b);
    for (let i = 1; i < supports.length; i++) {
      const [a, b] = [supports[i - 1]!, supports[i]!];
      if (a >= ANCHOR_PIERS[0] && b <= ANCHOR_PIERS[1]) continue;
      expect(b - a, `${a}..${b}`).toBeLessThanOrEqual(100);
    }
    expect(supports[0]! - HIGHWAY_WEST).toBeLessThanOrEqual(60);
  });

  it('draws the whole length far off in a few thousand triangles', () => {
    const parts = proxyParts();
    const tris = parts.reduce((n, g) => n + (g.index ? g.index.count : g.getAttribute('position').count) / 3, 0);
    expect(tris).toBeLessThan(6000);
    const box = new THREE.Box3();
    for (const g of parts) {
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    expect(box.min.x).toBeLessThanOrEqual(HIGHWAY_WEST + 1);
    expect(box.max.x).toBeGreaterThanOrEqual(HIGHWAY_EAST - 1);
    expect(box.max.y).toBeGreaterThan(HIGHWAY_PROFILE(2500) + 50);
  });

  it('shows only the cells near the camera and frees everything it built', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new HighwayView({ asphalt: mat(), concrete: mat() }, flatSeabed, 300);
    // The first few frames draw every cell, so each is on the GPU from the start.
    view.update(43, -9);
    expect(view.visibleCells()).toBeGreaterThan(5);
    for (let i = 0; i < 3; i++) view.update(43, -9);
    expect(view.visibleCells()).toBe(1);
    view.update(2500, -9);
    expect(view.visibleCells()).toBeGreaterThanOrEqual(1);
    view.update(2500, 2000);
    expect(view.visibleCells()).toBe(0);
    view.dispose();
  });

  it('lights up only after dusk: lamp lenses, deck pools and the pylons\' aviation lights, hidden (no draws) by day', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new HighwayView({ asphalt: mat(), concrete: mat() }, flatSeabed, 300);
    const names = ['highway-lamp-lenses', 'highway-light-pools', 'highway-aviation-lights'];
    const shown = () => names.map((n) => view.group.getObjectByName(n)!.visible);
    view.setNight(0);
    expect(shown()).toEqual([false, false, false]);
    view.setNight(1);
    expect(shown()).toEqual([true, true, true]);
    // A light on each pylon's top, over the stays, and one each side where its legs join.
    const tops = aviationLightParts().map((g) => (g.computeBoundingBox(), g.boundingBox!.max.y));
    expect(tops.length).toBe(PYLONS.length * 3);
    expect(tops.filter((y) => y > PYLON_TOP).length).toBe(PYLONS.length);
    view.dispose();
  });

  // The user's screenshot (2026-12-05): the parapets' road faces were wound inside out, so from the road only their tops
  // showed, as thin lines floating over the sea, and the girder's soffits faced up, unseen from below.
  it('turns every barrier face towards the road and the girder\'s soffits down', () => {
    const tris: { c: THREE.Vector3; n: THREE.Vector3 }[] = [];
    for (const g of deckParts(500, 600)) {
      const p = g.getAttribute('position');
      const idx = g.getIndex()!;
      for (let k = 0; k < idx.count; k += 3) {
        const [a, b, c] = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(p, idx.getX(k + j)));
        const n = new THREE.Vector3().subVectors(b!, a!).cross(new THREE.Vector3().subVectors(c!, a!)).normalize();
        tris.push({ c: a!.clone().add(b!).add(c!).divideScalar(3), n });
      }
    }
    const half = CARRIAGEWAY / 2;
    const pick = (z0: number, z1: number, y0: number, y1: number) =>
      tris.filter(({ c }) => c.z > z0 && c.z < z1 && c.y - HIGHWAY_PROFILE(c.x) > y0 && c.y - HIGHWAY_PROFILE(c.x) < y1);
    const faces = {
      ebOuter: pick(EB_Z + half - 0.42, EB_Z + half - 0.22, 0.4, 1.0),
      wbOuter: pick(WB_Z - half + 0.22, WB_Z - half + 0.42, 0.4, 1.0),
      ebMedian: pick(CROSSING_Z + 0.82, CROSSING_Z + 1.02, 0.4, 1.0),
      wbMedian: pick(CROSSING_Z - 1.02, CROSSING_Z - 0.82, 0.4, 1.0),
    };
    for (const [name, list] of Object.entries(faces)) expect(list.length, name).toBeGreaterThan(0);
    for (const t of faces.ebOuter) expect(t.n.z).toBeLessThan(0);
    for (const t of faces.wbOuter) expect(t.n.z).toBeGreaterThan(0);
    for (const t of faces.ebMedian) expect(t.n.z).toBeGreaterThan(0);
    for (const t of faces.wbMedian) expect(t.n.z).toBeLessThan(0);
    const soffits = pick(EB_Z - half + 0.5, EB_Z - half + 2, -0.5, -0.2);
    expect(soffits.length).toBeGreaterThan(0);
    for (const t of soffits) expect(t.n.y).toBeLessThan(0);
    // The median is closed over: a cap across the gap at the barriers' height, facing up.
    const cap = pick(CROSSING_Z - 0.3, CROSSING_Z + 0.3, 1.0, 1.2);
    expect(cap.length).toBeGreaterThan(0);
    for (const t of cap) expect(t.n.y).toBeGreaterThan(0.9);
  });
});

describe('highway view with the airport ramps', () => {
  it('builds every ramp cell (roads, gores, noses, cushions, lamps) and lights the ramps\' lamps at night', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new HighwayView({ asphalt: mat(), concrete: mat() }, flatSeabed, 300, INTERCHANGE_RAMP_VIADUCTS, () => false, true);
    const cells = view.group.children.filter((c) => c.name.startsWith('highway-ramps-'));
    expect(cells.length).toBeGreaterThan(2);
    for (const c of cells) for (const m of c.children) expect((m as THREE.Mesh).geometry.getAttribute('position').count, `${c.name} ${m.name}`).toBeGreaterThan(0);
    const lenses = view.group.getObjectByName('highway-lamp-lenses') as THREE.InstancedMesh;
    expect(lenses.count).toBeGreaterThan(lampXs().length * 2 + 20);
    view.dispose();
  });
});

describe('the carriageways\' road beside the ramps', () => {
  it('faces every piece of road up, the shoulders between the junctions included', () => {
    for (const g of roadParts(43, 643).concat(roadParts(643, 1243), roadParts(1243, 1843))) {
      const n = g.getAttribute('normal');
      for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.9);
    }
  });
});

describe('cable-stayed span lamps', () => {
  it('light the main span from the outer parapets, clear of the pylons, so it is not the one dark stretch at night', async () => {
    const { spanLampXs, lampSpots } = await import('./highway-view');
    const { ANCHOR_PIERS, PYLONS } = await import('@game/shared');
    const xs = spanLampXs();
    expect(xs.length).toBeGreaterThanOrEqual(10);
    for (const x of xs) {
      expect(x).toBeGreaterThan(ANCHOR_PIERS[0]);
      expect(x).toBeLessThan(ANCHOR_PIERS[1]);
      for (const p of PYLONS) expect(Math.abs(x - p)).toBeGreaterThan(14);
    }
    // Two heads a lamp, each with a pool on the deck.
    expect(lampSpots().filter((s) => xs.includes(s.x))).toHaveLength(xs.length * 2);
  });
});
