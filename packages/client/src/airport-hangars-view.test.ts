import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { AIRPORT_HANGARS, AIRLINE_HANGAR, AIRLINE_HANGAR_ROW } from '@game/shared';
import { AirportHangarsView, HANGAR_SIGN, hangarParts, hangarSigns, LIVERIES } from './airport-hangars-view';

describe('the airport hangars view', () => {
  it('draws the whole row in two meshes and a few thousand triangles', () => {
    const view = new AirportHangarsView(false, 720);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    expect(meshes.map((m) => m.name)).toEqual(['hangar-sheds', 'hangar-signs']);
    const tris = meshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0);
    expect(tris).toBeLessThan(6000);
    view.dispose();
  });

  it('builds each shed over its own plan, the roof up to the ridge', () => {
    AIRPORT_HANGARS.forEach((h, i) => {
      const box = new THREE.Box3();
      for (const g of hangarParts(h, i)) {
        g.computeBoundingBox();
        box.union(g.boundingBox!);
        g.dispose();
      }
      expect(box.min.x).toBeGreaterThan(h.x - AIRLINE_HANGAR.width / 2 - 1.5);
      expect(box.max.x).toBeLessThan(h.x + AIRLINE_HANGAR.width / 2 + 1.5);
      expect(box.min.z).toBeGreaterThan(AIRLINE_HANGAR.north - 1.5);
      expect(box.max.z).toBeLessThan(AIRLINE_HANGAR.south + 1.5);
      expect(box.min.y).toBeCloseTo(0, 6);
      expect(box.max.y).toBeGreaterThan(AIRLINE_HANGAR.ridge - 0.5);
      expect(box.max.y).toBeLessThan(AIRLINE_HANGAR.ridge + 1);
    });
  });

  it('gives every airline a livery and a board over its door on its own row of the sheet', () => {
    expect(LIVERIES.length).toBe(AIRPORT_HANGARS.length);
    const g = hangarSigns();
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    expect(pos.count).toBe(AIRPORT_HANGARS.length * 4);
    AIRPORT_HANGARS.forEach((h, i) => {
      const vs = [0, 1, 2, 3].map((k) => uv.getY(i * 4 + k));
      expect(Math.min(...vs)).toBeCloseTo(1 - (i + 1) / AIRPORT_HANGARS.length, 6);
      expect(Math.max(...vs)).toBeCloseTo(1 - i / AIRPORT_HANGARS.length, 6);
      const xs = [0, 1, 2, 3].map((k) => pos.getX(i * 4 + k));
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(h.x, 6);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(AIRLINE_HANGAR.door);
      // Above the door's head, just outside the south wall.
      expect(pos.getY(i * 4) - HANGAR_SIGN.height).toBeGreaterThanOrEqual(AIRLINE_HANGAR.doorHead);
      expect(pos.getZ(i * 4)).toBeGreaterThan(AIRLINE_HANGAR.south);
    });
  });

  it('paints only the art round Shiett Airlines\' mark yellow, and leaves the rest of its hangar as it was', () => {
    expect(AIRPORT_HANGARS[0]!.airline).toBe('Shiett Airlines');
    const l = LIVERIES[0]!;
    const hsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(l.accent).getHSL(hsl, THREE.SRGBColorSpace);
    // Yellow: a hue between amber and lemon, well saturated and bright.
    expect(hsl.h * 360).toBeGreaterThan(40);
    expect(hsl.h * 360).toBeLessThan(60);
    expect(hsl.s).toBeGreaterThan(0.7);
    expect(hsl.l).toBeGreaterThan(0.45);
    // The board, its lettering and the stripe round the shed keep their colours.
    expect([l.ground, l.ink, l.stripe]).toEqual(['#4a2f1b', '#f3e7c9', 0xb9831c]);
  });

  it('hides past its draw distance from the row and shows inside it', () => {
    const view = new AirportHangarsView(false, 300);
    view.update(new THREE.Vector3(AIRLINE_HANGAR_ROW.west - 301, 2, AIRLINE_HANGAR.south));
    expect(view.group.visible).toBe(false);
    view.update(new THREE.Vector3(AIRLINE_HANGAR_ROW.west - 299, 2, AIRLINE_HANGAR.south));
    expect(view.group.visible).toBe(true);
    view.update(new THREE.Vector3((AIRLINE_HANGAR_ROW.west + AIRLINE_HANGAR_ROW.east) / 2, 2, AIRLINE_HANGAR.south + 250));
    expect(view.group.visible).toBe(true);
    view.dispose();
  });
});
