import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CAY_LANDINGS, CITY, DOCK_LANDS, EAST_QUAY, GLADE_DOCK, NORTH_POINT_LANDING } from '@game/shared';
import { planDock } from './dock-plan';
import { buildDocks, FITTING_CELL, fittingCells } from './dock-view';

describe('dock fittings', () => {
  // One instanced draw for every cleat in the bay was drawn whole whenever any cleat was in range: 88k triangles on Low.
  it('are instanced per square of docks, so each square culls on its own', () => {
    const plan = planDock(CITY.lands, EAST_QUAY);
    const cells = fittingCells(plan.cleats);
    expect(cells.length).toBeGreaterThan(3);
    expect(cells.flat().length).toBe(plan.cleats.length);
    for (const cell of cells) {
      const xs = cell.map((f) => f.x);
      const zs = cell.map((f) => f.z);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(FITTING_CELL);
      expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(FITTING_CELL);
    }
  });

  // Regression: the keys' jetties were merged into the city's dock mesh, drawing ~25k triangles at the spawn on Low.
  it("builds only the decks it's given, so the keys' jetties can be built and shown with their keys", () => {
    const mats = { deck: new THREE.MeshStandardNodeMaterial(), timber: new THREE.MeshStandardNodeMaterial() };
    const city = buildDocks(CITY, mats, DOCK_LANDS.filter((l) => !CAY_LANDINGS.includes(l) && l !== GLADE_DOCK && l !== NORTH_POINT_LANDING));
    const box = new THREE.Box3().setFromObject(city.group);
    expect(box.max.x).toBeLessThan(Math.min(...CAY_LANDINGS.map((l) => l.west)));
    const jetty = buildDocks(CITY, mats, [CAY_LANDINGS[0]!]);
    const j = new THREE.Box3().setFromObject(jetty.group);
    expect(j.min.x).toBeGreaterThanOrEqual(CAY_LANDINGS[0]!.west - 1);
    expect(j.max.x).toBeLessThanOrEqual(CAY_LANDINGS[0]!.east + 1);
    city.dispose();
    jetty.dispose();
  });
});
