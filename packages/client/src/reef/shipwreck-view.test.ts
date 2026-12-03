import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DEEP_WRECK_SITE, HATCHES, MAIN_DECK, TANK_TOP, WATER_LEVEL, WRECK_SECTIONS, sectionToWorld } from '@game/shared';
import { daylight, ShipwreckView, wreckQuality, wreckSchools } from './shipwreck-view';

const [bow, stern] = WRECK_SECTIONS as [(typeof WRECK_SECTIONS)[number], (typeof WRECK_SECTIONS)[number]];

describe('the shipwreck as drawn', () => {
  it('is dim below decks but for under the hatches and at the break, and full in the open', () => {
    const h = HATCHES[0]!;
    const underHatch = daylight(bow, (h.u0 + h.u1) / 2, 0, TANK_TOP + 0.1);
    const deepInHold = daylight(bow, 13.7, 4.5, TANK_TOP + 0.1);
    expect(deepInHold).toBeLessThan(0.45);
    expect(underHatch).toBeGreaterThan(deepInHold + 0.3);
    expect(daylight(bow, -5.5, 0, TANK_TOP + 0.1)).toBeGreaterThan(deepInHold + 0.3);
    expect(daylight(bow, 8, 0, MAIN_DECK + 2)).toBe(1);
    // The fo'c'sle store, with only its door, is darker than the deck outside it.
    expect(daylight(bow, 19, 0, MAIN_DECK + 0.5)).toBeLessThan(0.3);
    // The engine room is dark away from the break.
    expect(daylight(stern, -22, 2, TANK_TOP + 0.5)).toBeLessThan(0.2);
  });

  it('builds nothing until the camera nears it under water, then a few draw calls, within WebGPU limits, and frees it all', () => {
    const view = new ShipwreckView(null, wreckQuality('medium', true), 'medium');
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 2, 0);
    view.update(camera);
    expect(view.built).toBe(false);
    expect(view.group.visible).toBe(false);
    // Down by the wreck.
    const at = sectionToWorld(bow, -10, 0, 4);
    camera.position.set(at.x, at.y, at.z);
    view.update(camera);
    expect(view.built).toBe(true);
    expect(view.group.visible).toBe(true);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    // Two hull sections, the sand berm and the code-built corals (the scanned ones need the asset library).
    expect(meshes.length).toBeGreaterThanOrEqual(3);
    expect(meshes.length).toBeLessThanOrEqual(10);
    let triangles = 0;
    for (const m of meshes) {
      expect(Object.keys(m.geometry.attributes).length + ((m as THREE.InstancedMesh).isInstancedMesh ? 1 : 0)).toBeLessThanOrEqual(8);
      if (m.name.startsWith('shipwreck-bow') || m.name.startsWith('shipwreck-stern')) {
        expect(m.geometry.attributes.shade).toBeDefined();
        triangles += m.geometry.attributes.position!.count / 3;
      }
    }
    // A light model: the whole hull in well under a typical building's triangles.
    expect(triangles).toBeGreaterThan(2000);
    expect(triangles).toBeLessThan(40000);
    // Out of range or back up on the surface (Low doesn't see through it): hidden.
    camera.position.set(DEEP_WRECK_SITE.x, WATER_LEVEL + 5, DEEP_WRECK_SITE.z);
    const low = new ShipwreckView(null, wreckQuality('low', false), 'low');
    low.update(camera);
    expect(low.group.visible).toBe(false);
    expect(low.built).toBe(false);
    let freed = 0;
    for (const m of meshes) m.geometry.addEventListener('dispose', () => freed++);
    view.dispose();
    expect(freed).toBeGreaterThanOrEqual(3);
    expect(view.group.children.length).toBe(0);
  });

  it('keeps its fish schools near the wreck and under the surface', () => {
    for (const s of wreckSchools()) {
      expect(Math.hypot(s.x - DEEP_WRECK_SITE.x, s.z - DEEP_WRECK_SITE.z)).toBeLessThan(DEEP_WRECK_SITE.radius);
      expect(s.y).toBeLessThan(WATER_LEVEL - 20);
    }
  });
});
