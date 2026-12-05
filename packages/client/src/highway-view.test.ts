import { describe, expect, it } from 'vitest';
import { ANCHOR_PIERS, CHANNEL, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, PYLONS, WATER_LEVEL } from '@game/shared';
import { aviationLightParts, HighwayView, PIER_XS, proxyParts, pylonParts } from './highway-view';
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
    expect(tops.filter((y) => y > 185).length).toBe(PYLONS.length);
    view.dispose();
  });
});
