import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { CarPose } from './car-fleet';
import { GUARD_LOOK, POLICE_LOOK } from '@game/shared';
import { boatCrew, boatCrewSeat, BOAT_CREW_SEATS, DriversView } from './drivers-view';
import { GUARD_CAST, officerCast, POLICE_CAST } from './pedestrians-view';

const camera = new THREE.PerspectiveCamera();
const car = (id: number, x: number, occupant = 1 + (id % 3)): CarPose => ({ id, x, y: 0, z: 0, yaw: 0, wrecked: false, occupant });

describe('drivers view', () => {
  it('draws the nearest drivers and reuses bodies as cars come and go, without growing', () => {
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity());
    // Traffic streams past: each frame a different handful of cars is nearest.
    let created = 0;
    const seen = new Set<THREE.Object3D>();
    for (let f = 0; f < 400; f++) {
      const cars = Array.from({ length: 10 }, (_, i) => car(100 + ((f >> 3) + i) % 40, i * 7 + (f % 8)));
      view.update(cars, camera);
      expect(view.drawn).toBe(4);
      expect(view.group.children.length).toBe(4);
      for (const root of view.group.children) for (const body of root.children) if (!seen.has(body)) { seen.add(body); created++; }
      expect(view.spares).toBeLessThanOrEqual(4);
    }
    // Bodies are pooled: far fewer made than cars that passed through the set.
    expect(created).toBeLessThanOrEqual(12);
    view.dispose();
    expect(view.spares).toBe(0);
  });

  it('drawing no cars then dropping spares leaves no driver bodies held', () => {
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity());
    view.update([car(100, 5), car(101, 9), car(102, 14)], camera);
    view.update([], camera);
    expect(view.drawn).toBe(0);
    expect(view.spares).toBe(3);
    view.dropSpares();
    expect(view.spares).toBe(0);
    // The next car gets a fresh body.
    view.update([car(100, 5)], camera);
    expect(view.drawn).toBe(1);
    expect(view.group.children[0]!.children.length).toBe(1);
    view.dispose();
  });

  it('a car whose driver changed gets the new driver', () => {
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity());
    view.update([car(100, 5, 1)], camera);
    const first = view.group.children[0]!.children[0];
    view.update([car(100, 5, 2)], camera);
    expect(view.group.children.length).toBe(1);
    expect(view.group.children[0]!.children[0]).not.toBe(first);
    view.update([car(100, 5, 0)], camera);
    expect(view.drawn).toBe(0);
  });

  it('seats two officers in a crewed police boat, none once a player takes the helm or it is wrecked', () => {
    const boat = { id: 7, x: 10, y: 0, z: 4, yaw: 0.3, police: true, occupant: 1 + POLICE_LOOK + 1 };
    const crew = boatCrew([boat, { ...boat, id: 8, police: false, occupant: 1 }]);
    expect(crew.map((c) => c.id)).toEqual([7, -7]);
    expect(crew[0]!.occupant).toBe(boat.occupant);
    // The second officer is another of the police cast, not the helmsman's twin.
    expect(crew[1]!.occupant).not.toBe(boat.occupant);
    expect(crew[1]!.occupant! - 1).toBeGreaterThanOrEqual(POLICE_LOOK);
    expect(boatCrewSeat(crew[0]!).hip).toBe(BOAT_CREW_SEATS[0]);
    expect(boatCrewSeat(crew[1]!).hip).toBe(BOAT_CREW_SEATS[1]);
    expect(boatCrew([{ ...boat, driver: 3 }])).toEqual([]);
    expect(boatCrew([{ ...boat, wrecked: true }])).toEqual([]);
    expect(boatCrew([{ ...boat, occupant: 0 }])).toEqual([]);

    // Drawn at their seats, each carried with its boat's frame.
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity(), undefined, () => Infinity, boatCrewSeat);
    view.update(crew, camera);
    expect(view.drawn).toBe(2);
    const zs = view.group.children.map((root) => root.children[0]!.position.z).sort((a, b) => a - b);
    expect(zs[0]).toBeCloseTo(BOAT_CREW_SEATS[1]!.z, 5);
    expect(zs[1]).toBeCloseTo(BOAT_CREW_SEATS[0]!.z, 5);
    view.dispose();
  });
});

describe('officer bodies', () => {
  it('draws cash truck guards in the Bayvault uniform and patrol officers in police blue', () => {
    expect(GUARD_CAST).toHaveLength(POLICE_CAST.length);
    for (let n = 0; n < POLICE_CAST.length; n++) {
      expect(officerCast(POLICE_LOOK + n)).toBe(POLICE_CAST[n]);
      expect(officerCast(GUARD_LOOK + n)).toBe(GUARD_CAST[n]);
      // Same skeleton as the police body it was repainted from, so the officer clips fit.
      expect(GUARD_CAST[n]!.clips).toBe(POLICE_CAST[n]!.clips);
    }
    for (const g of GUARD_CAST) expect(POLICE_CAST.some((p) => p.model === g.model)).toBe(false);
  });
});
